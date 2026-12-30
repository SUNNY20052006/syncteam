import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';
import { createGzip, createGunzip } from 'node:zlib';
import { BSON, MongoClient } from 'mongodb';
import {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';

const root = resolve('.');
function localPath(path) {
  const absolute = resolve(path);
  if (!absolute.startsWith(root + sep))
    throw new Error('Backup paths must stay inside the project directory');
  return absolute;
}
const ephemeral = new Set([
  'refresh_tokens',
  'refresh_families',
  'ws_tickets',
  'guest_sessions',
  'admin_sessions',
  'online_presence',
  'sync_nodes',
  'preview_authority',
  'oauth_states',
  'account_tokens',
  'auth_mail_limits',
  'rate_limits',
]);
const key = process.env.BACKUP_KEY;
if (!/^[a-f0-9]{64}$/i.test(key ?? ''))
  throw new Error('Set BACKUP_KEY to 32 random bytes in hexadecimal');
const s3 = new S3Client({
  region: process.env.AWS_REGION ?? 'us-east-1',
  ...(process.env.ASSET_ENDPOINT
    ? { endpoint: process.env.ASSET_ENDPOINT, forcePathStyle: true }
    : {}),
});
const client = new MongoClient(
  process.argv[2] === 'restore' && process.env.RESTORE_MONGODB_URI
    ? process.env.RESTORE_MONGODB_URI
    : process.env.MONGODB_URI,
);
await client.connect();
const backupDir = localPath(process.env.BACKUP_DIR ?? '.data/backups');
const assetDir = localPath(process.env.CANVAS_ASSET_DIR ?? '.data/canvas-assets');
await mkdir(backupDir, { recursive: true, mode: 0o700 });

async function* assetRecords() {
  if (process.env.ASSET_BUCKET) {
    let continuation;
    do {
      const page = await s3.send(
        new ListObjectsV2Command({
          Bucket: process.env.ASSET_BUCKET,
          Prefix: 'canvas/',
          ContinuationToken: continuation,
        }),
      );
      for (const item of page.Contents ?? []) {
        if (!item.Key?.endsWith('.png')) continue;
        const object = await s3.send(
          new GetObjectCommand({ Bucket: process.env.ASSET_BUCKET, Key: item.Key }),
        );
        yield {
          type: 'asset',
          name: item.Key.slice(7),
          body: Buffer.from(await object.Body.transformToByteArray()).toString('base64'),
        };
      }
      continuation = page.NextContinuationToken;
    } while (continuation);
  } else {
    for (const folder of await readdir(assetDir, { withFileTypes: true }).catch(() => [])) {
      if (!folder.isDirectory() || !/^[a-f0-9-]{36}$/i.test(folder.name)) continue;
      for (const name of await readdir(resolve(assetDir, folder.name))) {
        if (!/^[a-f0-9-]{36}\.png$/i.test(name)) continue;
        yield {
          type: 'asset',
          name: `${folder.name}/${name}`,
          body: (await readFile(resolve(assetDir, folder.name, name))).toString('base64'),
        };
      }
    }
  }
}

async function backup() {
  const db = client.db();
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const session = client.startSession({ snapshot: true });
  const file = localPath(`${backupDir}/syncteam-${Date.now()}.stbackup`);
  const partial = `${file}.partial`;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  async function* records() {
    yield BSON.EJSON.stringify({ type: 'manifest', version: 1, createdAt: new Date() }) + '\n';
    for (const { name } of collections) {
      if (name.startsWith('system.') || ephemeral.has(name)) continue;
      const indexes = await db.collection(name).indexes();
      yield BSON.EJSON.stringify({ type: 'collection', name, indexes }) + '\n';
      for await (const document of db.collection(name).find({}, { session })) {
        if (name === 'boards') {
          delete document.editorLeases;
          delete document.compactionToken;
          delete document.compactionUntil;
        }
        yield BSON.EJSON.stringify({ type: 'document', name, document }, { relaxed: false }) + '\n';
      }
    }
    for await (const record of assetRecords()) yield BSON.EJSON.stringify(record) + '\n';
  }
  try {
    await writeFile(partial, Buffer.concat([Buffer.from('STBK0001'), iv]), {
      flag: 'wx',
      mode: 0o600,
    });
    await pipeline(
      Readable.from(records()),
      createGzip(),
      cipher,
      createWriteStream(partial, { flags: 'a' }),
    );
    const handle = await open(partial, 'a');
    try {
      await handle.writeFile(cipher.getAuthTag());
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(partial, file);
    if (process.env.BACKUP_BUCKET)
      await s3.send(
        new PutObjectCommand({
          Bucket: process.env.BACKUP_BUCKET,
          Key: `backups/${file.split(/[\\/]/).at(-1)}`,
          Body: createReadStream(file),
          ContentLength: (await stat(file)).size,
          ServerSideEncryption: 'AES256',
        }),
      );
    const older = (await readdir(backupDir))
      .filter((name) => /^syncteam-\d+\.stbackup$/.test(name))
      .sort()
      .slice(0, -14);
    for (const name of older) await rm(localPath(`${backupDir}/${name}`));
    await db
      .collection('operations')
      .updateOne(
        { kind: 'backup' },
        { $set: { lastSuccess: new Date(), bytes: (await stat(file)).size } },
        { upsert: true },
      );
    console.log(`Encrypted backup completed: ${file}`);
    return file;
  } finally {
    await session.endSession();
    await rm(partial, { force: true });
  }
}

async function restore(file) {
  const name = process.env.RESTORE_DATABASE;
  if (!/^[a-zA-Z0-9_]+_restore_[a-zA-Z0-9_]+$/.test(name ?? ''))
    throw new Error('RESTORE_DATABASE must name a separate database containing _restore_');
  const target = client.db(name);
  if ((await target.listCollections().toArray()).length)
    throw new Error('Restore destination must be empty');
  const input = localPath(file);
  const bytes = await stat(input);
  const handle = await open(input, 'r');
  const header = Buffer.alloc(20),
    tag = Buffer.alloc(16);
  try {
    await handle.read(header, 0, 20, 0);
    await handle.read(tag, 0, 16, bytes.size - 16);
  } finally {
    await handle.close();
  }
  if (header.subarray(0, 8).toString() !== 'STBK0001') throw new Error('Unsupported backup');
  const verified = localPath(`.tmp/restore-${randomUUID()}.ndjson`);
  await mkdir(resolve('.tmp'), { recursive: true });
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), header.subarray(8));
  decipher.setAuthTag(tag);
  try {
    await pipeline(
      createReadStream(input, { start: 20, end: bytes.size - 17 }),
      decipher,
      createGunzip(),
      createWriteStream(verified, { flags: 'wx', mode: 0o600 }),
    );
    let manifest = false;
    const indexes = [];
    for await (const line of createInterface({
      input: createReadStream(verified),
      crlfDelay: Infinity,
    })) {
      const record = BSON.EJSON.parse(line, { relaxed: false });
      if (record.type === 'manifest') {
        manifest = Number(record.version) === 1;
        continue;
      }
      if (!manifest) throw new Error('Invalid backup manifest');
      if (record.type === 'collection') {
        await target.createCollection(record.name);
        indexes.push(BSON.EJSON.parse(line, { relaxed: true }));
      } else if (record.type === 'document') {
        await target.collection(record.name).insertOne(record.document);
      } else if (record.type === 'asset') {
        if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.png$/i.test(record.name))
          throw new Error('Invalid asset name');
        const body = Buffer.from(record.body, 'base64');
        if (process.env.ASSET_BUCKET)
          await s3.send(
            new PutObjectCommand({
              Bucket: process.env.ASSET_BUCKET,
              Key: `canvas/${record.name}`,
              Body: body,
              ContentType: 'image/png',
              ServerSideEncryption: 'AES256',
            }),
          );
        else {
          const destination = localPath(`${assetDir}/${record.name}`);
          await mkdir(resolve(destination, '..'), { recursive: true });
          try {
            await writeFile(destination, body, { flag: 'wx', mode: 0o600 });
          } catch (error) {
            if (error.code !== 'EEXIST' || !(await readFile(destination)).equals(body)) throw error;
          }
        }
      }
    }
    // Restored data cannot inherit a live server generation or editor/compactor authority.
    await target
      .collection('boards')
      .updateMany(
        {},
        {
          $set: { editorLeases: [], ownerLeaseUntil: new Date(0) },
          $unset: { ownerEndpoint: '', compactionToken: '', compactionUntil: '' },
        },
      );
    for (const item of indexes)
      for (const { key: keys, name: indexName, unique, expireAfterSeconds } of item.indexes) {
        if (indexName === '_id_') continue;
        await target.collection(item.name).createIndex(keys, {
          name: indexName,
          ...(unique ? { unique } : {}),
          ...(expireAfterSeconds === undefined ? {} : { expireAfterSeconds }),
        });
      }
    console.log(
      `Verified backup restored into ${name}. Re-enroll sessions before switching the application URI.`,
    );
  } catch (error) {
    await target.dropDatabase();
    throw error;
  } finally {
    await rm(verified, { force: true });
  }
}

try {
  if (process.argv[2] === 'restore') await restore(process.argv[3]);
  else if (process.argv[2] === 'schedule') {
    await backup();
    setInterval(
      () =>
        void backup().catch(() =>
          console.error('Backup failed. Check storage and database availability.'),
        ),
      6 * 3600000,
    );
    await new Promise(() => {});
  } else if (process.argv[2] === 'backup') await backup();
  else throw new Error('Use backup, restore <file>, or schedule');
} finally {
  await client.close();
}
