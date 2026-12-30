import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { resolve } from 'node:path';
import request from 'supertest';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import {
  addObject,
  patchObject,
  Frame,
  frames,
  frame,
  FrameAssembler,
  previewSampleSchema,
  remotePreviewSchema,
  blendPreviewPose,
} from '@syncteam/shared';
import { ensureIndexes, previewAuthority } from '@syncteam/server';
import { PreviewAuthority } from '../packages/server/src/preview-authority';
import { createSyncServer } from '../apps/sync/src/server';
import { createApp } from '../apps/api/src/app';
import { PreviewChannel } from '../apps/web/src/preview-channel';
import { BatchController, PoseBatch } from '../apps/sync/src/batch-controller';
import { AuthorityBatcher } from '../apps/sync/src/authorization';
import { PreviewRelay } from '../apps/sync/src/previews';
import { Registry } from 'prom-client';

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(check: () => boolean) {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await pause(10);
  }
  throw new Error('Preview test timed out');
}
const origin = 'http://localhost:5173',
  sockets: WebSocket[] = [];
const names = [
  'NODE_ENV',
  'JWT_SECRET',
  'WEB_ORIGIN',
  'HOST',
  'REDIS_URL',
  'REQUIRE_EMAIL_VERIFICATION',
  'SYNC_PREVIEWS',
  'SYNC_PREVIEW_AUTH_CACHE',
  'SYNC_INK_PREVIEWS',
  'SYNC_VALIDATION_CACHE_ROOMS',
  'MAX_ACTIVE_ROOMS',
  'MAX_CONNECTIONS_PER_NODE',
  'SYNC_BATCH_DELAY_MS',
  'SYNC_LATENCY_BATCHING',
  'SYNC_ADAPTIVE_BATCHING',
  'SYNC_VALIDATION_WORKERS',
  'SYNC_VALIDATION_CACHE',
  'AUTH_RATE_LIMIT',
];
const previous = new Map(names.map((k) => [k, process.env[k]]));
let mongo: MongoMemoryReplSet,
  client: MongoClient,
  app: ReturnType<typeof createApp>,
  server: Awaited<ReturnType<typeof createSyncServer>>;
const users: { token: string; id: string; cookie: string }[] = [];
// Protocol tests share their process with Vitest and password setup. Resource
// acceptance uses the separate unmocked production-host browser benchmark.
let cpu: ReturnType<typeof vi.spyOn>;
beforeAll(async () => {
  cpu = vi.spyOn(process, 'cpuUsage').mockReturnValue({ user: 0, system: 0 });
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'isolated-preview-tests-secret-over-thirty-two-characters',
    WEB_ORIGIN: origin,
    HOST: '127.0.0.1',
    REDIS_URL: '',
    REQUIRE_EMAIL_VERIFICATION: '0',
    SYNC_PREVIEWS: '1',
    SYNC_PREVIEW_AUTH_CACHE: '1',
    SYNC_INK_PREVIEWS: '1',
    SYNC_VALIDATION_CACHE_ROOMS: '32',
    MAX_ACTIVE_ROOMS: '32',
    MAX_CONNECTIONS_PER_NODE: '64',
    SYNC_BATCH_DELAY_MS: '250',
    SYNC_LATENCY_BATCHING: '0',
    SYNC_ADAPTIVE_BATCHING: '0',
    SYNC_VALIDATION_WORKERS: '1',
    SYNC_VALIDATION_CACHE: '1',
    AUTH_RATE_LIMIT: '500',
  });
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('preview-tests')).connect();
  await ensureIndexes(client.db());
  app = createApp(client.db());
  server = await createSyncServer(client.db(), {
    requestHandler: app,
    metricsToken: 'isolated-preview-metrics',
  });
  await new Promise<void>((r) => server.http.listen(0, '127.0.0.1', r));
  for (let i = 0; i < 3; i++) {
    const r = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `preview-${i}@example.com`,
        password: 'isolated preview test password',
        displayName: `Preview ${i}`,
      })
      .expect(201);
    users.push({
      token: r.body.accessToken,
      id: r.body.user.id,
      cookie: r.headers['set-cookie'][0].split(';')[0],
    });
  }
});
afterAll(async () => {
  for (const s of sockets) s.terminate();
  await server?.close();
  await app?.locals.close?.();
  await client?.close();
  await mongo?.stop();
  cpu.mockRestore();
  for (const [k, v] of previous)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
async function board() {
  const r = await request(app)
    .post('/api/v1/boards')
    .set('Authorization', 'Bearer ' + users[0].token)
    .send({ title: 'Preview correctness' })
    .expect(201);
  const id = r.body.board.id;
  for (let i = 1; i < 3; i++)
    await request(app)
      .post(`/api/v1/boards/${id}/members`)
      .set('Authorization', 'Bearer ' + users[0].token)
      .send({ email: `preview-${i}@example.com`, role: i === 2 ? 'viewer' : 'editor' })
      .expect(201);
  return id;
}
async function connect(id: string, user = 0, opt = true, ink = false) {
  const r = await request(app)
    .post(`/api/v1/boards/${id}/ticket`)
    .set('Authorization', 'Bearer ' + users[user].token)
    .expect(200);
  const ws = new WebSocket(
    `ws://127.0.0.1:${(server.http.address() as any).port}/ws?boardId=${id}&ticket=${r.body.ticket}`,
    { origin },
  );
  sockets.push(ws);
  const doc = new Y.Doc(),
    assembler = new FrameAssembler(),
    messages: any[] = [],
    delivery: string[] = [],
    acks = new Set<number>();
  let ready: any,
    received = false,
    serial = 0;
  const send = (update: Uint8Array, coverage?: { gesture: number; sample: number }) => {
    const n = ++serial;
    if (coverage) ws.send(JSON.stringify({ type: 'covers', v: 1, messageId: n, coverage }));
    for (const p of frames(Frame.Update, update, n)) ws.send(p);
    return n;
  };
  ws.on('message', (raw, binary) => {
    if (!binary) {
      const m = JSON.parse(raw.toString());
      messages.push(m);
      if (m.type === 'settled') delivery.push('settled');
      if (m.type === 'ready') ready = m;
      return;
    }
    const m = assembler.accept(new Uint8Array(raw as Buffer));
    if (!m) return;
    if (m.kind === Frame.Update) {
      delivery.push('update');
      Y.applyUpdateV2(doc, m.payload);
      received = true;
    }
    if (m.kind === Frame.Vector && ready?.writable) send(Y.encodeStateAsUpdateV2(doc, m.payload));
    if (m.kind === Frame.Ack) {
      delivery.push('ack:' + m.id);
      acks.add(m.id);
    }
  });
  await new Promise<void>((done, reject) => {
    ws.once('open', done);
    ws.once('error', reject);
  });
  ws.send(frame(Frame.Vector, Y.encodeStateVector(doc)));
  await until(() => !!ready && received && (!ready.writable || acks.size > 0));
  if (opt) {
    ws.send(JSON.stringify({ type: 'preview-enable', v: 1, ...(ink ? { ink: true } : {}) }));
    await until(() => messages.some((m) => m.type === 'preview-enabled'));
  }
  return { ws, doc, messages, delivery, acks, send, ready };
}
const pose = (x: number) => ({ id: 'shape', x, y: 2, w: 100, h: 70, rotation: 0 });
const sample = (x: number, gesture = 1, n = 1, phase = 'end') => ({
  type: 'preview',
  v: 1,
  gesture,
  sample: n,
  phase,
  tool: 'translate',
  poses: [pose(x)],
});
async function seed(p: Awaited<ReturnType<typeof connect>>) {
  addObject(p.doc, { ...pose(1), type: 'rectangle' });
  const n = p.send(Y.encodeStateAsUpdateV2(p.doc));
  await until(() => p.acks.has(n));
  await until(() => previewAuthority(client.db()).active);
}

describe('independent temporary and durable delivery', () => {
  it('expires cached preview authority by the timed turn boundary', async () => {
    const id = await board();
    await client
      .db()
      .collection('boards')
      .updateOne({ id }, { $set: { gamePolicy: { phase: 'running', endAt: Date.now() + 1600 } } });
    const started = performance.now();
    const authority = new AuthorityBatcher(client.db(), true);
    const snapshot = await authority.snapshot(id, []);
    expect(snapshot.deadline).toBeLessThan(started + 1600);
    await client
      .db()
      .collection('boards')
      .updateOne({ id }, { $set: { 'gamePolicy.endAt': Date.now() - 5 } });
    const expired = await authority.snapshot(id, []);
    expect(expired.deadline).toBeLessThan(performance.now());
  });
  it('relays new ink before a durable write and stops at a gap or permission change', async () => {
    const id = await board();
    const author = await connect(id, 1, true, true);
    const recipient = await connect(id, 0, true, true);
    const legacy = await connect(id, 2);
    const stroke = crypto.randomUUID();
    const initialAcks = author.acks.size;
    const messages = () => recipient.messages.filter((m) => m.type.startsWith('ink-'));
    function start(gesture: number) {
      author.ws.send(
        JSON.stringify({
          type: 'ink-start',
          v: 1,
          gesture,
          id: stroke,
          points: [20, 40],
          stroke: '#171715',
          strokeWidth: 4,
          opacity: 1,
          brush: 'normal',
        }),
      );
    }
    for (let n = 1; !messages().length && n <= 20; n++) {
      start(n);
      await pause(30);
    }
    const beginning = messages().find((m) => m.type === 'ink-start');
    expect(beginning).toBeDefined();
    const points = (offset: number) =>
      author.ws.send(
        JSON.stringify({
          type: 'ink-points',
          v: 1,
          gesture: beginning.gesture,
          offset,
          points: [24, 50],
          end: false,
        }),
      );
    points(1);
    await until(() => messages().some((m) => m.type === 'ink-points'));
    expect(author.acks.size).toBe(initialAcks);
    expect(recipient.doc.getMap('objects').has(stroke)).toBe(false);
    expect(legacy.messages.some((m) => m.type.startsWith('ink-'))).toBe(false);
    points(3);
    await until(() => messages().some((m) => m.type === 'ink-reset'));
    const before = messages().filter((m) => m.type === 'ink-points').length;
    const unblock = await previewAuthority(client.db()).block();
    try {
      start(100);
      await pause(80);
      expect(messages().some((m) => m.gesture === 100)).toBe(false);
      expect(messages().filter((m) => m.type === 'ink-points')).toHaveLength(before);
    } finally {
      await unblock();
      for (const peer of [author, recipient, legacy]) {
        peer.ws.terminate();
        peer.doc.destroy();
      }
    }
  });
  it('limits motion on CPU pressure and fails closed on stale authority or overload', async () => {
    const db = client.db('preview-limits');
    const access = new AuthorityBatcher(db, true);
    const snapshot = {
      check: () => true,
      deadline: performance.now() + 10000,
      editors: new Map([
        ['a', 'a'],
        ['b', 'b'],
      ]),
      ownerNodeId: 'node',
      ownerEpoch: 1,
    };
    const reads = vi.spyOn(access, 'snapshot').mockResolvedValue(snapshot);
    const relay = new PreviewRelay(db, access, new Registry());
    const doc = new Y.Doc();
    addObject(doc, { ...pose(1), type: 'rectangle' });
    const sent: string[] = [];
    const peer = (id: string) => ({
      ws: {
        readyState: 1,
        bufferedAmount: 0,
        send: (text: string) => sent.push(text),
      } as unknown as WebSocket,
      user: { id, displayName: id, avatarColor: '#fff' },
      presence: { clientId: id },
      writable: true,
    });
    const a = peer('a'),
      b = peer('b');
    const room = {
      doc,
      peers: new Set([a, b]),
      reconciling: false,
      owner: { nodeId: 'node', epoch: 1, endpoint: '', deadline: snapshot.deadline },
    };
    const publish = (n: number, phase: string) =>
      relay.handle('board', room, a, JSON.stringify(sample(n, 1, n, phase)), false);
    try {
      await relay.start('node');
      for (const p of room.peers) {
        relay.caughtUp(p);
        relay.handle('board', room, p, JSON.stringify({ type: 'preview-enable', v: 1 }), false);
      }
      await pause(10);
      sent.length = 0;
      const initialReads = reads.mock.calls.length;
      relay.pressure('limited');
      publish(1, 'start');
      publish(2, 'move');
      publish(3, 'end');
      snapshot.deadline = 0;
      publish(4, 'end');
      expect(sent.map((text) => JSON.parse(text).sample)).toEqual([1, 3]);
      expect(reads).toHaveBeenCalledTimes(initialReads);
      relay.pressure('paused');
      expect(JSON.parse(sent.at(-1)!)).toMatchObject({ type: 'preview-reset' });
      sent.length = 0;
      publish(5, 'end');
      expect(sent).toHaveLength(0);

      let restoreAuthority!: () => void;
      reads.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            restoreAuthority = () => resolve({ ...snapshot, deadline: performance.now() + 10000 });
          }),
      );
      relay.pressure('normal');
      for (const p of room.peers)
        relay.handle(
          'board',
          room,
          p,
          JSON.stringify({ type: 'preview-enable', v: 1, ink: true }),
          false,
        );
      for (const gesture of [2, 3])
        relay.handle('board', room, a, JSON.stringify(sample(gesture, gesture)), false);
      const finals = () => sent.map((text) => JSON.parse(text)).filter((m) => m.type === 'preview');
      expect(finals()).toHaveLength(0);
      restoreAuthority();
      await until(() => finals().length === 2);
      expect(finals().map((m) => m.gesture)).toEqual([2, 3]);
    } finally {
      await relay.close('node');
      doc.destroy();
      reads.mockRestore();
    }
  });
  it('rechecks membership and session revocation on both sides of a durable write', async () => {
    const db = client.db('compact-checks');
    const access = new AuthorityBatcher(db, true);
    const user = { id: 'a', displayName: 'A', avatarColor: '#fff', sessionId: 'fam' };
    const check = async () => (await access.read('board', [user]))(user);
    await db.collection('boards').insertOne({
      id: 'board',
      ownerNodeId: 'test-owner',
      ownerEpoch: 1,
      editorLeases: [
        { userId: user.id, clientId: 'client', expiresAt: new Date(Date.now() + 60000) },
      ],
    });
    await db.collection('memberships').insertOne({ boardId: 'board', userId: 'a', role: 'editor' });
    const sessions = db.collection('refresh_families');
    await sessions.insertOne({
      family: 'fam',
      revoked: false,
      expiresAt: new Date(Date.now() + 60000),
    });
    expect(await check()).toBe(true);
    const [writer, preview] = await Promise.all([
      access.read('board', [user]),
      access.snapshot('board', [user]),
    ]);
    expect(writer(user)).toBe(true);
    expect(preview.check(user)).toBe(true);
    expect(preview.ownerNodeId).toBe('test-owner');
    expect(preview.editors.get('client')).toBe(user.id);
    expect(preview.deadline).toBeGreaterThan(performance.now());
    await db
      .collection('memberships')
      .updateOne({ boardId: 'board' }, { $set: { role: 'viewer' } });
    expect(await check()).toBe(false);
    await sessions.updateOne({ family: 'fam' }, { $set: { revoked: true } });
    await expect(check()).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    await sessions.updateOne(
      { family: 'fam' },
      { $set: { revoked: false, expiresAt: new Date(0) } },
    );
    await expect(check()).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    await db.collection('boards').deleteOne({ id: 'board' });
    await expect(check()).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  });
  it('draws authorized geometry before its durable ACK and settles only after committed bytes', async () => {
    const id = await board(),
      a = await connect(id),
      b = await connect(id, 1);
    await seed(a);
    await until(() => b.doc.getMap('objects').has('shape'));
    a.ws.send(JSON.stringify(sample(90, 1, 1, 'start')));
    try {
      await until(() => b.messages.some((m) => m.type === 'preview'));
    } catch (error) {
      const r = await request(server.http)
        .get('/metrics')
        .set('Authorization', 'Bearer isolated-preview-metrics');
      console.log(
        r.text
          .split('\n')
          .filter(
            (l) => l.startsWith('syncteam_preview') || l.startsWith('syncteam_application_cpu'),
          ),
      );
      throw error;
    }
    expect((b.doc.getMap('objects').get('shape') as Y.Map<any>).get('x')).toBe(1);
    a.ws.send(JSON.stringify(sample(90, 1, 2, 'end')));
    await until(() => b.messages.some((m) => m.type === 'preview' && m.phase === 'end'));
    let update!: Uint8Array;
    a.doc.once('updateV2', (u: Uint8Array) => (update = u));
    patchObject(a.doc, 'shape', { x: 90 });
    a.delivery.length = b.delivery.length = 0;
    const n = a.send(update, { gesture: 1, sample: 2 });
    expect(a.acks.has(n)).toBe(false);
    await until(() => a.acks.has(n) && b.messages.some((m) => m.type === 'settled'));
    expect(a.delivery).toEqual(['update', 'settled', 'ack:' + n]);
    expect(b.delivery).toEqual(['update', 'settled']);
    expect((b.doc.getMap('objects').get('shape') as Y.Map<any>).get('x')).toBe(90);
    expect(b.messages.find((m) => m.type === 'settled').coverage).toContainEqual({
      source: a.ready.clientId,
      generation: previewAuthority(client.db()).generation,
      gesture: 1,
      sample: 2,
    });
  });
  it('rejects viewers, replayed samples, unknown shapes and unknown fields without rejecting a valid edit', async () => {
    const id = await board(),
      a = await connect(id),
      b = await connect(id, 1),
      v = await connect(id, 2);
    await seed(a);
    v.ws.send(JSON.stringify(sample(700)));
    a.ws.send(JSON.stringify({ ...sample(20), credential: 'never-relay' }));
    a.ws.send(JSON.stringify({ ...sample(20), poses: [{ ...pose(20), id: 'missing' }] }));
    await pause(80);
    expect(b.messages.filter((m) => m.type === 'preview')).toHaveLength(0);
    a.ws.send(JSON.stringify(sample(25, 2)));
    await until(() => b.messages.some((m) => m.type === 'preview'));
    const count = b.messages.filter((m) => m.type === 'preview').length;
    a.ws.send(JSON.stringify(sample(99, 2)));
    await pause(80);
    expect(b.messages.filter((m) => m.type === 'preview')).toHaveLength(count);
    const n = a.send(Y.encodeStateAsUpdateV2(a.doc));
    await until(() => a.acks.has(n));
    expect(a.ws.readyState).toBe(WebSocket.OPEN);
  });
  it('keeps mixed-version recipients on durable delivery and clears temporary graphics on disconnect', async () => {
    const id = await board(),
      a = await connect(id),
      b = await connect(id, 1),
      legacy = await connect(id, 2, false);
    await seed(a);
    a.ws.send(JSON.stringify(sample(45)));
    await until(() => b.messages.some((m) => m.type === 'preview'));
    expect(legacy.messages.some((m) => m.type === 'preview')).toBe(false);
    a.ws.close();
    await until(() => b.messages.some((m) => m.type === 'preview-reset'));
    expect(legacy.messages.some((m) => m.type === 'preview-reset')).toBe(false);
  });
  it('freezes and purges previews before an authorized role change completes', async () => {
    const id = await board(),
      a = await connect(id),
      b = await connect(id, 1);
    await seed(a);
    a.ws.send(JSON.stringify(sample(45)));
    await until(() => b.messages.some((m) => m.type === 'preview'));
    await request(app)
      .patch(`/api/v1/boards/${id}/members/${users[0].id}`)
      .set('Authorization', 'Bearer ' + users[0].token)
      .send({ role: 'viewer' })
      .expect(400);
    // Real change targets the other editor; it may still receive as a viewer but cannot send.
    await request(app)
      .patch(`/api/v1/boards/${id}/members/${users[1].id}`)
      .set('Authorization', 'Bearer ' + users[0].token)
      .send({ role: 'viewer' })
      .expect(200);
    await until(() => b.messages.some((m) => m.type === 'preview-reset'));
    const count = a.messages.filter((m) => m.type === 'preview').length;
    b.ws.send(JSON.stringify(sample(123)));
    await pause(100);
    expect(a.messages.filter((m) => m.type === 'preview')).toHaveLength(count);
  });
  it('keeps gesture cancellation inside its own board', async () => {
    const id = await board(),
      otherId = await board();
    const a = await connect(id),
      b = await connect(id, 1),
      other = await connect(otherId);
    await seed(a);
    a.ws.send(JSON.stringify(sample(45)));
    await until(() => b.messages.some((m) => m.type === 'preview'));
    const unrelated = other.messages.filter((m) => m.type === 'preview-reset').length;
    a.ws.send(JSON.stringify({ type: 'preview-cancel', v: 1, gesture: 1 }));
    await until(() => b.messages.some((m) => m.type === 'preview-reset'));
    await pause(50);
    expect(other.messages.filter((m) => m.type === 'preview-reset')).toHaveLength(unrelated);
  });
  it('drains a different serving generation before another process can mutate permissions', async () => {
    const control = new PreviewAuthority(client.db('preview-generation-isolation')),
      other = new PreviewAuthority(client.db('preview-generation-isolation'));
    await control.start('old-process');
    expect(control.active).toBe(true);
    await other.start('new-process');
    expect(other.active).toBe(false);
    const release = await other.block();
    expect(control.active).toBe(false);
    expect(other.active).toBe(false);
    await release();
    await control.close('old-process');
    await other.close('new-process');
  });
  it('ignores coverage arriving after binary ingress without losing the durable edit', async () => {
    const id = await board(),
      a = await connect(id),
      b = await connect(id, 1);
    await seed(a);
    a.ws.send(JSON.stringify(sample(90)));
    await until(() => b.messages.some((m) => m.type === 'preview'));
    let update!: Uint8Array;
    a.doc.once('updateV2', (u: Uint8Array) => (update = u));
    patchObject(a.doc, 'shape', { x: 90 });
    const n = a.send(update);
    a.ws.send(
      JSON.stringify({ type: 'covers', v: 1, messageId: n, coverage: { gesture: 1, sample: 1 } }),
    );
    await until(() => a.acks.has(n));
    expect(b.messages.some((m) => m.type === 'settled')).toBe(false);
    expect((b.doc.getMap('objects').get('shape') as Y.Map<any>).get('x')).toBe(90);
  });
  it('does not relay a cancelled gesture after a delayed permission-index refill', async () => {
    const id = await board(),
      a = await connect(id),
      b = await connect(id, 1);
    await seed(a);
    await request(app)
      .patch(`/api/v1/boards/${id}`)
      .set('Authorization', 'Bearer ' + users[0].token)
      .send({ title: 'Refill after mutation' })
      .expect(200);
    await until(() => previewAuthority(client.db()).active);
    a.ws.send(JSON.stringify(sample(60)));
    a.ws.send(JSON.stringify({ type: 'preview-cancel', v: 1, gesture: 1 }));
    await pause(100);
    expect(b.messages.some((m) => m.type === 'preview' && m.gesture === 1)).toBe(false);
  });
  it('bounds abandoned mutation barriers and keeps previews fail-closed', async () => {
    const db = client.db('preview-barrier-bounds'),
      control = new PreviewAuthority(db);
    await db.collection('preview_authority').insertOne({
      _id: 'serving' as any,
      blocks: Array.from({ length: 128 }, (_, i) => String(i)),
      epoch: 0,
      until: new Date(0),
    });
    const release = await control.block();
    await release();
    const state = await db.collection('preview_authority').findOne({ _id: 'serving' as any });
    expect(state?.blocks).toHaveLength(128);
    expect(state?.disabled).toBe(true);
    expect(control.active).toBe(false);
  });
  it('purges cached recipient permissions before logout and still serves the authorized viewer', async () => {
    const id = await board(),
      a = await connect(id),
      b = await connect(id, 1),
      v = await connect(id, 2);
    await seed(a);
    a.ws.send(JSON.stringify(sample(40)));
    await until(() => b.messages.some((m) => m.type === 'preview'));
    await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', origin)
      .set('Cookie', users[1].cookie)
      .expect(204);
    await until(() => previewAuthority(client.db()).active);
    const before = b.messages.filter((m) => m.type === 'preview').length;
    a.ws.send(JSON.stringify(sample(80, 2)));
    await until(() => v.messages.some((m) => m.type === 'preview' && m.gesture === 2));
    expect(b.messages.filter((m) => m.type === 'preview')).toHaveLength(before);
  });
});

describe('bounded protocol and reconciliation', () => {
  it('interpolates the shortest rotation arc, preserves exact endpoints, and never extrapolates', () => {
    const a = { ...pose(10), rotation: 350 },
      b = { ...pose(30), rotation: 10 };
    expect(blendPreviewPose(a, b, 0.5)).toMatchObject({ x: 20, rotation: 360 });
    expect(blendPreviewPose(a, b, 1)).toEqual(b);
    expect(blendPreviewPose(a, b, -1)).toEqual(a);
    expect(blendPreviewPose(a, b, 2)).toEqual(b);
  });
  it('validates finite bounded absolute poses and forbids arbitrary payloads', () => {
    expect(previewSampleSchema.safeParse(sample(5)).success).toBe(true);
    for (const invalid of [
      { ...sample(5), boardId: 'spoof' },
      { ...sample(5), poses: [{ ...pose(NaN) }] },
      { ...sample(5), poses: [pose(1), pose(2)] },
      { ...sample(5), sample: 0 },
    ])
      expect(previewSampleSchema.safeParse(invalid).success).toBe(false);
    expect(
      remotePreviewSchema.safeParse({ ...sample(5), source: 'peer', epoch: 1, generation: 1 })
        .success,
    ).toBe(true);
  });
  it('keeps a newer pose over an older settlement, rejects replay, and never mutates Yjs', () => {
    const doc = new Y.Doc();
    addObject(doc, { ...pose(1), type: 'rectangle' });
    const before = Y.encodeStateAsUpdateV2(doc),
      channel = new PreviewChannel(
        doc,
        () => true,
        () => true,
      );
    channel.receive({ ...sample(12, 1, 12), source: 'other', epoch: 1, generation: 1 });
    channel.receive({
      type: 'settled',
      v: 1,
      coverage: [{ source: 'other', gesture: 1, sample: 8 }],
    });
    expect(channel.remote.get('other')?.sample).toBe(12);
    channel.receive({
      type: 'settled',
      v: 1,
      coverage: [{ source: 'other', gesture: 1, sample: 12 }],
    });
    expect(channel.remote.size).toBe(0);
    channel.receive({ ...sample(8, 1, 8), source: 'other', epoch: 1, generation: 1 });
    expect(channel.remote.size).toBe(0);
    expect(Y.encodeStateAsUpdateV2(doc)).toEqual(before);
    channel.receive({ ...sample(20, 2), source: 'other', epoch: 9, generation: 9 });
    channel.reset();
    channel.receive({ ...sample(25, 1), source: 'new-connection', epoch: 1, generation: 1 });
    expect(channel.remote.get('new-connection')?.poses[0].x).toBe(25);
    channel.receive({ ...sample(25, 1, 2), source: 'new-connection', epoch: 1, generation: 1 });
    patchObject(doc, 'shape', { x: 25 });
    const committed = Y.encodeStateAsUpdateV2(doc);
    channel.receive({
      type: 'settled',
      v: 1,
      coverage: [{ source: 'new-connection', gesture: 1, sample: 1, generation: 1 }],
    });
    expect(channel.remote.size).toBe(0);
    channel.receive({ ...sample(25, 1, 2), source: 'new-connection', epoch: 1, generation: 1 });
    expect(channel.remote.size).toBe(0);
    expect(Y.encodeStateAsUpdateV2(doc)).toEqual(committed);
    // Oversized/disabled outbound previews still protect local manipulation
    // from another editor's temporary drawing.
    const local = Array.from({ length: 17 }, (_, i) => ({ ...pose(i), id: 'local-' + i }));
    channel.publish(local);
    expect(channel.localIds.size).toBe(17);
    channel.publish(local, true);
    expect(channel.localIds.size).toBe(0);
    channel.destroy();
    doc.destroy();
  });
  it.each([false, true])(
    'sends one final pose for a short gesture and binds a racing flush (ink enabled: %s)',
    async (ink) => {
      const doc = new Y.Doc();
      addObject(doc, { ...pose(1), type: 'rectangle' });
      const messages: ReturnType<typeof JSON.parse>[] = [];
      const channel = new PreviewChannel(
        doc,
        (text) => {
          messages.push(JSON.parse(text));
          return true;
        },
        () => true,
      );
      try {
        channel.ready(true, ink);
        channel.caughtUp();
        channel.receive({ type: 'preview-enabled', v: 1 });
        channel.begin('translate');
        channel.publish([pose(0)]);
        channel.publish([pose(1)], true);
        channel.bind(10);
        expect(messages.slice(1)).toMatchObject([
          { type: 'preview', phase: 'end', sample: 1, poses: [pose(1)] },
          { type: 'covers', messageId: 10, coverage: { gesture: 1, sample: 1 } },
        ]);
        channel.begin('translate');
        channel.publish([pose(1)]);
        channel.bind(11);
        expect(messages.slice(-2)).toMatchObject([
          { type: 'preview', phase: 'start', gesture: 2 },
          { type: 'covers', messageId: 11, coverage: { gesture: 2, sample: 1 } },
        ]);
        channel.publish([pose(1)], true);
        expect(messages.at(-1)).toMatchObject(ink ? { phase: 'end' } : { type: 'covers' });
        channel.begin('translate');
        channel.publish([pose(2)]);
        channel.cancel();
        await pause(35);
        expect(messages.filter((m) => m.type === 'preview')).toHaveLength(ink ? 3 : 2);
        channel.begin('translate');
        channel.publish([pose(3)]);
        await until(() => messages.at(-1)?.gesture === 4);
        expect(messages.at(-1)).toMatchObject({ phase: 'start', poses: [pose(3)] });
        channel.publish([pose(4)], true);
        expect(messages.at(-1)).toMatchObject({ phase: 'end', poses: [pose(4)] });
      } finally {
        channel.destroy();
        doc.destroy();
      }
    },
  );
  it('paints consecutive completed gestures separately and drops queued poses on revocation', () => {
    const doc = new Y.Doc();
    const channel = new PreviewChannel(
      doc,
      () => true,
      () => true,
    );
    try {
      channel.ready(true, true);
      channel.caughtUp();
      channel.receive({ type: 'preview-enabled', v: 1 });
      const sender = { source: 'other', epoch: 1, generation: 1 };
      channel.receive({ ...sample(10, 1), ...sender });
      channel.receive({ ...sample(20, 2), ...sender });
      channel.receive({
        type: 'settled',
        v: 1,
        coverage: [{ ...sender, gesture: 2, sample: 1 }],
      });
      expect(channel.paintPoses().get('other')?.poses[0].x).toBe(10);
      expect(channel.paintPoses().get('other')?.poses[0].x).toBe(20);
      expect(channel.paintPoses().has('other')).toBe(false);
      channel.receive({ ...sample(30, 3), ...sender });
      channel.receive({ type: 'preview-reset', v: 1, source: sender.source });
      expect(channel.paintPoses().size).toBe(0);
    } finally {
      channel.destroy();
      doc.destroy();
    }
  });
  it('shares saves only during overlapping activity and never extends the first deadline', () => {
    const poses = new PoseBatch();
    for (const t of [0, 100, 200, 300]) poses.observe('a', t);
    expect(poses.collect(300, 300)).toBeUndefined();
    poses.observe('b', 400);
    expect(poses.collect(400, 400)).toBe(225);
    expect(poses.collect(400, 630)).toBe(0);
    expect(poses.full(2)).toBe(true);
    poses.observe('c', 500);
    const wait = 225;
    expect(poses.collect(500, 500)).toBe(wait);
    expect(poses.full(2)).toBe(false);
    expect(poses.full(3)).toBe(true);
    expect(poses.collect(500, 550)).toBe(wait - 50);
    expect(poses.collect(500, 500 + wait)).toBe(0);
    poses.observe('a', 800);
    expect(poses.collect(800, 800)).toBe(225);
    expect(poses.full(2)).toBe(true);
    poses.observe('b', 2000);
    expect(poses.collect(2000, 2000)).toBeUndefined();
  });
  it('only extends collection when all three writers recur and recent saves fit', () => {
    const poses = new PoseBatch();
    for (let i = 0; i < 6; i++) poses.committed(30);
    for (let i = 0; i < 5; i++) poses.observe(String(i % 3), i * 166);
    expect(poses.collect(664, 664, true)).toBe(225);
    poses.observe('2', 830);
    expect(poses.collect(830, 830)).toBe(225);
    expect(poses.collect(830, 830, true)).toBe(365);
    expect(poses.collect(830, 930, true)).toBe(265);
    expect(poses.full(2)).toBe(false);
    expect(poses.full(3)).toBe(true);
    poses.committed(100);
    expect(poses.collect(830, 830, true)).toBe(225);
    expect(poses.full(2)).toBe(true);
    for (let i = 0; i < 6; i++) poses.committed(20);
    expect(poses.collect(830, 830, true)).toBe(365);
    poses.observe('2', 950);
    expect(poses.collect(950, 950, true)).toBe(225);
  });
  it('uses bounded latency windows, preserves first-message deadlines and backs off under sustained pressure', () => {
    const c = new BatchController(true, 250, 5, true);
    expect(c.deadline(100, 101)).toBe(4);
    expect(c.deadline(100, 101, { continuous: true, ending: false, messages: 1 })).toBe(15);
    expect(c.deadline(100, 101, { continuous: false, ending: true, messages: 1 })).toBe(0);
    for (let i = 0; i < 3; i++)
      c.sample({ cpuCores: 0.1, databaseUnitsPerSecond: 10, eventLoopLagMs: 0, oldestQueueMs: 0 });
    expect(c.windowMs).toBe(50);
    expect(c.deadline(100, 200)).toBe(0);
  });
});
