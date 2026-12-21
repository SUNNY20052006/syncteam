import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import request from 'supertest';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { resolve } from 'node:path';
import { mkdtemp, readFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { createApp } from '../apps/api/src/app';
import { createSyncServer } from '../apps/sync/src/server';
import { ensureIndexes, hash, presenceCollection, presenceTotals } from '@syncteam/server';
import {
  addObject,
  deleteObjects,
  frame,
  frames,
  Frame,
  FrameAssembler,
  readObjects,
  restoreCanvasObjects,
  objectsMap,
  LOCAL_ORIGIN,
  REMOTE_ORIGIN,
  BOARD_CARD_COLORS,
} from '@syncteam/shared';
import { loadDocument, snapshotDocument } from '../apps/sync/src/persistence';
const origin = 'http://localhost:5173';
const adminSetup = randomBytes(32).toString('base64url');
const adminPassword = 'local integration admin passphrase';
const adminPath = '/api/v1/admin';
let mongo: MongoMemoryReplSet,
  client: MongoClient,
  app: ReturnType<typeof createApp>,
  sync: Awaited<ReturnType<typeof createSyncServer>>,
  port: number;
const sockets: WebSocket[] = [];
beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.REQUIRE_EMAIL_VERIFICATION = '0';
  process.env.AUTH_RATE_LIMIT = '500';
  process.env.JWT_SECRET = 'integration-test-secret-with-at-least-32-characters';
  process.env.WEB_ORIGIN = origin;
  process.env.ADMIN_SETUP_HASH = hash(adminSetup);
  process.env.CANVAS_ASSET_DIR = await mkdtemp(resolve('.tmp/canvas-assets-test-'));
  delete process.env.REDIS_URL;
  delete process.env.SMTP_URL;
  delete process.env.INVITE_FROM;
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1, dbName: 'syncteam-test' },
  });
  client = new MongoClient(mongo.getUri());
  await client.connect();
  await ensureIndexes(client.db());
  app = createApp(client.db());
  sync = await createSyncServer(client.db());
  await new Promise<void>((r) => sync.http.listen(0, '127.0.0.1', r));
  port = (sync.http.address() as { port: number }).port;
});
afterAll(async () => {
  for (const ws of sockets) ws.terminate();
  await sync?.close();
  await client?.close();
  await mongo?.stop();
});
async function register(n: string, api = app) {
  const res = await request(api)
    .post('/api/v1/auth/register')
    .send({ email: `${n}@example.com`, password: 'a good long password', displayName: n });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken,
    id: res.body.user.id,
    cookie: res.headers['set-cookie'][0] as string,
  };
}
async function board(token: string, api = app) {
  const res = await request(api)
    .post('/api/v1/boards')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Integration board' });
  expect(res.status).toBe(201);
  return res.body.board.id as string;
}
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

it('exposes health and account capabilities while keeping user details behind a session', async () => {
  const health = await request(app).get('/healthz').expect(200);
  expect(health.body).toEqual({ status: 'ok', service: 'api' });
  expect(health.headers['cache-control']).toBe('no-store');
  await request(app).get('/readyz').expect(200, { status: 'ready' });
  const schema = await request(app).get('/api/v1/openapi.json').expect(200);
  expect(schema.body.openapi).toMatch(/^3\./);
  expect(schema.body.paths).toHaveProperty('/auth/register');
  const capabilities = await request(app).get('/api/v1/auth/providers').expect(200);
  expect(capabilities.body).toEqual({
    providers: expect.any(Array),
    emailDelivery: false,
    verificationRequired: false,
  });
  expect(
    capabilities.body.providers.every((name: string) => ['google', 'github'].includes(name)),
  ).toBe(true);
  await request(app).get('/api/v1/auth/me').expect(401);
  const user = await register('account-details');
  const identity = await request(app).get('/api/v1/auth/me').set(auth(user.token)).expect(200);
  expect(identity.body.user.id).toBe(user.id);
  expect(identity.body.user).not.toHaveProperty('passwordHash');
  expect(identity.body.user).not.toHaveProperty('refreshToken');
});

it('lists shared workspace membership accurately without exposing private workspaces or granting ownership', async () => {
  const owner = await register('workspace-roles-owner');
  const editor = await register('workspace-roles-editor');
  const viewer = await register('workspace-roles-viewer');
  const outsider = await register('workspace-roles-outsider');
  const shared = await request(app)
    .post('/api/v1/workspaces')
    .set(auth(owner.token))
    .send({ name: 'Shared planning' })
    .expect(201);
  await request(app)
    .post('/api/v1/workspaces')
    .set(auth(owner.token))
    .send({ name: 'Private planning' })
    .expect(201);
  const foreign = await request(app)
    .post('/api/v1/workspaces')
    .set(auth(outsider.token))
    .send({ name: 'Someone else’s workspace' })
    .expect(201);
  const id = await board(owner.token);
  const url = `/api/v1/boards/${id}`;
  await request(app)
    .patch(url)
    .set(auth(owner.token))
    .send({ workspaceId: shared.body.workspace.id })
    .expect(200);
  for (const role of ['editor', 'viewer'])
    await request(app)
      .post(`${url}/members`)
      .set(auth(owner.token))
      .send({ email: `workspace-roles-${role}@example.com`, role })
      .expect(201);
  const members = await request(app).get(`${url}/members`).set(auth(viewer.token)).expect(200);
  expect(
    Object.fromEntries(
      members.body.members.map((member: { id: string; role: string }) => [member.id, member.role]),
    ),
  ).toEqual({
    [owner.id]: 'owner',
    [editor.id]: 'editor',
    [viewer.id]: 'viewer',
  });
  for (const member of members.body.members)
    expect(Object.keys(member).sort()).toEqual([
      'avatarColor',
      'displayName',
      'email',
      'id',
      'role',
    ]);
  for (const token of [editor.token, viewer.token]) {
    const workspaces = await request(app).get('/api/v1/workspaces').set(auth(token)).expect(200);
    expect(workspaces.body.workspaces).toEqual([shared.body.workspace]);
  }
  const owned = await request(app).get('/api/v1/workspaces').set(auth(owner.token)).expect(200);
  expect(owned.body.workspaces.map((workspace: { name: string }) => workspace.name)).toEqual([
    'Private planning',
    'Shared planning',
  ]);
  await request(app).get(`${url}/members`).set(auth(outsider.token)).expect(403);
  await request(app)
    .post(`${url}/members`)
    .set(auth(viewer.token))
    .send({ email: 'workspace-roles-outsider@example.com', role: 'editor' })
    .expect(403);
  await request(app)
    .patch(url)
    .set(auth(owner.token))
    .send({ workspaceId: foreign.body.workspace.id })
    .expect(403);
  await request(app).delete(`${url}/members/${editor.id}`).set(auth(owner.token)).expect(204);
  await request(app).get(`${url}/members`).set(auth(editor.token)).expect(403);
  const removed = await request(app).get('/api/v1/workspaces').set(auth(editor.token)).expect(200);
  expect(removed.body.workspaces).toEqual([]);
});

it('assigns durable card colors and validates the full palette without requiring a legacy-board migration', async () => {
  const owner = await register('card-colors-owner');
  expect(new Set(BOARD_CARD_COLORS).size).toBeGreaterThanOrEqual(10);
  const created = await request(app)
    .post('/api/v1/boards')
    .set(auth(owner.token))
    .send({ title: 'Colored preview' })
    .expect(201);
  const { id, cardColor } = created.body.board;
  expect(BOARD_CARD_COLORS).toContain(cardColor);
  const url = `/api/v1/boards/${id}`;
  const read = await request(app).get(url).set(auth(owner.token)).expect(200);
  expect(read.body.board.cardColor).toBe(cardColor);
  const list = await request(app).get('/api/v1/boards').set(auth(owner.token)).expect(200);
  expect(list.body.boards.find((b: { id: string }) => b.id === id).cardColor).toBe(cardColor);
  for (const color of BOARD_CARD_COLORS)
    await request(app).patch(url).set(auth(owner.token)).send({ cardColor: color }).expect(200);
  await request(app).patch(url).set(auth(owner.token)).send({ cardColor: '#000000' }).expect(400);
  const outsider = await register('card-colors-outsider');
  await request(app)
    .patch(url)
    .set(auth(outsider.token))
    .send({ cardColor: BOARD_CARD_COLORS[0] })
    .expect(403);
  await client
    .db()
    .collection('boards')
    .updateOne({ id }, { $unset: { cardColor: '' } });
  const legacy = await request(app).get(url).set(auth(owner.token)).expect(200);
  expect(legacy.body.board).not.toHaveProperty('cardColor');
});

it('authorizes checkpoint previews and restores exact object order with local undo', async () => {
  const owner = await register('version-owner');
  const outsider = await register('version-outsider');
  const boardId = await board(owner.token);
  const doc = new Y.Doc();
  addObject(doc, {
    id: 'a',
    type: 'rectangle',
    x: 10,
    y: 20,
    text: 'Version one',
    groupId: 'original',
  });
  addObject(doc, { id: 'b', type: 'ellipse', x: 70, y: 60, text: 'Second', groupId: 'original' });
  const initial = readObjects(doc);
  try {
    await snapshotDocument(client.db(), boardId, doc);
    const versionsUrl = `/api/v1/boards/${boardId}/versions`;
    const list = await request(app).get(versionsUrl).set(auth(owner.token)).expect(200);
    expect(list.body.versions).toHaveLength(1);
    expect(list.body.versions[0]).not.toHaveProperty('state');
    const preview = `${versionsUrl}/${list.body.versions[0]._id}`;
    await request(app).get(preview).set(auth(outsider.token)).expect(403);
    const result = await request(app).get(preview).set(auth(owner.token)).expect(200);
    expect(result.body.objects).toEqual(initial);

    addObject(doc, {
      id: 'a',
      type: 'rectangle',
      x: 100,
      y: 210,
      text: 'Changed',
      textColor: '#123456',
    });
    addObject(doc, { id: 'c', type: 'sticky', x: 150, y: 150 });
    const current = readObjects(doc);
    const undo = new Y.UndoManager([objectsMap(doc), doc.getArray('order')], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });
    restoreCanvasObjects(doc, result.body.objects);
    expect(readObjects(doc)).toEqual(initial);
    undo.undo();
    expect(readObjects(doc)).toEqual(current);
    undo.destroy();
  } finally {
    doc.destroy();
  }
});

describe('private administration', () => {
  it('binds the owner and each delegate to one approved browser and consumes each code once', async () => {
    const owner = request.agent(app),
      outsider = request.agent(app),
      delegate = request.agent(app);
    const post = (agent: typeof owner, path: string, body: object = {}) =>
      agent.post(`${adminPath}${path}`).set('Origin', origin).send(body);
    const setup = { code: adminSetup, password: adminPassword };
    const login = { login: 'owner', password: adminPassword };
    const overview = `${adminPath}/overview`;
    await outsider.get(overview).expect(401);
    await outsider.post(`${adminPath}/device`).expect(403);
    await post(outsider, '/setup', setup).expect(400);
    await post(owner, '/device').expect(204);
    await post(owner, '/setup', { ...setup, code: randomBytes(32).toString('base64url') }).expect(
      403,
    );
    const enrolled = await post(owner, '/setup', setup).expect(201);
    expect(enrolled.body.account).toEqual({ login: 'owner', role: 'owner' });
    const cookies = enrolled.headers['set-cookie'] as unknown as string[];
    expect(cookies).toHaveLength(2);
    expect(cookies.every((c) => /HttpOnly; SameSite=Strict/.test(c))).toBe(true);
    await owner.get(overview).expect('Cache-Control', 'no-store').expect(200);
    await request(app).get(overview).set('Cookie', cookies[1].split(';')[0]).expect(401);
    const regular = await register('ordinary-admin-test');
    await request(app).get(overview).set(auth(regular.token)).expect(401);
    await post(outsider, '/device').expect(204);
    await post(outsider, '/login', login).expect(401);
    await post(outsider, '/setup', setup).expect(409);
    await post(outsider, '/invitations', { email: 'not-invited@example.com' }).expect(401);
    await post(owner, '/logout').expect(204);
    await owner.get(overview).expect(401);
    await post(owner, '/login', { ...login, password: 'different invalid password' }).expect(401);
    await post(owner, '/login', login).expect(200);

    const email = 'admin-delegate@example.com';
    const invite = await post(owner, '/invitations', { email }).expect(201);
    expect(invite.body.emailDelivery).toBe('not-configured');
    const code = new URL(invite.body.url).hash.slice(1);
    await post(delegate, '/device').expect(204);
    await post(delegate, '/accept', { ...setup, code, email: 'wrong@example.com' }).expect(403);
    const account = await post(delegate, '/accept', { ...setup, code, email }).expect(201);
    expect(account.body.account).toEqual({ login: email, role: 'delegate' });
    await delegate.get(overview).expect(200);
    await post(delegate, '/invitations', { email: 'delegate-tries@example.com' }).expect(403);
    await post(outsider, '/accept', { ...setup, code, email }).expect(403);
    await post(outsider, '/login', { login: email, password: adminPassword }).expect(401);
    await post(owner, '/invitations', { email }).expect(409);
  });

  it('deduplicates users across tabs and boards and ignores expired leases', async () => {
    const db = client.db('syncteam-presence-totals-test');
    const live = new Date(Date.now() + 60_000);
    await presenceCollection(db).insertMany([
      { _id: 'web:one', userId: 'one', expiresAt: live },
      { _id: 'web:four', userId: 'four', expiresAt: live },
      { _id: 'canvas:a', userId: 'one', boardId: 'shared', expiresAt: live },
      { _id: 'canvas:b', userId: 'one', boardId: 'shared', expiresAt: live },
      { _id: 'canvas:c', userId: 'two', boardId: 'shared', expiresAt: live },
      { _id: 'canvas:d', userId: 'two', boardId: 'other', expiresAt: live },
      { _id: 'canvas:e', userId: 'three', boardId: 'other', expiresAt: live },
      { _id: 'canvas:f', userId: 'five', boardId: 'solo', expiresAt: live },
      { _id: 'canvas:g', userId: 'expired', boardId: 'solo', expiresAt: new Date(0) },
    ]);
    expect(await presenceTotals(db)).toEqual({ online: 5, onCanvas: 4, together: 3 });
  });
});

describe('P0 invitation email and role changes', () => {
  it('sends mail via SMTP and retains an in-app invitation on recipient rejection', async () => {
    const accepted: string[] = [];
    const smtp = createServer((socket) => {
      socket.setEncoding('utf8');
      socket.write('220 local.sync ESMTP\r\n');
      let pending = '',
        data = false,
        body = '';
      socket.on('data', (chunk: string) => {
        pending += chunk;
        while (pending.includes('\r\n')) {
          const index = pending.indexOf('\r\n'),
            line = pending.slice(0, index);
          pending = pending.slice(index + 2);
          if (data) {
            if (line === '.') {
              accepted.push(body);
              body = '';
              data = false;
              socket.write('250 message queued\r\n');
            } else body += line + '\n';
          } else if (/^EHLO|^HELO/.test(line)) socket.write('250 local.sync\r\n');
          else if (/^RCPT TO:.*reject/.test(line)) socket.write('550 rejected test recipient\r\n');
          else if (line === 'DATA') {
            data = true;
            socket.write('354 send data\r\n');
          } else if (line === 'QUIT') socket.end('221 goodbye\r\n');
          else socket.write('250 OK\r\n');
        }
      });
    });
    await new Promise<void>((done) => smtp.listen(0, '127.0.0.1', done));
    const smtpPort = (smtp.address() as { port: number }).port;
    const previous = { smtp: process.env.SMTP_URL, from: process.env.INVITE_FROM };
    process.env.SMTP_URL = `smtp://127.0.0.1:${smtpPort}`;
    process.env.INVITE_FROM = 'invitations@example.com';
    const mailApp = createApp(client.db());
    const adminMailApp = createApp(client.db('syncteam-admin-smtp-test'));
    if (previous.smtp === undefined) delete process.env.SMTP_URL;
    else process.env.SMTP_URL = previous.smtp;
    if (previous.from === undefined) delete process.env.INVITE_FROM;
    else process.env.INVITE_FROM = previous.from;
    try {
      const sender = await register('smtp-sender'),
        id = await board(sender.token);
      const send = (email: string) =>
        request(mailApp)
          .post(`/api/v1/boards/${id}/invitations`)
          .set(auth(sender.token))
          .send({ email, role: 'editor' });
      const sent = await send('smtp-recipient@example.com');
      expect(sent.status).toBe(201);
      expect(sent.body.emailDelivery).toBe('sent');
      expect(accepted).toHaveLength(1);
      expect(accepted[0]).toContain('To: smtp-recipient@example.com');
      expect(accepted[0]).toContain(`${origin}/dashboard`);
      const failed = await send('smtp-reject@example.com');
      expect(failed.status).toBe(201);
      expect(failed.body.emailDelivery).toBe('failed');
      const recipient = await register('smtp-reject');
      const inbox = await request(app).get('/api/v1/invitations').set(auth(recipient.token));
      expect(inbox.body.invitations).toEqual([
        expect.objectContaining({ id: failed.body.invitation.id, boardId: id }),
      ]);
      const admin = request.agent(adminMailApp);
      await admin.post(`${adminPath}/device`).set('Origin', origin).expect(204);
      await admin
        .post(`${adminPath}/setup`)
        .set('Origin', origin)
        .send({ code: adminSetup, password: adminPassword })
        .expect(201);
      const recipientEmail = 'smtp-admin@example.com';
      const adminInvite = await admin
        .post(`${adminPath}/invitations`)
        .set('Origin', origin)
        .send({ email: recipientEmail })
        .expect(201);
      expect(adminInvite.body.emailDelivery).toBe('sent');
      expect(accepted).toHaveLength(2);
      expect(accepted[1]).toContain(`To: ${recipientEmail}`);
      // Decode quoted-printable line continuations emitted for the one-time URL.
      expect(accepted[1].replace(/=\n/g, '')).toContain(adminInvite.body.url);
    } finally {
      await new Promise<void>((done) => smtp.close(() => done()));
    }
  });
  it('changes only existing member roles and prevents a demoted socket from saving', async () => {
    const owner = await register('role-owner'),
      member = await register('role-member'),
      other = await register('role-other');
    const id = await board(owner.token);
    await request(app)
      .post(`/api/v1/boards/${id}/members`)
      .set(auth(owner.token))
      .send({ email: 'role-member@example.com', role: 'editor' })
      .expect(201);
    const endpoint = (userId: string) => `/api/v1/boards/${id}/members/${userId}`;
    const change = (token: string, userId: string, role: string) =>
      request(app).patch(endpoint(userId)).set(auth(token)).send({ role });
    await change(member.token, member.id, 'viewer').expect(403);
    await change(owner.token, other.id, 'editor').expect(404);
    await change(owner.token, owner.id, 'viewer').expect(400);
    await change(owner.token, member.id, 'owner').expect(400);
    const ws = await join(member.token, id),
      writer = replica(ws);
    await waitFor(() => writer.acks > 0);
    await change(owner.token, member.id, 'viewer').expect(200);
    const closed = new Promise<number>((done) => ws.once('close', done));
    addObject(writer.doc, { id: 'denied-after-demotion', type: 'rectangle', x: 0, y: 0 });
    expect(await closed).toBe(4410);
    const persisted = await loadDocument(client.db(), id);
    expect(readObjects(persisted).some((o) => o.id === 'denied-after-demotion')).toBe(false);
    persisted.destroy();
    writer.doc.destroy();
    await change(owner.token, member.id, 'editor').expect(200);
    const again = await join(member.token, id),
      editor = replica(again);
    addObject(editor.doc, { id: 'allowed-after-promotion', type: 'arrow', x: 10, y: 10 });
    await waitFor(() => editor.acks > 0);
    // Journal reads use the real database and the same replay logic as a fresh room.
    let saved = false;
    for (let i = 0; i < 40 && !saved; i++) {
      const doc = await loadDocument(client.db(), id);
      saved = readObjects(doc).some((o) => o.id === 'allowed-after-promotion');
      doc.destroy();
      if (!saved) await new Promise((done) => setTimeout(done, 25));
    }
    expect(saved).toBe(true);
    again.terminate();
    editor.doc.destroy();
  });
});
async function join(token: string, id: string) {
  const ticket = await request(app).post(`/api/v1/boards/${id}/ticket`).set(auth(token));
  expect(ticket.status).toBe(200);
  return new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/ws?boardId=${id}&ticket=${ticket.body.ticket}`,
      { origin },
    );
    sockets.push(ws);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}
async function waitFor(fn: () => boolean, ms = 10000) {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > ms) throw new Error('Timed out waiting for synchronization');
    await new Promise((r) => setTimeout(r, 20));
  }
}
function replica(ws: WebSocket, doc = new Y.Doc()) {
  const assembler = new FrameAssembler();
  let acks = 0;
  ws.on('message', (raw, binary) => {
    if (!binary) return;
    const m = assembler.accept(new Uint8Array(raw as Buffer));
    if (!m) return;
    if (m.kind === Frame.Vector)
      for (const part of frames(Frame.Update, Y.encodeStateAsUpdateV2(doc, m.payload), 77))
        ws.send(part);
    if (m.kind === Frame.Update) Y.applyUpdateV2(doc, m.payload, REMOTE_ORIGIN);
    if (m.kind === Frame.Ack) acks++;
  });
  doc.on('updateV2', (u, origin) => {
    if (origin !== REMOTE_ORIGIN && ws.readyState === WebSocket.OPEN)
      for (const part of frames(Frame.Update, u, 78)) ws.send(part);
  });
  ws.send(frame(Frame.Vector, Y.encodeStateVector(doc)));
  ws.send(frame(Frame.Update, Y.encodeStateAsUpdateV2(doc), 76));
  return {
    doc,
    get acks() {
      return acks;
    },
  };
}

describe('canvas assets and reconnect cleanup', () => {
  it('stores private images on disk and serves thumbnails from the latest journaled state', async () => {
    const testApi = createApp(client.db());
    const owner = await register('asset-owner', testApi);
    const viewer = await register('asset-viewer', testApi);
    const stranger = await register('asset-stranger', testApi);
    const id = await board(owner.token, testApi);
    const base = `/api/v1/boards/${id}`;
    await request(app)
      .post(`${base}/members`)
      .set(auth(owner.token))
      .send({ email: 'asset-viewer@example.com', role: 'viewer' })
      .expect(201);
    const png = new PNG({ width: 4, height: 2 });
    png.data.fill(255);
    const bytes = PNG.sync.write(png);
    const send = (token: string, content: Buffer) =>
      request(app)
        .post(`${base}/images`)
        .set(auth(token))
        .set('Content-Type', 'image/png')
        .send(content);
    await send(viewer.token, bytes).expect(403);
    await send(owner.token, Buffer.from('invalid')).expect(400);
    const asset = (await send(owner.token, bytes).expect(201)).body;
    expect(asset).toMatchObject({ width: 4, height: 2 });
    expect(
      await readFile(resolve(process.env.CANVAS_ASSET_DIR!, id, `${asset.imageId}.png`)),
    ).toEqual(bytes);
    await request(app).get(`${base}/images/${asset.imageId}`).set(auth(stranger.token)).expect(403);
    const download = await request(app)
      .get(`${base}/images/${asset.imageId}`)
      .set(auth(viewer.token))
      .expect('Content-Type', /image\/png/)
      .expect(200);
    expect(download.body).toEqual(bytes);
    await request(app).get(`${base}/preview`).set(auth(stranger.token)).expect(403);

    const socket = await join(owner.token, id);
    const editor = replica(socket);
    try {
      await waitFor(() => editor.acks > 0);
      const before = editor.acks;
      addObject(editor.doc, {
        id: 'photo',
        type: 'image',
        imageId: asset.imageId,
        x: 15,
        y: 25,
        w: 80,
        h: 40,
      });
      await waitFor(() => editor.acks > before);
      const preview = await request(app).get(`${base}/preview`).set(auth(viewer.token)).expect(200);
      expect(preview.body.objects).toEqual(readObjects(editor.doc));
    } finally {
      socket.terminate();
      editor.doc.destroy();
    }
  });

  it('keeps offline routed edges and clears only proven deleted anchors before acknowledging', async () => {
    const testApi = createApp(client.db());
    const owner = await register('detach-owner', testApi);
    const member = await register('detach-editor', testApi);
    const id = await board(owner.token, testApi);
    await request(app)
      .post(`/api/v1/boards/${id}/members`)
      .set(auth(owner.token))
      .send({ email: 'detach-editor@example.com', role: 'editor' })
      .expect(201);
    const socket = await join(owner.token, id);
    const online = replica(socket);
    const offline = new Y.Doc();
    let reconnect: WebSocket | undefined;
    try {
      await waitFor(() => online.acks > 0);
      let previous = online.acks;
      addObject(online.doc, { id: 'survivor', type: 'rectangle', x: 0, y: 0, w: 100, h: 100 });
      addObject(online.doc, { id: 'deleted', type: 'ellipse', x: 300, y: 100, w: 100, h: 100 });
      await waitFor(() => online.acks >= previous + 2);
      Y.applyUpdateV2(offline, Y.encodeStateAsUpdateV2(online.doc));
      previous = online.acks;
      deleteObjects(online.doc, ['deleted']);
      await waitFor(() => online.acks > previous);

      addObject(offline, {
        id: 'new-edge',
        type: 'arrow',
        x: 100,
        y: 50,
        w: 200,
        h: 100,
        fromId: 'survivor',
        toId: 'deleted',
        routing: 'curved',
      });
      addObject(offline, {
        id: 'unknown-edge',
        type: 'line',
        x: 10,
        y: 80,
        w: 100,
        h: 100,
        toId: 'unseen',
      });
      reconnect = await join(member.token, id);
      const returning = replica(reconnect, offline);
      await waitFor(
        () =>
          returning.acks > 0 &&
          readObjects(offline).find((o) => o.id === 'new-edge')?.toId === undefined,
      );
      await waitFor(() => readObjects(online.doc).some((o) => o.id === 'new-edge'));
      const stored = await loadDocument(client.db(), id);
      try {
        for (const doc of [stored, online.doc, offline]) {
          const objects = readObjects(doc);
          const edge = objects.find((o) => o.id === 'new-edge');
          expect(edge).toMatchObject({
            fromId: 'survivor',
            x: 100,
            y: 50,
            w: 200,
            h: 100,
            routing: 'curved',
          });
          expect(edge?.toId).toBeUndefined();
          expect(objects.find((o) => o.id === 'unknown-edge')?.toId).toBe('unseen');
          expect(objects.some((o) => o.id === 'deleted')).toBe(false);
        }
      } finally {
        stored.destroy();
      }
    } finally {
      socket.terminate();
      reconnect?.terminate();
      online.doc.destroy();
      offline.destroy();
    }
  });
});
describe('P2 board access', () => {
  it('consumes the last guest link use once and scopes an expiring session to one read-only board', async () => {
    const testApi = createApp(client.db());
    const owner = await register('guest-link-owner', testApi);
    const id = await board(owner.token, testApi);
    const otherId = await board(owner.token, testApi);
    const path = `/api/v1/boards/${id}`;
    const link = await request(testApi)
      .post(`${path}/guest-links`)
      .set(auth(owner.token))
      .expect(201);
    const token = new URL(link.body.url).hash.slice(1);
    await client
      .db()
      .collection('guest_invites')
      .updateOne({ tokenHash: hash(token) }, { $set: { maxUses: 1 } });
    const joinGuest = () =>
      request(testApi)
        .post('/api/v1/guest/join')
        .set('Origin', origin)
        .send({ token, displayName: 'Visitor' });
    const results = await Promise.all([joinGuest(), joinGuest()]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 404]);
    const session = results.find(({ status }) => status === 201)!;
    const authorization = auth(session.body.accessToken);
    const cookie = (session.headers['set-cookie'][0] as string).split(';')[0];
    expect(session.body.user.guestBoardId).toBe(id);
    await request(testApi).get(path).set(authorization).expect(200);
    await request(testApi).get(`/api/v1/boards/${otherId}`).set(authorization).expect(403);
    await request(testApi).get('/api/v1/workspaces').set(authorization).expect(403);
    await request(testApi)
      .post(`${path}/comments`)
      .set(authorization)
      .send({ x: 0, y: 0, text: 'Blocked' })
      .expect(403);
    const refresh = (boardId: string) =>
      request(testApi)
        .post('/api/v1/guest/refresh')
        .set('Origin', origin)
        .set('Cookie', cookie)
        .send({ boardId });
    await refresh(otherId).expect(401);
    await refresh(id).expect(200);
    await client
      .db()
      .collection('guest_sessions')
      .updateOne({ userId: session.body.user.id }, { $set: { expiresAt: new Date(0) } });
    await refresh(id).expect(401);
    await request(testApi).get(path).set(authorization).expect(403);
  });
});

describe('authentication and board authorization', () => {
  it('validates inputs and keeps boards private', async () => {
    const invalid = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'bad', password: 'short' });
    expect(invalid.status).toBe(400);
    const owner = await register('privacy-owner'),
      stranger = await register('privacy-stranger'),
      id = await board(owner.token);
    expect((await request(app).get(`/api/v1/boards/${id}`).set(auth(stranger.token))).status).toBe(
      403,
    );
    expect((await request(app).get('/api/v1/boards')).status).toBe(401);
  });
  it('rotates refresh cookies and revokes the family on reuse', async () => {
    const user = await register('refresh');
    const rotated = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', user.cookie);
    expect(rotated.status).toBe(200);
    expect(rotated.headers['set-cookie'][0]).not.toBe(user.cookie);
    const reused = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', user.cookie);
    expect(reused.status).toBe(401);
    const child = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', rotated.headers['set-cookie'][0]);
    expect(child.status).toBe(401);
  });
  it('rejects cookie refresh without a valid Origin', async () => {
    const u = await register('csrf');
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', u.cookie)).status).toBe(
      403,
    );
  });
  it('supports invite links without letting editors escalate privileges', async () => {
    const owner = await register('invite-owner'),
      editor = await register('invite-editor'),
      id = await board(owner.token);
    const invite = await request(app)
      .post(`/api/v1/boards/${id}/invites`)
      .set(auth(owner.token))
      .send({ role: 'editor' });
    expect(invite.status).toBe(201);
    const token = invite.body.url.split('/').at(-1);
    expect(
      (await request(app).post(`/api/v1/invites/${token}/accept`).set(auth(editor.token))).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/boards/${id}/invites`)
          .set(auth(editor.token))
          .send({ role: 'owner' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/boards/${id}`)
          .set(auth(editor.token))
          .send({ title: 'Stolen' })
      ).status,
    ).toBe(403);
  });
});
describe('email invitation inbox', () => {
  const send = (token: string, id: string, email: string, role = 'editor') =>
    request(app).post(`/api/v1/boards/${id}/invitations`).set(auth(token)).send({ email, role });
  it('keeps invitations private and requires acceptance before granting the exact role', async () => {
    const owner = await register('inbox-owner'),
      recipient = await register('inbox-recipient'),
      stranger = await register('inbox-stranger'),
      id = await board(owner.token);
    const sent = await send(owner.token, id, 'inbox-recipient@example.com', 'viewer');
    expect(sent.status).toBe(201);
    expect((await request(app).get(`/api/v1/boards/${id}`).set(auth(recipient.token))).status).toBe(
      403,
    );
    const inbox = await request(app).get('/api/v1/invitations').set(auth(recipient.token));
    expect(inbox.body.total).toBe(1);
    expect(inbox.body.invitations[0]).toMatchObject({
      boardId: id,
      inviterName: 'inbox-owner',
      role: 'viewer',
    });
    expect(
      (await request(app).get('/api/v1/invitations').set(auth(stranger.token))).body.total,
    ).toBe(0);
    const invitationId = sent.body.invitation.id;
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${invitationId}/accept`)
          .set(auth(stranger.token))
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${invitationId}/decline`)
          .set(auth(stranger.token))
      ).status,
    ).toBe(404);
    for (let i = 0; i < 2; i++)
      expect(
        (
          await request(app)
            .post(`/api/v1/invitations/${invitationId}/accept`)
            .set(auth(recipient.token))
            .send({ role: 'owner' })
        ).status,
      ).toBe(200);
    expect(
      (await request(app).get(`/api/v1/boards/${id}`).set(auth(recipient.token))).body.board.role,
    ).toBe('viewer');
    expect(
      (await request(app).get('/api/v1/invitations').set(auth(recipient.token))).body.total,
    ).toBe(0);
  });
  it('delivers pre-signup invitations and coalesces duplicate invitations', async () => {
    const owner = await register('presignup-owner'),
      id = await board(owner.token);
    const first = await send(owner.token, id, '  Future-Member@example.com  ');
    expect(first.status).toBe(201);
    const again = await send(owner.token, id, 'future-member@example.com', 'viewer');
    expect(again.body.invitation.id).toBe(first.body.invitation.id);
    const recipient = await register('future-member');
    const inbox = await request(app).get('/api/v1/invitations').set(auth(recipient.token));
    expect(inbox.body.total).toBe(1);
    expect(inbox.body.invitations[0].role).toBe('viewer');
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${first.body.invitation.id}/accept`)
          .set(auth(recipient.token))
      ).status,
    ).toBe(200);
    expect(
      (await request(app).get(`/api/v1/boards/${id}`).set(auth(recipient.token))).body.board.role,
    ).toBe('viewer');
  });
  it('lets recipients decline and owners cancel without granting access', async () => {
    const owner = await register('decline-owner'),
      recipient = await register('decline-recipient'),
      id = await board(owner.token);
    const sent = await send(owner.token, id, 'decline-recipient@example.com');
    const invitationId = sent.body.invitation.id;
    for (let i = 0; i < 2; i++)
      expect(
        (
          await request(app)
            .post(`/api/v1/invitations/${invitationId}/decline`)
            .set(auth(recipient.token))
        ).status,
      ).toBe(204);
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${invitationId}/accept`)
          .set(auth(recipient.token))
      ).status,
    ).toBe(410);
    await send(owner.token, id, 'decline-recipient@example.com');
    expect(
      (
        await request(app)
          .delete(`/api/v1/boards/${id}/invitations/${invitationId}`)
          .set(auth(owner.token))
      ).status,
    ).toBe(204);
    expect(
      (await request(app).get('/api/v1/invitations').set(auth(recipient.token))).body.total,
    ).toBe(0);
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${invitationId}/accept`)
          .set(auth(recipient.token))
      ).status,
    ).toBe(410);
  });
  it('rejects unauthorized senders, self-invites and invalid roles', async () => {
    const owner = await register('send-owner'),
      other = await register('send-other'),
      id = await board(owner.token);
    expect((await send(other.token, id, 'someone@example.com')).status).toBe(403);
    expect((await send(owner.token, id, 'send-owner@example.com')).status).toBe(400);
    expect((await send(owner.token, id, 'someone@example.com', 'owner')).status).toBe(400);
    expect((await request(app).get('/api/v1/invitations')).status).toBe(401);
    expect(
      (await request(app).get(`/api/v1/boards/${id}/invitations`).set(auth(other.token))).status,
    ).toBe(403);
  });
  it('hides expired and deleted-board invitations and rejects acceptance', async () => {
    const owner = await register('expiry-owner'),
      recipient = await register('expiry-recipient'),
      id = await board(owner.token);
    const sent = await send(owner.token, id, 'expiry-recipient@example.com');
    const invitationId = sent.body.invitation.id;
    await client
      .db()
      .collection('invitations')
      .updateOne({ id: invitationId }, { $set: { expiresAt: new Date(0) } });
    expect(
      (await request(app).get('/api/v1/invitations').set(auth(recipient.token))).body.total,
    ).toBe(0);
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${invitationId}/accept`)
          .set(auth(recipient.token))
      ).status,
    ).toBe(410);
    await send(owner.token, id, 'expiry-recipient@example.com');
    await request(app).delete(`/api/v1/boards/${id}`).set(auth(owner.token));
    expect(
      (await request(app).get('/api/v1/invitations').set(auth(recipient.token))).body.total,
    ).toBe(0);
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${invitationId}/accept`)
          .set(auth(recipient.token))
      ).status,
    ).toBe(404);
  });
  it('handles simultaneous accepts and prevents accepted invites restoring revoked access', async () => {
    const owner = await register('retry-owner'),
      recipient = await register('retry-recipient'),
      id = await board(owner.token);
    const sent = await send(owner.token, id, 'retry-recipient@example.com');
    const invitationId = sent.body.invitation.id;
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app).post(`/api/v1/invitations/${invitationId}/accept`).set(auth(recipient.token)),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(
      await client
        .db()
        .collection('memberships')
        .countDocuments({ boardId: id, userId: recipient.id }),
    ).toBe(1);
    await request(app)
      .delete(`/api/v1/boards/${id}/members/${recipient.id}`)
      .set(auth(owner.token));
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${invitationId}/accept`)
          .set(auth(recipient.token))
      ).status,
    ).toBe(410);
    expect((await request(app).get(`/api/v1/boards/${id}`).set(auth(recipient.token))).status).toBe(
      403,
    );
  });
  it('never upgrades an existing member through a stale invitation', async () => {
    const owner = await register('stale-owner'),
      recipient = await register('stale-recipient'),
      id = await board(owner.token);
    const sent = await send(owner.token, id, 'stale-recipient@example.com');
    await request(app)
      .post(`/api/v1/boards/${id}/members`)
      .set(auth(owner.token))
      .send({ email: 'stale-recipient@example.com', role: 'viewer' });
    expect(
      (await request(app).get('/api/v1/invitations').set(auth(recipient.token))).body.total,
    ).toBe(0);
    expect(
      (
        await request(app)
          .post(`/api/v1/invitations/${sent.body.invitation.id}/accept`)
          .set(auth(recipient.token))
      ).status,
    ).toBe(200);
    expect(
      (await request(app).get(`/api/v1/boards/${id}`).set(auth(recipient.token))).body.board.role,
    ).toBe('viewer');
    expect((await send(owner.token, id, 'stale-recipient@example.com')).status).toBe(409);
  });
});

describe('durable WebSocket sync', () => {
  it('persists before ack and delivers edits to another client', async () => {
    const user = await register('sync-owner'),
      id = await board(user.token),
      a = replica(await join(user.token, id)),
      b = replica(await join(user.token, id));
    await waitFor(() => a.acks > 0 && b.acks > 0);
    addObject(a.doc, { id: 'shape', type: 'ellipse', x: 25, y: 40 });
    await waitFor(() => readObjects(b.doc).length === 1);
    const loaded = await loadDocument(client.db(), id);
    expect(readObjects(loaded)).toEqual(readObjects(a.doc));
    a.doc.destroy();
    b.doc.destroy();
    loaded.destroy();
  });
  it('merges offline changes on reconnect and recovers from the journal', async () => {
    const u = await register('offline'),
      id = await board(u.token),
      online = replica(await join(u.token, id));
    await waitFor(() => online.acks > 0);
    addObject(online.doc, { id: 'circle', type: 'ellipse', x: 10, y: 10 });
    await waitFor(() => online.acks > 1);
    const offline = new Y.Doc();
    Y.applyUpdateV2(offline, Y.encodeStateAsUpdateV2(online.doc));
    addObject(offline, { id: 'radius', type: 'line', x: 50, y: 50, w: 100, h: 0 });
    addObject(online.doc, { id: 'note', type: 'sticky', x: 400, y: 0 });
    const ws = await join(u.token, id),
      back = replica(ws);
    Y.applyUpdateV2(back.doc, Y.encodeStateAsUpdateV2(offline));
    await waitFor(() => readObjects(online.doc).length === 3 && readObjects(back.doc).length === 3);
    const recovered = await loadDocument(client.db(), id);
    expect(
      readObjects(recovered)
        .map((o) => o.id)
        .sort(),
    ).toEqual(['circle', 'note', 'radius']);
    offline.destroy();
    online.doc.destroy();
    back.doc.destroy();
    recovered.destroy();
  });
  it('rejects viewer writes without changing durable state', async () => {
    const owner = await register('viewer-owner'),
      viewer = await register('viewer'),
      id = await board(owner.token);
    await request(app)
      .post(`/api/v1/boards/${id}/members`)
      .set(auth(owner.token))
      .send({ email: 'viewer@example.com', role: 'viewer' });
    const ws = await join(viewer.token, id);
    let denied = false;
    ws.on('message', (raw, binary) => {
      if (!binary && JSON.parse(raw.toString()).type === 'error') denied = true;
    });
    const doc = new Y.Doc();
    addObject(doc, { id: 'illegal', type: 'rectangle', x: 0, y: 0 });
    ws.send(frame(Frame.Update, Y.encodeStateAsUpdateV2(doc), 1));
    await waitFor(() => denied);
    expect(await client.db().collection('board_updates').countDocuments({ boardId: id })).toBe(0);
    doc.destroy();
  });
  it('rechecks permissions after access is revoked', async () => {
    const owner = await register('revoke-owner'),
      editor = await register('revoke-editor'),
      id = await board(owner.token);
    await request(app)
      .post(`/api/v1/boards/${id}/members`)
      .set(auth(owner.token))
      .send({ email: 'revoke-editor@example.com', role: 'editor' });
    const ws = await join(editor.token, id);
    await request(app).delete(`/api/v1/boards/${id}/members/${editor.id}`).set(auth(owner.token));
    let closed = false;
    ws.once('close', () => (closed = true));
    const d = new Y.Doc();
    addObject(d, { id: 'revoked', type: 'rectangle', x: 0, y: 0 });
    ws.send(frame(Frame.Update, Y.encodeStateAsUpdateV2(d), 1));
    await waitFor(() => closed);
    expect(await client.db().collection('board_updates').countDocuments({ boardId: id })).toBe(0);
    d.destroy();
  });
  it('enforces four unique editors while allowing another tab for an existing editor', async () => {
    const owner = await register('cap-owner'),
      id = await board(owner.token),
      users = [owner];
    for (let i = 1; i <= 4; i++) {
      const u = await register(`cap-${i}`);
      users.push(u);
      await request(app)
        .post(`/api/v1/boards/${id}/members`)
        .set(auth(owner.token))
        .send({ email: `cap-${i}@example.com`, role: 'editor' });
    }
    await join(owner.token, id);
    const admissions = await Promise.allSettled(users.slice(1).map((u) => join(u.token, id)));
    expect(admissions.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(admissions.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect((await join(owner.token, id)).readyState).toBe(WebSocket.OPEN);
  });
  it('stops delivering new edits to a revoked viewer', async () => {
    const owner = await register('receive-owner'),
      viewer = await register('receive-viewer'),
      id = await board(owner.token);
    await request(app)
      .post(`/api/v1/boards/${id}/members`)
      .set(auth(owner.token))
      .send({ email: 'receive-viewer@example.com', role: 'viewer' });
    const writer = replica(await join(owner.token, id));
    await waitFor(() => writer.acks > 0);
    const ws = await join(viewer.token, id);
    let closed = false,
      received = false;
    ws.once('close', () => {
      closed = true;
    });
    ws.on('message', (_raw, binary) => {
      if (binary) received = true;
    });
    await request(app).delete(`/api/v1/boards/${id}/members/${viewer.id}`).set(auth(owner.token));
    addObject(writer.doc, { id: 'private-after-revoke', type: 'rectangle', x: 0, y: 0 });
    await waitFor(() => closed);
    expect(received).toBe(false);
    writer.doc.destroy();
  });
});
