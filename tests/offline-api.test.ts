import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import request from 'supertest';
import { PNG } from 'pngjs';
import { ensureIndexes } from '@syncteam/server';
import { createApp } from '../apps/api/src/app';
let mongo: MongoMemoryReplSet,
  client: MongoClient,
  app: ReturnType<typeof createApp>,
  token: string,
  board: string,
  userId: string;
beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'offline-api-test-secret-over-thirty-two-characters',
    WEB_ORIGIN: 'http://localhost:5173',
    REQUIRE_EMAIL_VERIFICATION: '0',
    AUTH_RATE_LIMIT: '500',
    CANVAS_ASSET_DIR: await mkdtemp(resolve('.tmp/offline-api-')),
  });
  delete process.env.REDIS_URL;
  delete process.env.SMTP_URL;
  delete process.env.INVITE_FROM;
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('offline-api')).connect();
  await ensureIndexes(client.db());
  app = createApp(client.db());
  const r = await request(app)
    .post('/api/v1/auth/register')
    .send({
      email: 'offline-api@example.com',
      password: 'offline API fixture password',
      displayName: 'Offline',
    })
    .expect(201);
  token = r.body.accessToken;
  userId = r.body.user.id;
  board = (
    await request(app)
      .post('/api/v1/boards')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Queued actions' })
      .expect(201)
  ).body.board.id;
});
afterAll(async () => {
  await app?.locals.close?.();
  await client?.close();
  await mongo?.stop();
});
describe('idempotent offline API actions', () => {
  it('stores the same stable image ID once and refuses a different image at that ID', async () => {
    const id = randomUUID(),
      png = new PNG({ width: 2, height: 2 });
    png.data.fill(255);
    const bytes = PNG.sync.write(png);
    const put = () =>
      request(app)
        .put(`/api/v1/boards/${board}/images/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'image/png')
        .send(bytes);
    const results = await Promise.all([put(), put()]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0].body.imageId).toBe(id);
    const stored = await request(app)
      .get(`/api/v1/boards/${board}/images/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(stored.body).toEqual(bytes);
    png.data.fill(0);
    await request(app)
      .put(`/api/v1/boards/${board}/images/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'image/png')
      .send(PNG.sync.write(png))
      .expect(409);
  });
  it('deduplicates repeated comments and keeps deletion tombstones across replay', async () => {
    const id = randomUUID(),
      body = { id, x: 10, y: 20, text: 'Queued while offline' };
    const post = () =>
      request(app)
        .post(`/api/v1/boards/${board}/comments`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);
    const results = await Promise.all([post(), post()]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0].body.comment.id).toBe(id);
    expect(
      await client.db().collection('board_comments').countDocuments({ boardId: board, id }),
    ).toBe(1);
    for (let i = 0; i < 2; i++)
      await request(app)
        .delete(`/api/v1/boards/${board}/comments/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(204);
    await post().expect(409);
    const visible = await request(app)
      .get(`/api/v1/boards/${board}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(visible.body.comments).toHaveLength(0);
  });
  it('rejects an outbox belonging to another account and rechecks a revoked editor before replay', async () => {
    await request(app)
      .post(`/api/v1/boards/${board}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-SyncTeam-User', 'another-account')
      .send({ id: randomUUID(), x: 0, y: 0, text: 'Wrong owner' })
      .expect(403);
    await client
      .db()
      .collection('memberships')
      .updateOne({ boardId: board, userId }, { $set: { role: 'viewer' } });
    await request(app)
      .post(`/api/v1/boards/${board}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-SyncTeam-User', userId)
      .send({ id: randomUUID(), x: 0, y: 0, text: 'Revoked edit' })
      .expect(403);
  });
});
