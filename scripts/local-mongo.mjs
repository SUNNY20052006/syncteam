import { MongoMemoryServer } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { createServer } from 'node:net';
import { mkdir } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve(import.meta.dirname, '..');

// A listening socket alone does not establish that replication is ready.
export async function waitForLocalReplica(admin, { name, port, timeoutMs = 30000, signal }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    try {
      const { config } = await admin.command({ replSetGetConfig: 1 });
      if (
        config._id !== name ||
        config.members.length !== 1 ||
        config.members[0].host !== `127.0.0.1:${port}`
      )
        throw new Error(
          'The saved MongoDB replica configuration differs from this launcher. Data was retained; no automatic reconfiguration was attempted.',
        );
      const hello = await admin.command({ hello: 1 });
      if (hello.setName === name && hello.isWritablePrimary) return;
    } catch (error) {
      if (error.code === 94) {
        try {
          await admin.command({
            replSetInitiate: {
              _id: name,
              members: [{ _id: 0, host: `127.0.0.1:${port}` }],
              writeConcernMajorityJournalDefault: true,
            },
          });
        } catch (initializationError) {
          if (![23, 76].includes(initializationError.code)) throw initializationError;
        }
      } else if (error.code !== 76) throw error;
    }
    await delay(150, undefined, { signal });
  }
  throw new Error(
    'Local MongoDB did not become a writable replica-set primary within the startup deadline. Data was retained.',
  );
}

export async function startLocalMongo({
  dbPath = resolve(root, '.data/mongo'),
  port = 27017,
  signal,
} = {}) {
  dbPath = resolve(dbPath);
  const pathFromRoot = relative(root, dbPath);
  if (!pathFromRoot || isAbsolute(pathFromRoot) || pathFromRoot.split(/[\\/]/)[0] === '..')
    throw new Error('The local database must be inside D:\\SyncTeam.');
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid local MongoDB port.');
  // A fixed address must match the on-disk replica config; never choose a random
  // replacement port or connect to an unrelated standalone MongoDB process.
  await new Promise((done, reject) => {
    const probe = createServer();
    probe.once('error', (error) =>
      reject(
        error.code === 'EADDRINUSE'
          ? new Error(
              `MongoDB port ${port} is already occupied. Stop the other SyncTeam instance or configure MONGODB_EXTERNAL=1 with an existing replica set. No process or data was changed.`,
            )
          : error,
      ),
    );
    probe.listen({ host: '127.0.0.1', port, exclusive: true }, () => probe.close(done));
  });
  signal?.throwIfAborted();
  await mkdir(dbPath, { recursive: true });
  const name = 'syncteam-local';
  const mongo = new MongoMemoryServer({
    instance: {
      dbPath,
      port,
      portGeneration: false,
      ip: '127.0.0.1',
      replSet: name,
      storageEngine: 'wiredTiger',
    },
    binary: { version: '7.0.24', downloadDir: resolve(root, '.cache/mongodb/verified') },
  });
  let client;
  try {
    await mongo.start();
    client = await MongoClient.connect(mongo.getUri('admin'), {
      directConnection: true,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 5000,
    });
    const admin = client.db('admin');
    const { parsed } = await admin.command({ getCmdLineOpts: 1 });
    if (
      (parsed.replication?.replSet ?? parsed.replication?.replSetName) !== name ||
      resolve(parsed.storage.dbPath) !== dbPath
    )
      throw new Error('Local MongoDB did not start with the requested replica-set options.');
    await waitForLocalReplica(admin, { name, port, signal });
    return {
      getUri(database = 'syncteam') {
        const uri = new URL(mongo.getUri(database));
        uri.searchParams.set('replicaSet', name);
        return uri.toString();
      },
      stop: () => mongo.stop({ doCleanup: false }),
    };
  } catch (error) {
    await mongo.stop({ doCleanup: false }).catch(() => {});
    throw error;
  } finally {
    await client?.close();
  }
}
