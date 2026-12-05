import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { WebSocket } from 'ws';
import { ensureIndexes } from '@syncteam/server';
import { createApp } from '../apps/api/src/app';
import { createSyncServer } from '../apps/sync/src/server';

let mongo: MongoMemoryReplSet, client: MongoClient, app: ReturnType<typeof createApp>;
let sync: Awaited<ReturnType<typeof createSyncServer>>;
const original = { ...process.env },
  origin = 'http://localhost:5173';
const peers: WebSocket[] = [];
let token: string, board: string;
beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'live-comments-test-secret-over-thirty-two-characters',
    WEB_ORIGIN: origin,
    REQUIRE_EMAIL_VERIFICATION: '0',
    AUTH_RATE_LIMIT: '500',
    REDIS_URL: '',
    SYNC_VALIDATION_WORKERS: '0',
    SYNC_VALIDATION_CACHE: '0',
    COMMENT_RECOVERY_POLL_MS: '60000',
  });
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('comments-live')).connect();
  await ensureIndexes(client.db());
  app = createApp(client.db());
  sync = await createSyncServer(client.db());
  await new Promise<void>((done) => sync.http.listen(0, '127.0.0.1', done));
  const user = await request(app)
    .post('/api/v1/auth/register')
    .send({
      displayName: 'Comments',
      email: 'comments@example.com',
      password: 'comments fixture password',
    })
    .expect(201);
  token = user.body.accessToken;
  board = (
    await request(app)
      .post('/api/v1/boards')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Live comments' })
      .expect(201)
  ).body.board.id;
});
afterAll(async () => {
  for (const peer of peers) peer.terminate();
  await sync?.close();
  await app?.locals.close?.();
  await client?.close();
  await mongo?.stop();
  for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
  Object.assign(process.env, original);
});
async function join(boardId: string) {
  const ticket = await request(app)
    .post(`/api/v1/boards/${boardId}/ticket`)
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  const port = (sync.http.address() as { port: number }).port;
  const ws = new WebSocket(
    `ws://127.0.0.1:${port}/ws?boardId=${boardId}&ticket=${ticket.body.ticket}`,
    { headers: { Origin: origin } },
  );
  const messages: string[] = [];
  const ready = new Promise<void>((done, reject) => {
    ws.on('message', (data, binary) => {
      if (!binary) {
        messages.push(data.toString());
        if (JSON.parse(data.toString()).type === 'ready') done();
      }
    });
    ws.once('error', reject);
  });
  peers.push(ws);
  await ready;
  return { ws, messages };
}
describe('committed comment WebSocket invalidation', () => {
  it('pushes additions and deletion to a live board without the REST polling interval', async () => {
    const recipient = await join(board);
    await delay(1200); // Establish the replica-set change stream cursor.
    let before = recipient.messages.filter((m) => JSON.parse(m).type === 'comments-changed').length;
    const added = await request(app)
      .post(`/api/v1/boards/${board}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ x: 10, y: 20, text: 'Committed push' })
      .expect(201);
    await expect
      .poll(
        () => recipient.messages.filter((m) => JSON.parse(m).type === 'comments-changed').length,
        { timeout: 1800, interval: 20 },
      )
      .toBeGreaterThan(before);
    before = recipient.messages.filter((m) => JSON.parse(m).type === 'comments-changed').length;
    await request(app)
      .delete(`/api/v1/boards/${board}/comments/${added.body.comment.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    await expect
      .poll(
        () => recipient.messages.filter((m) => JSON.parse(m).type === 'comments-changed').length,
        { timeout: 1800, interval: 20 },
      )
      .toBeGreaterThan(before);
    expect(
      (
        await request(app)
          .get(`/api/v1/boards/${board}/comments`)
          .set('Authorization', `Bearer ${token}`)
      ).body.comments,
    ).toEqual([]);
  });
  it('does not broadcast another board’s comments', async () => {
    const other = (
      await request(app)
        .post('/api/v1/boards')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Separate board' })
        .expect(201)
    ).body.board.id;
    const recipient = await join(other);
    await delay(1200);
    const count = recipient.messages.filter(
      (m) => JSON.parse(m).type === 'comments-changed',
    ).length;
    await request(app)
      .post(`/api/v1/boards/${board}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ x: 0, y: 0, text: 'Private board comment' })
      .expect(201);
    await delay(400);
    expect(
      recipient.messages.filter((m) => JSON.parse(m).type === 'comments-changed'),
    ).toHaveLength(count);
  });
});
