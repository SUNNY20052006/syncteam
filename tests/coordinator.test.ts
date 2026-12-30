import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import request from 'supertest';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import {
  addObject,
  frame,
  frames,
  Frame,
  FrameAssembler,
  readObjects,
  REMOTE_ORIGIN,
} from '@syncteam/shared';
import { ensureIndexes, reserveEditor, loadBoardDocument, hash } from '@syncteam/server';
import {
  resolveOwner,
  canServe,
  releaseOwner,
  registerWorker,
  routeOwner,
} from '../apps/sync/src/ownership';
import { persistUpdate, compactBoard } from '../apps/sync/src/persistence';
import { createSyncServer } from '../apps/sync/src/server';
import { createApp } from '../apps/api/src/app';
import * as ownership from '../apps/sync/src/ownership';
import { ValidationPool } from '../apps/sync/src/validation-pool';

let mongo: MongoMemoryReplSet, client: MongoClient, app: ReturnType<typeof createApp>;
const services: Awaited<ReturnType<typeof createSyncServer>>[] = [],
  sockets: WebSocket[] = [];
const origin = 'http://localhost:5173';
const previous = process.env.SYNC_COORDINATOR;
const previousValidation = new Map(
  [
    'SYNC_VALIDATION_CACHE',
    'SYNC_VALIDATION_WORKERS',
    'SYNC_RSS_SOFT_MB',
    'SYNC_VALIDATION_CACHE_ROOMS',
  ].map((name) => [name, process.env[name]]),
);
beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    REQUIRE_EMAIL_VERIFICATION: '0',
    SYNC_COORDINATOR: '1',
    SYNC_VALIDATION_CACHE: '1',
    SYNC_VALIDATION_WORKERS: '1',
    SYNC_RSS_SOFT_MB: '2048',
    // This multi-node correctness suite keeps many boards open concurrently.
    // Compact-profile capacity (four rooms) is tested separately.
    SYNC_VALIDATION_CACHE_ROOMS: '32',
    JWT_SECRET: 'coordinator-test-only-secret-over-thirty-two-characters',
    WEB_ORIGIN: origin,
    HOST: '127.0.0.1',
    AUTH_RATE_LIMIT: '500',
  });
  delete process.env.REDIS_URL;
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('coordinators')).connect();
  await ensureIndexes(client.db());
  app = createApp(client.db());
  for (let i = 0; i < 2; i++) {
    const service = await createSyncServer(client.db());
    await new Promise<void>((done) => service.http.listen(0, '127.0.0.1', done));
    services.push(service);
  }
});
afterAll(async () => {
  for (const ws of sockets) ws.terminate();
  for (const s of services) await s.close();
  await app.locals.close?.();
  await client?.close();
  await mongo?.stop();
  if (previous === undefined) delete process.env.SYNC_COORDINATOR;
  else process.env.SYNC_COORDINATOR = previous;
  for (const [name, value] of previousValidation) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});
const port = (index: number) => (services[index].http.address() as { port: number }).port;
async function wait(test: () => boolean, timeout = 20000) {
  const start = performance.now();
  while (!test()) {
    if (performance.now() - start > timeout) throw new Error('Coordinator test timed out');
    await new Promise((done) => setTimeout(done, 10));
  }
}
async function board() {
  const id = randomUUID();
  await client.db().collection('boards').insertOne({ id, seq: 0 });
  return id;
}
function update(id: string) {
  const doc = new Y.Doc();
  addObject(doc, { id, type: 'rectangle', x: 1, y: 2 });
  const bytes = Y.encodeStateAsUpdateV2(doc);
  doc.destroy();
  return bytes;
}
async function account() {
  const r = await request(app)
    .post('/api/v1/auth/register')
    .send({
      email: `${randomUUID()}@example.com`,
      password: 'coordinator test password',
      displayName: 'Test editor',
    })
    .expect(201);
  return { token: r.body.accessToken, id: r.body.user.id };
}
async function connect(token: string, id: string, index: number, expiresInSeconds?: number) {
  const ticket = await request(app)
    .post(`/api/v1/boards/${id}/ticket`)
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  if (expiresInSeconds)
    await client
      .db()
      .collection('ws_tickets')
      .updateOne(
        { tokenHash: hash(ticket.body.ticket) },
        { $set: { 'user.exp': Math.floor(Date.now() / 1000) + expiresInSeconds } },
      );
  const ws = new WebSocket(
    `ws://127.0.0.1:${port(index)}/ws?boardId=${id}&ticket=${ticket.body.ticket}`,
    { origin },
  );
  sockets.push(ws);
  const doc = new Y.Doc(),
    assembler = new FrameAssembler(),
    ack = new Set<number>(),
    errors: string[] = [],
    controls: string[] = [];
  let ready: any,
    serial = 100;
  const send = (bytes: Uint8Array) => {
    const n = ++serial;
    for (const part of frames(Frame.Update, bytes, n)) ws.send(part);
    return n;
  };
  ws.on('message', (data, binary) => {
    if (!binary) {
      const m = JSON.parse(data.toString());
      if (m.type === 'ready') ready = m;
      if (m.type === 'error') errors.push(m.code);
      controls.push(m.type);
      return;
    }
    const m = assembler.accept(new Uint8Array(data as Buffer));
    if (!m) return;
    if (m.kind === Frame.Vector) send(Y.encodeStateAsUpdateV2(doc, m.payload));
    if (m.kind === Frame.Update) Y.applyUpdateV2(doc, m.payload, REMOTE_ORIGIN);
    if (m.kind === Frame.Ack) ack.add(m.id);
  });
  ws.on('error', () => errors.push('SOCKET_ERROR'));
  ws.on('open', () => ws.send(frame(Frame.Vector, Y.encodeStateVector(doc))));
  await wait(() => {
    if (ws.readyState === WebSocket.CLOSED)
      throw new Error(`Coordinator join closed: ${errors.join(', ')}`);
    return ready && ack.size > 0;
  });
  return { ws, doc, ack, errors, controls, ready, send };
}
describe('board coordinators', () => {
  it('ACKs a durable journal while validator promotion waits, but fences the next prepare behind promotion', async () => {
    const id = await board(),
      user = await account();
    await client
      .db()
      .collection('memberships')
      .insertOne({ boardId: id, userId: user.id, role: 'owner' });
    const peer = await connect(user.token, id, 0);
    const commit = ValidationPool.prototype.commit,
      prepare = ValidationPool.prototype.prepare;
    let release!: () => void,
      held = false,
      prepares = 0;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    const promotion = vi
      .spyOn(ValidationPool.prototype, 'commit')
      .mockImplementation(async function (this: ValidationPool, key, sequence) {
        if (key?.boardId === id && !held) {
          held = true;
          await gate;
        }
        return commit.call(this, key, sequence);
      });
    const preparing = vi.spyOn(ValidationPool.prototype, 'prepare').mockImplementation(function (
      this: ValidationPool,
      ...args
    ) {
      if (args[0].boardId === id) prepares++;
      return prepare.apply(this, args);
    });
    try {
      const first = peer.send(update('first-durable'));
      await wait(() => peer.ack.has(first));
      expect(held).toBe(true);
      const saved = await loadBoardDocument(client.db(), id);
      try {
        expect(readObjects(saved).map((o) => o.id)).toContain('first-durable');
      } finally {
        saved.destroy();
      }
      const second = peer.send(update('second-durable'));
      await new Promise((done) => setTimeout(done, 100));
      expect(prepares).toBe(1);
      expect(peer.ack.has(second)).toBe(false);
      release();
      await wait(() => peer.ack.has(second));
      expect(peer.errors).toEqual([]);
      expect(prepares).toBe(2);
    } finally {
      release();
      promotion.mockRestore();
      preparing.mockRestore();
      peer.doc.destroy();
    }
  });
  it('admits simultaneous first joins while a successful owner claim response is delayed', async () => {
    const id = await board(),
      user = await account();
    await client
      .db()
      .collection('memberships')
      .insertOne({ boardId: id, userId: user.id, role: 'owner' });
    const route = ownership.routeOwner;
    let delayedClaims = 0;
    const spy = vi.spyOn(ownership, 'routeOwner').mockImplementation(async (...args) => {
      const owner = await route(...args);
      if (args[1] === id && owner.deadline) {
        delayedClaims++;
        await new Promise((done) => setTimeout(done, 200));
      }
      return owner;
    });
    const peers: Awaited<ReturnType<typeof connect>>[] = [];
    try {
      peers.push(
        ...(await Promise.all(Array.from({ length: 4 }, () => connect(user.token, id, 0)))),
      );
      expect(delayedClaims).toBe(1);
      expect(new Set(peers.map((peer) => peer.ready.nodeId)).size).toBe(1);
      const sequence = peers[0].send(update('parallel-admission'));
      await wait(
        () =>
          peers[0].ack.has(sequence) &&
          peers.every((peer) => peer.doc.getMap('objects').has('parallel-admission')),
      );
      expect(peers.flatMap((peer) => peer.errors)).toEqual([]);
      expect(readObjects(await loadBoardDocument(client.db(), id))).toHaveLength(1);
    } finally {
      spy.mockRestore();
      for (const peer of peers) {
        peer.ws.terminate();
        peer.doc.destroy();
      }
    }
  });
  it('rejects additional joins under RSS pressure while an admitted editor can still commit', async () => {
    const id = await board(),
      user = await account();
    await client
      .db()
      .collection('memberships')
      .insertOne({ boardId: id, userId: user.id, role: 'owner' });
    const peer = await connect(user.token, id, 0);
    const previous = process.env.SYNC_RSS_SOFT_MB;
    process.env.SYNC_RSS_SOFT_MB = '1';
    let limited: Awaited<ReturnType<typeof createSyncServer>>;
    try {
      limited = await createSyncServer(client.db());
    } finally {
      process.env.SYNC_RSS_SOFT_MB = previous;
    }
    await new Promise<void>((done) => limited.http.listen(0, '127.0.0.1', done));
    try {
      const ticket = await request(app)
        .post(`/api/v1/boards/${id}/ticket`)
        .set('Authorization', `Bearer ${user.token}`)
        .expect(200);
      const status = await new Promise<number | undefined>((done, reject) => {
        const ws = new WebSocket(
          `ws://127.0.0.1:${(limited.http.address() as { port: number }).port}/ws?boardId=${id}&ticket=${ticket.body.ticket}`,
          { origin },
        );
        ws.on('error', () => {});
        ws.once('open', () => {
          ws.terminate();
          reject(new Error('Memory-pressure admission was bypassed'));
        });
        ws.once('unexpected-response', (_req, res) => {
          res.resume();
          done(res.statusCode);
          ws.terminate();
        });
      });
      expect(status).toBe(503);
      const n = peer.send(update('pressure-safe-edit'));
      await wait(() => peer.ack.has(n));
      expect(peer.ws.readyState).toBe(WebSocket.OPEN);
      expect(peer.errors).toEqual([]);
    } finally {
      await limited.close();
      peer.doc.destroy();
    }
  });
  it('renews the same socket with a fresh single-use same-session ticket without losing edits', async () => {
    const id = await board(),
      user = await account();
    await client
      .db()
      .collection('memberships')
      .insertOne({ boardId: id, userId: user.id, role: 'owner' });
    const peer = await connect(user.token, id, 0, 10);
    await wait(() => peer.controls.includes('renew-session'));
    const ticket = await request(app)
      .post(`/api/v1/boards/${id}/ticket`)
      .set('Authorization', `Bearer ${user.token}`)
      .expect(200);
    peer.ws.send(JSON.stringify({ type: 'reauth', ticket: ticket.body.ticket }));
    await wait(() => peer.controls.includes('session-renewed') || peer.errors.length > 0);
    expect(peer.errors).toEqual([]);
    await new Promise((done) => setTimeout(done, 10500));
    expect(peer.ws.readyState).toBe(WebSocket.OPEN);
    const n = peer.send(update('renewed-edit'));
    await wait(() => peer.ack.has(n));
    expect(peer.errors).toEqual([]);
    expect(peer.controls.filter((t) => t === 'ready')).toHaveLength(1);
    expect(
      await client
        .db()
        .collection('ws_tickets')
        .findOne({ tokenHash: hash(ticket.body.ticket) }),
    ).toBeNull();
    peer.ws.send(JSON.stringify({ type: 'reauth', ticket: ticket.body.ticket }));
    await wait(() => peer.ws.readyState === WebSocket.CLOSED);
    expect(peer.errors).toContain('SESSION_EXPIRED');
    peer.doc.destroy();
  });
  it('still expires an unrenewed socket', async () => {
    const id = await board(),
      user = await account();
    await client
      .db()
      .collection('memberships')
      .insertOne({ boardId: id, userId: user.id, role: 'owner' });
    const peer = await connect(user.token, id, 0, 3);
    let code: number | undefined;
    peer.ws.on('close', (value) => {
      code = value;
    });
    await wait(() => peer.ws.readyState === WebSocket.CLOSED);
    expect(code).toBe(4401);
    expect(peer.controls).not.toContain('session-renewed');
    peer.doc.destroy();
  });
  for (const invalid of ['other-user', 'other-board', 'revoked'] as const)
    it(`rejects ${invalid} session renewal without extending access`, async () => {
      const id = await board(),
        user = await account(),
        other = await account();
      await client
        .db()
        .collection('memberships')
        .insertMany([
          { boardId: id, userId: user.id, role: 'owner' },
          { boardId: id, userId: other.id, role: 'editor' },
        ]);
      const peer = await connect(user.token, id, 0, 10);
      await wait(() => peer.controls.includes('renew-session'));
      let ticketBoard = id;
      if (invalid === 'other-board') {
        ticketBoard = await board();
        await client
          .db()
          .collection('memberships')
          .insertOne({ boardId: ticketBoard, userId: user.id, role: 'owner' });
      }
      const token = invalid === 'other-user' ? other.token : user.token;
      const ticket = await request(app)
        .post(`/api/v1/boards/${ticketBoard}/ticket`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      if (invalid === 'revoked')
        await client
          .db()
          .collection('refresh_families')
          .updateMany({ userId: user.id }, { $set: { revoked: true } });
      peer.ws.send(JSON.stringify({ type: 'reauth', ticket: ticket.body.ticket }));
      await wait(() => peer.ws.readyState === WebSocket.CLOSED);
      expect(peer.errors).toContain('SESSION_EXPIRED');
      expect(peer.controls).not.toContain('session-renewed');
      peer.doc.destroy();
    });
  for (const outcome of ['before', 'after'] as const)
    it(`reconciles an unknown ${outcome}-commit failure without an early ACK or poisoned worker state`, async () => {
      const id = await board(),
        user = await account();
      await client
        .db()
        .collection('memberships')
        .insertOne({ boardId: id, userId: user.id, role: 'owner' });
      const peer = await connect(user.token, id, 0);
      const originalStart = client.startSession.bind(client);
      let armed = true;
      const spy = vi.spyOn(client, 'startSession').mockImplementation((options) => {
        const session = originalStart(options),
          commit = session.commitTransaction.bind(session);
        session.commitTransaction = async () => {
          if (!armed) return commit();
          armed = false;
          if (outcome === 'after') await commit();
          throw new Error('Injected unknown transaction outcome');
        };
        return session;
      });
      try {
        const message = peer.send(update(`uncertain-${outcome}`));
        await wait(() => peer.errors.length > 0);
        expect(peer.ack.has(message)).toBe(false);
        const durable = await loadBoardDocument(client.db(), id);
        expect(readObjects(durable).some((o) => o.id === `uncertain-${outcome}`)).toBe(
          outcome === 'after',
        );
        durable.destroy();
        spy.mockRestore();
        peer.ws.terminate();
        const recovered = await connect(user.token, id, 1),
          next = recovered.send(update(`next-${outcome}`));
        await wait(() => recovered.ack.has(next));
        const saved = await loadBoardDocument(client.db(), id);
        expect(readObjects(saved).some((o) => o.id === `uncertain-${outcome}`)).toBe(
          outcome === 'after',
        );
        expect(readObjects(saved).some((o) => o.id === `next-${outcome}`)).toBe(true);
        saved.destroy();
        recovered.ws.terminate();
        recovered.doc.destroy();
      } finally {
        spy.mockRestore();
        peer.ws.terminate();
        peer.doc.destroy();
      }
    });
  it('spreads unclaimed boards across live workers and keeps an active board on its fenced owner', async () => {
    const db = client.db('coordinator-distribution');
    await registerWorker(db, 'worker-a', 'http://127.0.0.1:1');
    await registerWorker(db, 'worker-b', 'http://127.0.0.1:2');
    const owners = new Set<string>();
    for (let n = 0; n < 16; n++) {
      const id = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
      await db.collection('boards').insertOne({ id, seq: 0 });
      let route = await routeOwner(db, id, 'worker-a', 'http://127.0.0.1:1');
      if (route.nodeId === 'worker-b')
        route = await routeOwner(db, id, 'worker-b', 'http://127.0.0.1:2');
      owners.add(route.nodeId);
      const again = await routeOwner(db, id, 'other-ingress', 'http://127.0.0.1:3');
      expect(again.nodeId).toBe(route.nodeId);
      expect(again.epoch).toBe(route.epoch);
    }
    expect(owners.size).toBe(2);
  });
  it('serializes claims and fences old and alternate writers after transfer', async () => {
    const id = await board();
    const claims = await Promise.all([
      resolveOwner(client.db(), id, 'a', 'http://127.0.0.1:1'),
      resolveOwner(client.db(), id, 'b', 'http://127.0.0.1:2'),
    ]);
    expect(claims[0].nodeId).toBe(claims[1].nodeId);
    expect(claims[0].epoch).toBe(1);
    const first = claims.find((c) => c.deadline > 0)!;
    expect(canServe(first)).toBe(true);
    await releaseOwner(client.db(), id, first);
    const next = await resolveOwner(client.db(), id, 'replacement', 'http://127.0.0.1:3');
    expect(next.epoch).toBe(2);
    await expect(
      persistUpdate(client.db(), id, update('stale'), 'old', { owner: first, expectedSeq: 0 }),
    ).rejects.toMatchObject({ code: 'OWNER_FENCED' });
    await expect(
      persistUpdate(client.db(), id, update('alternate'), 'operator'),
    ).rejects.toMatchObject({ code: 'OWNER_FENCED' });
    expect(await client.db().collection('board_updates').countDocuments({ boardId: id })).toBe(0);
  });
  it('journals a complete mixed-sender batch with one revision and fences compaction', async () => {
    const id = await board(),
      owner = await resolveOwner(client.db(), id, 'a', 'http://127.0.0.1:1');
    await reserveEditor(client.db(), id, 'u1', 'c1');
    await reserveEditor(client.db(), id, 'u2', 'c2');
    const boards = client.db().collection('boards');
    await boards.updateOne({ id }, [{ $set: { ownerLeaseUntil: { $add: ['$$NOW', 2000] } } }]);
    const before = await boards.findOne({ id });
    const seq = await persistUpdate(
      client.db(),
      id,
      Y.mergeUpdatesV2([update('one'), update('two')]),
      'batch',
      {
        owner,
        expectedSeq: 0,
        sources: [
          { userId: 'u1', clientId: 'c1', messageId: 1 },
          { userId: 'u2', clientId: 'c2', messageId: 2 },
        ],
      },
    );
    expect(seq).toBe(1);
    const renewed = await boards.findOne({ id });
    expect(renewed!.ownerLeaseUntil.getTime()).toBeGreaterThan(before!.ownerLeaseUntil.getTime());
    expect(renewed!.ownerEpoch).toBe(before!.ownerEpoch);
    await expect(
      persistUpdate(client.db(), id, update('stale'), 'batch', {
        owner: { ...owner, epoch: owner.epoch + 1 },
        expectedSeq: 1,
        sources: [{ userId: 'u1', clientId: 'c1', messageId: 3 }],
      }),
    ).rejects.toMatchObject({ code: 'OWNER_FENCED' });
    expect(await boards.findOne({ id })).toMatchObject({
      seq: 1,
      ownerLeaseUntil: renewed!.ownerLeaseUntil,
    });
    expect(
      (await client.db().collection('board_updates').findOne({ boardId: id }))?.sources,
    ).toHaveLength(2);
    await expect(compactBoard(client.db(), id)).rejects.toThrow();
    expect(await compactBoard(client.db(), id, owner)).toBe(true);
    const doc = await loadBoardDocument(client.db(), id);
    expect(
      readObjects(doc)
        .map((o) => o.id)
        .sort(),
    ).toEqual(['one', 'two']);
    doc.destroy();
  });
  it('routes two ingress nodes to one writer and excludes an invalid contributor without losing valid ACKs', async () => {
    const id = await board(),
      users = await Promise.all([account(), account(), account()]);
    await client
      .db()
      .collection('memberships')
      .insertMany(
        users.map((u, i) => ({ boardId: id, userId: u.id, role: i ? 'editor' : 'owner' })),
      );
    const a = await connect(users[0].token, id, 0),
      b = await connect(users[1].token, id, 1),
      bad = await connect(users[2].token, id, 1);
    expect(a.ready.nodeId).toBe(b.ready.nodeId);
    expect(bad.ready.nodeId).toBe(a.ready.nodeId);
    const hostile = new Y.Doc();
    hostile.getMap('unknown-root').set('bad', true);
    const x = a.send(update('valid-a')),
      y = b.send(update('valid-b')),
      z = bad.send(Y.encodeStateAsUpdateV2(hostile));
    hostile.destroy();
    await wait(() => a.ack.has(x) && b.ack.has(y) && bad.ws.readyState === WebSocket.CLOSED);
    expect(bad.ack.has(z)).toBe(false);
    const doc = await loadBoardDocument(client.db(), id);
    expect(
      readObjects(doc)
        .map((o) => o.id)
        .sort(),
    ).toEqual(['valid-a', 'valid-b']);
    expect([...doc.share.keys()]).not.toContain('unknown-root');
    doc.destroy();
  });
  it('isolates a recovery-reference quota failure without losing another contributor’s ACK', async () => {
    const id = await board(),
      users = await Promise.all([account(), account()]);
    await client
      .db()
      .collection('memberships')
      .insertMany(users.map((u) => ({ boardId: id, userId: u.id, role: 'editor' })));
    const a = await connect(users[0].token, id, 0),
      b = await connect(users[1].token, id, 1);
    await client
      .db()
      .collection('canvas_image_pins')
      .insertMany(Array.from({ length: 10000 }, () => ({ boardId: id, imageId: randomUUID() })));
    const room = services.find((service) => service.rooms.has(id))!.rooms.get(id)!;
    let unblock!: () => void;
    room.chain = room.chain.then(
      () =>
        new Promise<void>((done) => {
          unblock = done;
        }),
    );
    const image = new Y.Doc();
    addObject(image, { id: 'over-limit-image', type: 'image', x: 0, y: 0, imageId: randomUUID() });
    const valid = a.send(update('unaffected-drawing')),
      limited = b.send(Y.encodeStateAsUpdateV2(image));
    try {
      await wait(() => room.pending.length === 2);
    } finally {
      unblock();
    }
    await wait(() => a.ack.has(valid) && b.errors.includes('IMAGE_RECOVERY_LIMIT'));
    expect(b.ack.has(limited)).toBe(false);
    const doc = await loadBoardDocument(client.db(), id);
    expect(readObjects(doc).map((o) => o.id)).toEqual(['unaffected-drawing']);
    doc.destroy();
    image.destroy();
  });
  it('keeps the catch-up memory reservation while independent presence bypasses a blocked commit', async () => {
    const id = await board(),
      users = await Promise.all([account(), account()]);
    await client
      .db()
      .collection('memberships')
      .insertMany(users.map((u) => ({ boardId: id, userId: u.id, role: 'editor' })));
    const a = await connect(users[0].token, id, 0),
      b = await connect(users[1].token, id, 1);
    const room = services.find((service) => service.rooms.has(id))!.rooms.get(id)!;
    const previousLimit = process.env.MAX_CATCHUP_BUFFER_BYTES;
    const payload = new Uint8Array(600 * 1024);
    process.env.MAX_CATCHUP_BUFFER_BYTES = String(payload.length);
    let unblock!: () => void;
    const blocked = new Promise<void>((done) => {
      unblock = done;
    });
    room.chain = room.chain.then(() => blocked);
    try {
      a.send(payload);
      await wait(() => room.pending.length === 1);
      a.ws.send(JSON.stringify({ type: 'awareness', cursor: { x: 83, y: 47 }, selection: [] }));
      await wait(() => [...room.peers].some((peer) => peer.presence.cursor?.x === 83));
      // Presence must not release another handler's completed, but still pending, chunk stream.
      b.ws.send(frames(Frame.Update, payload, 900)[0]);
      await wait(() => b.errors.includes('CATCHUP_BUSY'), 3000);
      expect(b.ws.readyState).not.toBe(WebSocket.OPEN);
    } finally {
      unblock();
      if (previousLimit === undefined) delete process.env.MAX_CATCHUP_BUFFER_BYTES;
      else process.env.MAX_CATCHUP_BUFFER_BYTES = previousLimit;
      await room.chain;
      a.ws.terminate();
      b.ws.terminate();
    }
  });
  it('recovers acknowledged state on a replacement and prevents expired serving authority sending data', async () => {
    const id = await board(),
      u = await account();
    await client
      .db()
      .collection('memberships')
      .insertOne({ boardId: id, userId: u.id, role: 'owner' });
    const old = await connect(u.token, id, 0),
      n = old.send(update('durable'));
    await wait(() => old.ack.has(n));
    const ownerIndex = services.findIndex((s) => s.rooms.has(id));
    const room = services[ownerIndex].rooms.get(id)!;
    room.owner!.deadline = 0;
    await client
      .db()
      .collection('boards')
      .updateOne({ id }, { $set: { ownerLeaseUntil: new Date(0) } });
    const fresh = await connect(u.token, id, 1 - ownerIndex);
    await wait(() => readObjects(fresh.doc).some((o) => o.id === 'durable'));
    const stale = old.send(update('must-not-commit'));
    await wait(() => old.ws.readyState === WebSocket.CLOSED);
    expect(old.ack.has(stale)).toBe(false);
    const doc = await loadBoardDocument(client.db(), id);
    expect(readObjects(doc).map((o) => o.id)).toEqual(['durable']);
    doc.destroy();
  });
  it('continues fenced service for an owned board when new coordinator migrations are disabled', async () => {
    process.env.SYNC_COORDINATOR = '0';
    let service: Awaited<ReturnType<typeof createSyncServer>>;
    try {
      service = await createSyncServer(client.db());
    } finally {
      process.env.SYNC_COORDINATOR = '1';
    }
    await new Promise<void>((done) => service.http.listen(0, '127.0.0.1', done));
    const index = services.push(service) - 1;
    const nodes = await Promise.all(
      services.map(
        async (s) => JSON.parse((await request(s.http).get('/readyz')).text).nodeId as string,
      ),
    );
    let id: string;
    do {
      id = randomUUID();
    } while (
      nodes.some(
        (node) =>
          createHash('sha256').update(`${id}:${node}`).digest('hex') >
          createHash('sha256').update(`${id}:${nodes[index]}`).digest('hex'),
      )
    );
    await client.db().collection('boards').insertOne({ id, seq: 0, syncMode: 'coordinator-v1' });
    const u = await account();
    await client
      .db()
      .collection('memberships')
      .insertOne({ boardId: id, userId: u.id, role: 'owner' });
    const peer = await connect(u.token, id, index);
    expect(peer.ready.nodeId).toBe(nodes[index]);
    expect(service.rooms.get(id)!.owner?.epoch).toBeGreaterThan(0);
    const n = peer.send(update('still-fenced'));
    await wait(() => peer.ack.has(n));
    await expect(
      persistUpdate(client.db(), id, update('unfenced'), 'alternate'),
    ).rejects.toMatchObject({ code: 'OWNER_FENCED' });
  });
});
