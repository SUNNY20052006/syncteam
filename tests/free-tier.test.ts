import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { PNG } from 'pngjs';
import request from 'supertest';
import { MAX_IMAGE_BYTES } from '@syncteam/shared';
import { ensureIndexes } from '@syncteam/server';
import { canvasAssets } from '../apps/api/src/canvas-assets';
import { createApp } from '../apps/api/src/app';
import { createSyncServer } from '../apps/sync/src/server';

let mongo: MongoMemoryReplSet, client: MongoClient;
const original = { ...process.env };
const webRoot = resolve('.tmp/free-tier-web');
function png(color: number) {
  const image = new PNG({ width: 2, height: 2 });
  image.data.fill(color);
  return PNG.sync.write(image);
}
beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'free-tier-isolated-test-secret-at-least-32-characters',
    WEB_ORIGIN: 'http://localhost:5173',
    REQUIRE_EMAIL_VERIFICATION: '0',
    CANVAS_ASSET_STORE: 'mongodb',
    CANVAS_ASSET_QUOTA_BYTES: String(MAX_IMAGE_BYTES),
    REDIS_URL: '',
  });
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('free-tier')).connect();
  await ensureIndexes(client.db());
  await mkdir(resolve(webRoot, 'assets'), { recursive: true });
  await writeFile(resolve(webRoot, 'index.html'), '<!doctype html><title>SyncTeam fixture</title>');
  await writeFile(resolve(webRoot, 'assets/app-hashed.js'), 'export const ready = true;');
  await writeFile(resolve(webRoot, '.env'), 'must-not-be-exposed');
});
afterAll(async () => {
  await client?.close();
  await mongo?.stop();
  for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
  Object.assign(process.env, original);
});
describe('compact deployment', () => {
  it('stores immutable images durably, and does not charge duplicate uploads twice', async () => {
    const store = canvasAssets(undefined, client.db());
    await store.check();
    const boardId = randomUUID(),
      imageId = randomUUID(),
      data = png(255);
    await store.put(boardId, data, imageId);
    await Promise.all([store.put(boardId, data, imageId), store.put(boardId, data, imageId)]);
    await expect(store.put(boardId, png(0), imageId)).rejects.toMatchObject({
      code: 'IMAGE_CONFLICT',
    });
    // A fresh database connection has no filesystem or process-local image state.
    const fresh = await new MongoClient(mongo.getUri('free-tier')).connect();
    try {
      expect(await canvasAssets(undefined, fresh.db()).get(boardId, imageId)).toEqual(data);
    } finally {
      await fresh.close();
    }
    expect(await client.db().collection('canvas_images').countDocuments()).toBe(1);
    expect(
      (await client.db().collection<any>('storage_usage').findOne({ _id: 'canvas-images' }))?.bytes,
    ).toBe(data.length);
  });
  it('atomically admits only one concurrent upload when the quota fits one', async () => {
    const data = png(120),
      boardId = randomUUID();
    await client
      .db()
      .collection<any>('storage_usage')
      .updateOne({ _id: 'canvas-images' }, { $set: { bytes: MAX_IMAGE_BYTES - data.length } });
    const store = canvasAssets(undefined, client.db());
    const outcomes = await Promise.allSettled([store.put(boardId, data), store.put(boardId, data)]);
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'IMAGE_STORAGE_FULL' },
    });
    expect(
      (await client.db().collection<any>('storage_usage').findOne({ _id: 'canvas-images' }))?.bytes,
    ).toBe(MAX_IMAGE_BYTES);
    expect(await client.db().collection('canvas_images').countDocuments({ boardId })).toBe(1);
    await client
      .db()
      .collection<any>('storage_usage')
      .updateOne({ _id: 'canvas-images' }, { $set: { bytes: 0 } });
  });
  it('serves deep links and static assets on the sync listener while keeping metrics private', async () => {
    const app = createApp(client.db(), { webRoot, publicMetrics: false });
    const sync = await createSyncServer(client.db(), {
      requestHandler: app,
      metricsToken: 'private-metrics-test',
    });
    await new Promise<void>((done) => sync.http.listen(0, '127.0.0.1', done));
    try {
      const response = await request(sync.http).get('/boards/a-board').expect(200);
      expect(response.text).toContain('SyncTeam fixture');
      expect(response.headers['content-security-policy']).toContain("img-src 'self' data: blob:");
      expect(response.headers['cache-control']).toBe('no-cache');
      await request(sync.http)
        .get('/assets/app-hashed.js')
        .expect('Cache-Control', 'public, max-age=31536000, immutable')
        .expect(200);
      const hidden = await request(sync.http).get('/.env');
      expect(hidden.status).toBe(404);
      expect(hidden.text).not.toContain('must-not-be-exposed');
      await request(sync.http).get('/missing.js').expect(404);
      await request(sync.http).get('/metrics').expect(404);
      await request(sync.http).get('/metrics?anything=1').expect(404);
      await request(sync.http)
        .get('/metrics')
        .set('Authorization', 'Bearer private-metrics-test')
        .expect(200);
      await request(sync.http).get('/readyz').expect(200);
    } finally {
      await sync.close();
      await app.locals.close?.();
    }
  });
  it('keeps MongoDB image reads behind board membership checks', async () => {
    const app = createApp(client.db());
    try {
      const account = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'images@example.com',
          password: 'private image password',
          displayName: 'Images',
        })
        .expect(201);
      const bearer = `Bearer ${account.body.accessToken}`;
      const board = await request(app)
        .post('/api/v1/boards')
        .set('Authorization', bearer)
        .send({ title: 'Images' })
        .expect(201);
      const id = board.body.board?.id ?? board.body.id;
      const uploaded = await request(app)
        .post(`/api/v1/boards/${id}/images`)
        .set('Authorization', bearer)
        .set('Content-Type', 'image/png')
        .send(png(10))
        .expect(201);
      const path = `/api/v1/boards/${id}/images/${uploaded.body.imageId}`;
      await request(app).get(path).expect(401);
      const response = await request(app).get(path).set('Authorization', bearer).expect(200);
      expect(response.body).toEqual(png(10));
      await client.db().collection('memberships').deleteMany({ boardId: id });
      await request(app).get(path).set('Authorization', bearer).expect(403);
    } finally {
      await app.locals.close?.();
    }
  });
});
