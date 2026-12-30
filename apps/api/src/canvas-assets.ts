import { createHash, randomUUID } from 'node:crypto';
import { Binary, type Db, type ClientSession } from 'mongodb';
import { access, mkdir, readFile, writeFile, link, unlink } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import {
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { PNG } from 'pngjs';
import {
  imageIdSchema,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  MAX_BOARD_IMAGE_IDENTITIES,
} from '@syncteam/shared';
import { HttpError, transaction } from '@syncteam/server';
import { collectUnusedImages } from './image-cleanup';

function hasSingleHeader(input: Buffer) {
  for (let offset = 33; offset + 12 <= input.length;) {
    const end = offset + 12 + input.readUInt32BE(offset);
    if (end > input.length) return false;
    const type = input.toString('ascii', offset + 4, offset + 8);
    if (type === 'IHDR') return false;
    if (type === 'IEND') return end === input.length;
    offset = end;
  }
  return false;
}

export function canvasAssets(
  directory = process.env.CANVAS_ASSET_DIR ??
    resolve(import.meta.dirname, '../../../.data/canvas-assets'),
  db?: Db,
) {
  const mongoStore = process.env.CANVAS_ASSET_STORE === 'mongodb';
  if (mongoStore && !db) throw new Error('MongoDB canvas storage requires a database');
  const quota = Number(process.env.CANVAS_ASSET_QUOTA_BYTES ?? 64 * 1024 * 1024);
  if (mongoStore && (!Number.isSafeInteger(quota) || quota < MAX_IMAGE_BYTES))
    throw new Error('CANVAS_ASSET_QUOTA_BYTES must allow at least one maximum-size image');
  const bucket = process.env.ASSET_BUCKET;
  const s3 =
    bucket && !mongoStore
      ? new S3Client({
          region: process.env.AWS_REGION ?? 'us-east-1',
          ...(process.env.ASSET_ENDPOINT
            ? { endpoint: process.env.ASSET_ENDPOINT, forcePathStyle: true }
            : {}),
        })
      : undefined;
  const key = (boardId: string, imageId: string) =>
    `canvas/${imageIdSchema.parse(boardId)}/${imageIdSchema.parse(imageId)}.png`;
  function boardPath(boardId: string) {
    return resolve(directory, imageIdSchema.parse(boardId));
  }
  return {
    async collect(options?: Parameters<typeof collectUnusedImages>[1]) {
      if (!mongoStore)
        return {
          scanned: 0,
          deleted: 0,
          reclaimedBytes: 0,
          retained: 0,
          dryRun: !!options?.dryRun,
        };
      return collectUnusedImages(db!, options);
    },
    async retain(boardId: string, imageId: string) {
      if (!mongoStore) return;
      const image = await db!
        .collection<any>('canvas_images')
        .findOneAndUpdate(
          { _id: key(boardId, imageId) },
          { $set: { readAt: new Date() } },
          { projection: { _id: 1 } },
        );
      if (!image) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
    },
    async check() {
      if (mongoStore) await db!.command({ ping: 1 });
      else if (s3) await s3.send(new HeadBucketCommand({ Bucket: bucket }));
      else {
        await mkdir(directory, { recursive: true });
        await access(directory, constants.W_OK);
      }
    },
    async put(boardId: string, input: unknown, requestedId?: string, mongoSession?: ClientSession) {
      if (
        !Buffer.isBuffer(input) ||
        input.length < 33 ||
        input.length > MAX_IMAGE_BYTES ||
        input.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        input.readUInt32BE(8) !== 13 ||
        input.toString('ascii', 12, 16) !== 'IHDR' ||
        input[24] !== 8 ||
        input[28] !== 0 ||
        !hasSingleHeader(input)
      ) {
        throw new HttpError(400, 'INVALID_IMAGE', 'The normalized PNG could not be decoded.');
      }
      const width = input.readUInt32BE(16),
        height = input.readUInt32BE(20);
      if (!width || !height || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION)
        throw new HttpError(
          400,
          'IMAGE_SIZE',
          `The uploaded image must fit within ${MAX_IMAGE_DIMENSION} pixels on each side.`,
        );
      try {
        PNG.sync.read(input);
      } catch {
        throw new HttpError(400, 'INVALID_IMAGE', 'The image could not be decoded.');
      }
      const folder = boardPath(boardId);
      const imageId = requestedId ? imageIdSchema.parse(requestedId) : randomUUID();
      if (mongoStore) {
        const id = key(boardId, imageId),
          digest = createHash('sha256').update(input).digest('hex');
        const writeImage = async (session?: ClientSession) => {
          const images = db!.collection<any>('canvas_images');
          const existing = await images.findOne(
            { _id: id },
            { session, projection: { digest: 1 } },
          );
          if (existing) {
            if (existing.digest !== digest)
              throw new HttpError(
                409,
                'IMAGE_CONFLICT',
                'This image ID already contains different content.',
              );
            await images.updateOne({ _id: id }, { $set: { touchedAt: new Date() } }, { session });
            return;
          }
          const usage = db!.collection<any>('storage_usage');
          // Keep a bounded digest identity after payload collection. An old
          // offline reference may restore its bytes, never different content.
          const identities = db!.collection<any>('canvas_image_identities');
          const identity = await identities.findOne({ _id: id }, { session });
          if (identity && identity.digest !== digest)
            throw new HttpError(
              409,
              'IMAGE_CONFLICT',
              'This image ID belongs to different content.',
            );
          if (!identity) {
            const counter = `canvas-image-identities:${boardId}`;
            await usage.updateOne(
              { _id: counter },
              { $setOnInsert: { count: 0 } },
              { upsert: true, session },
            );
            if (
              !(
                await usage.updateOne(
                  { _id: counter, count: { $lt: MAX_BOARD_IMAGE_IDENTITIES } },
                  { $inc: { count: 1 } },
                  { session },
                )
              ).modifiedCount
            )
              throw new HttpError(
                409,
                'IMAGE_IDENTITY_LIMIT',
                'This canvas has reached its image recovery limit. Create a new canvas.',
              );
            await identities.insertOne({ _id: id, boardId, imageId, digest }, { session });
          }
          await usage.updateOne(
            { _id: 'canvas-images' },
            { $setOnInsert: { bytes: 0 } },
            { upsert: true, session },
          );
          const reserved = await usage.updateOne(
            { _id: 'canvas-images', bytes: { $lte: quota - input.length } },
            { $inc: { bytes: input.length } },
            { session },
          );
          if (!reserved.modifiedCount)
            throw new HttpError(
              507,
              'IMAGE_STORAGE_FULL',
              'Image storage is full. Your existing images are retained.',
            );
          await images.insertOne(
            {
              _id: id,
              boardId,
              imageId,
              digest,
              bytes: input.length,
              data: new Binary(input),
              createdAt: new Date(),
              touchedAt: new Date(),
              gcVersion: 1,
            },
            { session },
          );
        };
        if (mongoSession) await writeImage(mongoSession);
        else await transaction(db!, writeImage);
      } else if (s3) {
        try {
          await s3.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: key(boardId, imageId),
              Body: input,
              ContentType: 'image/png',
              ServerSideEncryption: 'AES256',
              IfNoneMatch: '*',
            }),
          );
        } catch (error: any) {
          if (error.$metadata?.httpStatusCode !== 412) throw error;
          const existing = await s3.send(
            new GetObjectCommand({ Bucket: bucket, Key: key(boardId, imageId) }),
          );
          if (
            !existing.Body ||
            !Buffer.from(await existing.Body.transformToByteArray()).equals(input)
          )
            throw new HttpError(
              409,
              'IMAGE_CONFLICT',
              'This image ID already contains different content.',
            );
        }
      } else {
        await mkdir(folder, { recursive: true });
        const temporary = resolve(folder, `${imageId}-${randomUUID()}.upload`),
          destination = resolve(folder, `${imageId}.png`);
        try {
          await writeFile(temporary, input, { flag: 'wx', flush: true });
          try {
            await link(temporary, destination);
          } catch (error: any) {
            if (error.code !== 'EEXIST') throw error;
            if (!(await readFile(destination)).equals(input))
              throw new HttpError(
                409,
                'IMAGE_CONFLICT',
                'This image ID already contains different content.',
              );
          }
        } finally {
          await unlink(temporary).catch(() => {});
        }
      }
      return { imageId, width, height };
    },
    async get(boardId: string, imageId: string) {
      if (!imageIdSchema.safeParse(imageId).success)
        throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
      try {
        if (mongoStore) {
          const image = await db!
            .collection<any>('canvas_images')
            .findOneAndUpdate(
              { _id: key(boardId, imageId) },
              { $set: { readAt: new Date() } },
              { returnDocument: 'after' },
            );
          if (!image) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
          return Buffer.from(image.data.buffer);
        }
        if (s3) {
          const result = await s3.send(
            new GetObjectCommand({ Bucket: bucket, Key: key(boardId, imageId) }),
          );
          if (!result.Body) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
          return Buffer.from(await result.Body.transformToByteArray());
        }
        return await readFile(resolve(boardPath(boardId), `${imageId}.png`));
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code === 'ENOENT' ||
          (error as Error).name === 'NoSuchKey'
        )
          throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
        throw error;
      }
    },
  };
}
