import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import request from 'supertest';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { resolve } from 'node:path';
import { createApp } from '../apps/api/src/app';
import { createSyncServer } from '../apps/sync/src/server';
import { ensureIndexes } from '@syncteam/server';
import {
  addObject,
  frame,
  frames,
  Frame,
  FrameAssembler,
  readObjects,
  REMOTE_ORIGIN,
} from '@syncteam/shared';
import { loadDocument } from '../apps/sync/src/persistence';
const origin = 'http://localhost:5173';
let mongo: MongoMemoryServer,
  client: MongoClient,
  app: ReturnType<typeof createApp>,
  sync: Awaited<ReturnType<typeof createSyncServer>>,
  port: number;
const sockets: WebSocket[] = [];
beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'integration-test-secret-with-at-least-32-characters';
  process.env.WEB_ORIGIN = origin;
  delete process.env.REDIS_URL;
  mongo = await MongoMemoryServer.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    instance: { dbName: 'syncteam-test' },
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
async function register(n: string) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ email: `${n}@example.com`, password: 'a good long password', displayName: n });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken,
    id: res.body.user.id,
    cookie: res.headers['set-cookie'][0] as string,
  };
}
async function board(token: string) {
  const res = await request(app)
    .post('/api/v1/boards')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Integration board' });
  expect(res.status).toBe(201);
  return res.body.board.id as string;
}
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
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
function replica(ws: WebSocket) {
  const doc = new Y.Doc(),
    assembler = new FrameAssembler();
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
    if (origin !== REMOTE_ORIGIN) for (const part of frames(Frame.Update, u, 78)) ws.send(part);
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
