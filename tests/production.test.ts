import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import * as Y from 'yjs';
import request from 'supertest';
import { addObject, readObjects } from '@syncteam/shared';
import { ensureIndexes, loadBoardDocument, reserveEditor, renewEditor } from '@syncteam/server';
import { compactBoard, persistUpdate } from '../apps/sync/src/persistence';
import { MongoRateLimitStore } from '../apps/api/src/rate-limit-store';
import { createApp } from '../apps/api/src/app';

let mongo: MongoMemoryReplSet, client: MongoClient;
beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.REQUIRE_EMAIL_VERIFICATION = '0';
  process.env.JWT_SECRET = 'isolated-production-verification-secret-with-more-than-32-characters';
  process.env.WEB_ORIGIN = 'http://localhost:5173';
  process.env.AUTH_RATE_LIMIT = '500';
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 3, configSettings: { electionTimeoutMillis: 10000 } },
  });
  client = await new MongoClient(mongo.getUri('production-tests')).connect();
  await ensureIndexes(client.db());
});
afterAll(async () => {
  await client?.close();
  await mongo?.stop();
});

async function board() {
  const id = randomUUID();
  await client.db().collection('boards').insertOne({ id, seq: 0, deleted: false });
  return id;
}
function update(id: string) {
  const doc = new Y.Doc();
  try {
    addObject(doc, { id, type: 'rectangle', x: 1, y: 2 });
    return Y.encodeStateAsUpdateV2(doc);
  } finally {
    doc.destroy();
  }
}

describe('production consistency', () => {
  it('admits four unique users across concurrent admissions and fences expired writers', async () => {
    const id = await board();
    const attempts = await Promise.all(
      [0, 1, 2, 3, 4].map(async (n) => ({
        n,
        accepted: await reserveEditor(client.db(), id, `user-${n}`, `client-${n}`),
      })),
    );
    expect(attempts.filter((a) => a.accepted)).toHaveLength(4);
    const old = attempts.find((a) => a.accepted)!.n;
    expect(await renewEditor(client.db(), id, `user-${old}`, `client-${old}`)).toBe(true);
    expect(await renewEditor(client.db(), id, 'wrong-user', `client-${old}`)).toBe(false);
    const waiting = attempts.find((a) => !a.accepted)!.n;
    expect(await reserveEditor(client.db(), id, `user-${old}`, 'duplicate-tab')).toBe(true);
    await client
      .db()
      .collection('boards')
      .updateOne(
        { id },
        { $set: { 'editorLeases.$[lease].expiresAt': new Date(0) } },
        { arrayFilters: [{ 'lease.userId': `user-${old}` }] },
      );
    expect(await reserveEditor(client.db(), id, `user-${waiting}`, `client-${waiting}`)).toBe(true);
    expect(await renewEditor(client.db(), id, `user-${old}`, `client-${old}`)).toBe(false);
    await expect(
      persistUpdate(client.db(), id, update('expired'), `client-${old}`, { userId: `user-${old}` }),
    ).rejects.toMatchObject({ code: 'EDITOR_LEASE_EXPIRED' });
    expect(await client.db().collection('board_updates').countDocuments({ boardId: id })).toBe(0);
  });

  it('compacts while appends and reads run, retaining every committed object and bounded checkpoints', async () => {
    const id = await board();
    await Promise.all(
      Array.from({ length: 20 }, (_, n) =>
        persistUpdate(client.db(), id, update(`before-${n}`), 'test'),
      ),
    );
    const writers = Promise.all(
      Array.from({ length: 20 }, (_, n) =>
        persistUpdate(client.db(), id, update(`during-${n}`), 'test'),
      ),
    );
    const readers = Promise.all(
      Array.from({ length: 5 }, async () => {
        const doc = await loadBoardDocument(client.db(), id);
        try {
          expect(readObjects(doc).length).toBeGreaterThanOrEqual(20);
        } finally {
          doc.destroy();
        }
      }),
    );
    await Promise.all([
      writers,
      readers,
      compactBoard(client.db(), id),
      compactBoard(client.db(), id),
    ]);
    process.env.SNAPSHOT_RETENTION = '3';
    try {
      for (let n = 0; n < 5; n++) await compactBoard(client.db(), id);
    } finally {
      delete process.env.SNAPSHOT_RETENTION;
    }
    const doc = await loadBoardDocument(client.db(), id);
    try {
      expect(readObjects(doc)).toHaveLength(40);
    } finally {
      doc.destroy();
    }
    expect(await client.db().collection('board_updates').countDocuments({ boardId: id })).toBe(0);
    expect(await client.db().collection('board_snapshots').countDocuments({ boardId: id })).toBe(3);
  });

  it('shares atomic rate-limit counters across independent API stores and resets expired windows', async () => {
    const stores = [
      new MongoRateLimitStore(client.db(), 'shared-test'),
      new MongoRateLimitStore(client.db(), 'shared-test'),
    ];
    const hits = await Promise.all(
      Array.from({ length: 100 }, (_, n) => stores[n % 2].increment('same-client')),
    );
    expect(hits.map((hit) => hit.totalHits).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 100 }, (_, n) => n + 1),
    );
    await client
      .db()
      .collection('rate_limits')
      .updateMany({ _id: /^shared-test:/ } as never, { $set: { expiresAt: new Date(0) } });
    expect((await stores[0].increment('same-client')).totalHits).toBe(1);
  });

  it('invalidates an existing access token on every API replica after logout', async () => {
    const a = createApp(client.db()),
      b = createApp(client.db());
    const registered = await request(a)
      .post('/api/v1/auth/register')
      .send({
        email: 'session-revocation@example.com',
        password: 'session test password long',
        displayName: 'Session test',
      })
      .expect(201);
    const auth = { Authorization: `Bearer ${registered.body.accessToken}` };
    await request(b).get('/api/v1/auth/me').set(auth).expect(200);
    await request(a)
      .post('/api/v1/auth/logout')
      .set('Origin', process.env.WEB_ORIGIN!)
      .set('Cookie', registered.headers['set-cookie'][0])
      .expect(204);
    await request(b).get('/api/v1/auth/me').set(auth).expect(401);
  });

  it('retains acknowledged updates after killing the elected MongoDB primary', async () => {
    const id = await board();
    await persistUpdate(client.db(), id, update('before-primary-crash'), 'test');
    const hello = await client.db().command({ hello: 1 });
    const primary = mongo.servers.find(
      (server) => server.instanceInfo?.port === Number(hello.primary.split(':').at(-1)),
    );
    expect(primary).toBeDefined();
    const instance = primary!.instanceInfo!.instance;
    const process = instance.mongodProcess!;
    const exited = new Promise<void>((done) => process.once('exit', () => done()));
    process.kill('SIGKILL');
    await exited;
    // The test harness retains this reference after an external process kill.
    instance.mongodProcess = undefined;
    // Let this same client's topology discover the elected replacement before
    // testing post-failover writes. The kill invalidates an existing socket.
    await expect
      .poll(
        async () => {
          const elected = await client.db().command({ hello: 1 });
          return elected.isWritablePrimary && elected.primary !== hello.primary;
        },
        { timeout: 60000, interval: 100 },
      )
      .toBe(true);
    await persistUpdate(client.db(), id, update('after-primary-crash'), 'test');
    const doc = await loadBoardDocument(client.db(), id);
    try {
      expect(
        readObjects(doc)
          .map((o) => o.id)
          .sort(),
      ).toEqual(['after-primary-crash', 'before-primary-crash']);
    } finally {
      doc.destroy();
    }
  });
});
