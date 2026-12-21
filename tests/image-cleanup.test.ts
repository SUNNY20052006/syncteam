import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient, Binary } from 'mongodb';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import * as Y from 'yjs';
import { ensureIndexes } from '@syncteam/server';
import { addObject, deleteObjects } from '@syncteam/shared';
import { canvasAssets } from '../apps/api/src/canvas-assets';
import { collectUnusedImages } from '../apps/api/src/image-cleanup';
import { createApp } from '../apps/api/src/app';
import { persistUpdate } from '../apps/sync/src/persistence';
import { prepareBatch } from '../apps/sync/src/validation';

let mongo: MongoMemoryReplSet, client: MongoClient;
const original = { ...process.env };
const old = new Date(Date.now() - 40 * 86400000);
const png = PNG.sync.write(new PNG({ width: 2, height: 2 }));
beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: randomBytes(32).toString('base64url'),
    WEB_ORIGIN: 'http://localhost:5173',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    GITHUB_CLIENT_ID: '',
    GITHUB_CLIENT_SECRET: '',
    CANVAS_ASSET_STORE: 'mongodb',
    CANVAS_ASSET_QUOTA_BYTES: '67108864',
    CANVAS_ASSET_GC_ENABLED: '1',
    CANVAS_ASSET_GC_INTERVAL_MS: '3600000',
  });
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('cleanup')).connect();
  await ensureIndexes(client.db());
});
afterAll(async () => {
  await client?.close();
  await mongo?.stop();
  for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
  Object.assign(process.env, original);
});
async function fixture() {
  const db = client.db(randomUUID());
  await ensureIndexes(db);
  const boardId = randomUUID();
  await db.collection('boards').insertOne({ id: boardId, seq: 0 });
  const store = canvasAssets(undefined, db);
  async function image(age = true) {
    const imageId = randomUUID();
    await store.put(boardId, png, imageId);
    if (age)
      await db
        .collection('canvas_images')
        .updateOne({ boardId, imageId }, { $set: { touchedAt: old, createdAt: old } });
    return imageId;
  }
  return { db, boardId, store, image };
}
describe('safe bounded MongoDB image cleanup', () => {
  it('automatically reclaims an expired upload while retaining a recent upload, without an operator command', async () => {
    const f = await fixture();
    const expired = await f.image();
    const recent = await f.image(false);
    const app = createApp(f.db);
    try {
      await expect
        .poll(() => f.db.collection('canvas_images').findOne({ imageId: expired }), {
          timeout: 75000,
          interval: 250,
        })
        .toBeNull();
      expect(await f.db.collection('canvas_images').findOne({ imageId: recent })).not.toBeNull();
      expect(
        (await f.db.collection('storage_usage').findOne({ _id: 'canvas-images' as any }))?.bytes,
      ).toBe(png.length);
      expect((await collectUnusedImages(f.db)).deleted).toBe(0);
    } finally {
      await app.locals.close();
    }
  });
  it('previews, deletes old unpublished uploads and reclaims quota exactly once', async () => {
    const f = await fixture();
    const id = await f.image();
    await f.image(false);
    expect(await collectUnusedImages(f.db, { dryRun: true })).toMatchObject({
      deleted: 1,
      reclaimedBytes: png.length,
    });
    expect(await f.db.collection('canvas_images').countDocuments()).toBe(2);
    const outcomes = await Promise.all([collectUnusedImages(f.db), collectUnusedImages(f.db)]);
    expect(outcomes.reduce((n, r) => n + r.deleted, 0)).toBe(1);
    expect(await f.db.collection('canvas_images').findOne({ imageId: id })).toBeNull();
    expect(
      (await f.db.collection('storage_usage').findOne({ _id: 'canvas-images' as any }))?.bytes,
    ).toBe(png.length);
    const changed = new PNG({ width: 2, height: 2 });
    changed.data.fill(255);
    await expect(f.store.put(f.boardId, PNG.sync.write(changed), id)).rejects.toMatchObject({
      code: 'IMAGE_CONFLICT',
    });
    await f.store.put(f.boardId, png, id);
    expect(
      (await f.db.collection('storage_usage').findOne({ _id: 'canvas-images' as any }))?.bytes,
    ).toBe(2 * png.length);
  });
  it('retains viewed images, unknown legacy assets and active-board uploads', async () => {
    const f = await fixture();
    const read = await f.image(),
      legacy = await f.image();
    await f.store.get(f.boardId, read);
    await f.db
      .collection('canvas_images')
      .updateOne({ imageId: legacy }, { $unset: { gcVersion: '' } });
    expect((await collectUnusedImages(f.db)).deleted).toBe(0);
    await f.image();
    await f.db
      .collection('boards')
      .updateOne(
        { id: f.boardId },
        { $set: { editorLeases: [{ expiresAt: new Date(Date.now() + 60000) }] } },
      );
    expect((await collectUnusedImages(f.db)).deleted).toBe(0);
  });
  it('pins published image references atomically with the journal, including undo recovery after deletion', async () => {
    const f = await fixture();
    const imageId = await f.image();
    const doc = new Y.Doc();
    addObject(doc, { id: 'image', type: 'image', x: 0, y: 0, imageId });
    const base = new Y.Doc();
    const prepared = prepareBatch({
      state: Y.encodeStateAsUpdateV2(base),
      updates: [{ payload: Y.encodeStateAsUpdateV2(doc), offline: true }],
      incremental: true,
    });
    expect(prepared.imageIds).toEqual([imageId]);
    await persistUpdate(f.db, f.boardId, prepared.update, 'fixture', {
      imageIds: prepared.imageIds,
    });
    deleteObjects(doc, ['image']);
    await persistUpdate(f.db, f.boardId, Y.encodeStateAsUpdateV2(doc), 'fixture');
    expect((await collectUnusedImages(f.db)).deleted).toBe(0);
    expect(await f.store.get(f.boardId, imageId)).toEqual(png);
    doc.destroy();
    base.destroy();
  });
  it('protects current and retained-checkpoint references even without a pin', async () => {
    const f = await fixture();
    const currentId = await f.image(),
      historicalId = await f.image();
    const doc = new Y.Doc();
    addObject(doc, { id: 'current', type: 'image', x: 0, y: 0, imageId: currentId });
    addObject(doc, { id: 'historical', type: 'image', x: 0, y: 0, imageId: historicalId });
    await persistUpdate(f.db, f.boardId, Y.encodeStateAsUpdateV2(doc), 'fixture');
    await f.db.collection('board_snapshots').insertOne({
      boardId: f.boardId,
      upToSeq: 1,
      state: new Binary(Buffer.from(Y.encodeStateAsUpdateV2(doc))),
    });
    deleteObjects(doc, ['historical']);
    await persistUpdate(f.db, f.boardId, Y.encodeStateAsUpdateV2(doc), 'fixture');
    expect((await collectUnusedImages(f.db)).deleted).toBe(0);
    doc.destroy();
  });
  it('deletes even pinned assets only after permanent board deletion retention', async () => {
    const f = await fixture();
    const imageId = await f.image();
    await f.store.retain(f.boardId, imageId);
    await f.db.collection('canvas_image_pins').insertOne({ boardId: f.boardId, imageId });
    await f.db
      .collection('boards')
      .updateOne({ id: f.boardId }, { $set: { deleted: true, deletedAt: new Date() } });
    expect((await collectUnusedImages(f.db)).deleted).toBe(0);
    await f.db.collection('boards').updateOne({ id: f.boardId }, { $set: { deletedAt: old } });
    expect((await collectUnusedImages(f.db)).deleted).toBe(1);
    expect(
      (await f.db.collection('storage_usage').findOne({ _id: 'canvas-images' as any }))?.bytes,
    ).toBe(0);
  });
  it('serializes cleanup against an idempotent re-upload and never corrupts quota accounting', async () => {
    const f = await fixture();
    const imageId = await f.image();
    await Promise.all([collectUnusedImages(f.db), f.store.put(f.boardId, png, imageId)]);
    const records = await f.db.collection('canvas_images').find().toArray();
    const bytes = records.reduce((n, image) => n + image.bytes, 0);
    expect(
      (await f.db.collection('storage_usage').findOne({ _id: 'canvas-images' as any }))?.bytes,
    ).toBe(bytes);
    expect(bytes).toBe(png.length);
  });
  it('rolls back journal and sequence changes when recovery references reach their bound', async () => {
    const f = await fixture();
    const imageId = await f.image();
    await f.db
      .collection('canvas_image_pins')
      .insertMany(
        Array.from({ length: 10000 }, () => ({ boardId: f.boardId, imageId: randomUUID() })),
      );
    const doc = new Y.Doc();
    addObject(doc, { id: 'image', type: 'image', x: 0, y: 0, imageId });
    await expect(
      persistUpdate(f.db, f.boardId, Y.encodeStateAsUpdateV2(doc), 'fixture', {
        imageIds: [imageId],
      }),
    ).rejects.toMatchObject({ code: 'IMAGE_RECOVERY_LIMIT' });
    expect((await f.db.collection('boards').findOne({ id: f.boardId }))?.seq).toBe(0);
    expect(await f.db.collection('board_updates').countDocuments()).toBe(0);
    expect(await f.db.collection('canvas_image_pins').countDocuments()).toBe(10000);
    doc.destroy();
  });
  it('bounds recovery metadata without preventing an existing image from being retried', async () => {
    const f = await fixture();
    const imageId = await f.image();
    await f.db
      .collection<any>('storage_usage')
      .updateOne({ _id: `canvas-image-identities:${f.boardId}` }, { $set: { count: 10000 } });
    await f.store.put(f.boardId, png, imageId);
    await expect(f.store.put(f.boardId, png)).rejects.toMatchObject({
      code: 'IMAGE_IDENTITY_LIMIT',
    });
    expect(await f.db.collection('canvas_images').countDocuments()).toBe(1);
  });
});
