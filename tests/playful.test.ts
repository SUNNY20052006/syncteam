import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import * as Y from 'yjs';
import { WebSocket } from 'ws';
import { ensureIndexes, loadBoardDocument } from '@syncteam/server';
import {
  addObject,
  readObjects,
  assertGameChanges,
  gameCanvasLocked,
  objectsMap,
  safeDestination,
  frames,
  frame,
  Frame,
  FrameAssembler,
  REMOTE_ORIGIN,
  type GameSession,
  FUNNY_DRAWING_PROMPTS,
  randomGamePrompt,
} from '@syncteam/shared';
import { createApp } from '../apps/api/src/app';
import { createSyncServer } from '../apps/sync/src/server';
import { collectUnusedImages } from '../apps/api/src/image-cleanup';
import { persistUpdate } from '../apps/sync/src/persistence';
let mongo: MongoMemoryReplSet,
  client: MongoClient,
  app: ReturnType<typeof createApp>,
  sync: Awaited<ReturnType<typeof createSyncServer>>;
const previous = { ...process.env },
  sockets: WebSocket[] = [];
type User = { id: string; token: string };
let owner: User, editor: User, viewer: User, outsider: User;
const auth = (u: User) => ({ Authorization: `Bearer ${u.token}` });
beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'playful-test-secret-over-thirty-two-characters',
    WEB_ORIGIN: 'http://localhost:5173',
    REQUIRE_EMAIL_VERIFICATION: '0',
    AUTH_RATE_LIMIT: '500',
    REDIS_URL: '',
    SYNC_VALIDATION_WORKERS: '0',
    SYNC_VALIDATION_CACHE: '0',
    SYNC_COORDINATOR: '1',
    CANVAS_ASSET_STORE: 'mongodb',
    SYNC_PREVIEWS: '0',
  });
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('playful-tests')).connect();
  await ensureIndexes(client.db());
  app = createApp(client.db());
  sync = await createSyncServer(client.db());
  await new Promise<void>((r) => sync.http.listen(0, '127.0.0.1', r));
  const register = async (name: string) => {
    const r = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `${name}@example.com`,
        displayName: name,
        password: 'playful fixture password',
      })
      .expect(201);
    return { id: r.body.user.id, token: r.body.accessToken };
  };
  [owner, editor, viewer, outsider] = await Promise.all(
    ['host', 'artist', 'spectator', 'outsider'].map(register),
  );
});
afterAll(async () => {
  for (const ws of sockets) ws.terminate();
  await sync?.close();
  await app?.locals.close?.();
  await client?.close();
  await mongo?.stop();
  for (const k of Object.keys(process.env)) if (!(k in previous)) delete process.env[k];
  Object.assign(process.env, previous);
});
async function board() {
  const r = await request(app)
      .post('/api/v1/boards')
      .set(auth(owner))
      .send({ title: 'Playful test' })
      .expect(201),
    id = r.body.board.id as string;
  await client
    .db()
    .collection('memberships')
    .insertMany([
      { boardId: id, userId: editor.id, role: 'editor' },
      { boardId: id, userId: viewer.id, role: 'viewer' },
    ]);
  return id;
}
async function seed(id: string) {
  const doc = new Y.Doc();
  addObject(doc, { id: 'shape', type: 'rectangle', x: 10, y: 20, text: 'Hello' });
  await persistUpdate(client.db(), id, Y.encodeStateAsUpdateV2(doc), 'fixture');
  doc.destroy();
}
async function createGame(id: string, mode = 'secret-reveal') {
  return (
    await request(app)
      .post(`/api/v1/boards/${id}/game-sessions`)
      .set(auth(owner))
      .send({ mode, prompt: 'A café for ghosts', duration: 30 })
      .expect(201)
  ).body.session as GameSession;
}
async function action(game: GameSession, user: User, name: string, status = 200, extra = {}) {
  return request(app)
    .post(`/api/v1/game-sessions/${game.id}/actions`)
    .set(auth(user))
    .send({ action: name, revision: game.revision, requestId: randomUUID(), ...extra })
    .expect(status);
}
async function wait(check: () => boolean, ms = 12000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw Error('Timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}
async function connect(id: string, user: User) {
  const ticket = await request(app).post(`/api/v1/boards/${id}/ticket`).set(auth(user)).expect(200),
    port = (sync.http.address() as { port: number }).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?boardId=${id}&ticket=${ticket.body.ticket}`, {
    origin: 'http://localhost:5173',
  });
  sockets.push(ws);
  const doc = new Y.Doc(),
    assembler = new FrameAssembler(),
    acks = new Set<number>(),
    errors: string[] = [],
    controls: string[] = [];
  let n = 1,
    ready = false;
  const send = (payload: Uint8Array) => {
    const serial = ++n;
    for (const part of frames(Frame.Update, payload, serial)) ws.send(part);
    return serial;
  };
  ws.on('message', (data, binary) => {
    if (!binary) {
      const m = JSON.parse(String(data));
      if (m.type === 'ready') ready = true;
      if (m.type === 'error') errors.push(m.code);
      controls.push(m.type);
      return;
    }
    const m = assembler.accept(new Uint8Array(data as Buffer));
    if (!m) return;
    if (m.kind === Frame.Vector) send(Y.encodeStateAsUpdateV2(doc, m.payload));
    if (m.kind === Frame.Update) Y.applyUpdateV2(doc, m.payload, REMOTE_ORIGIN);
    if (m.kind === Frame.Ack) acks.add(m.id);
  });
  ws.on('open', () => ws.send(frame(Frame.Vector, Y.encodeStateVector(doc))));
  await wait(() => ready && acks.size > 0);
  return { ws, doc, send, acks, errors, controls };
}
it.each([false, true])(
  'revalidates a changed game policy before ACK (turn revoked: %s)',
  async (revoked) => {
    const id = await board();
    let game = await createGame(id, revoked ? 'pass-the-doodle' : 'draw-together');
    game = (await action(game, editor, 'join')).body.session;
    game = (await action(game, owner, 'start')).body.session;
    const peer = await connect(id, owner),
      original = client.startSession.bind(client);
    let armed = true,
      injected = false;
    const spy = vi.spyOn(client, 'startSession').mockImplementation((options) => {
      const session = original(options),
        run = session.withTransaction.bind(session);
      session.withTransaction = (async (...args: Parameters<typeof session.withTransaction>) => {
        if (armed) {
          armed = false;
          await client
            .db()
            .collection('boards')
            .updateOne(
              { id },
              {
                $inc: { 'gamePolicy.revision': 1 },
                ...(revoked ? { $set: { 'gamePolicy.activeUserId': editor.id } } : {}),
              },
            );
          await client
            .db()
            .collection<{ _id: string }>('game_sessions')
            .updateOne(
              { _id: game.id },
              {
                $inc: { revision: 1 },
                ...(revoked ? { $set: { activeUserId: editor.id, turn: 1 } } : {}),
              },
            );
          injected = true;
        }
        return run(...args);
      }) as typeof session.withTransaction;
      return session;
    });
    const doc = new Y.Doc();
    addObject(doc, {
      id: 'raced-drawing',
      type: 'pen',
      x: game.area.x + 50,
      y: game.area.y + 50,
      w: 40,
      h: 30,
      points: [0, 0, 40, 30],
    });
    try {
      const message = peer.send(Y.encodeStateAsUpdateV2(doc));
      await wait(() =>
        revoked ? peer.errors.includes('GAME_AREA_LOCKED') : peer.acks.has(message),
      );
      expect(injected).toBe(true);
      expect(peer.acks.has(message)).toBe(!revoked);
      const saved = await loadBoardDocument(client.db(), id);
      expect(readObjects(saved).some((o) => o.id === 'raced-drawing')).toBe(!revoked);
      saved.destroy();
      if (!revoked) {
        expect(peer.errors).toEqual([]);
        expect(peer.ws.readyState).toBe(WebSocket.OPEN);
      }
    } finally {
      spy.mockRestore();
      peer.ws.close();
      doc.destroy();
    }
  },
);
it('exposes only the three games and removes the remix endpoint', async () => {
  const result = await request(app).get('/api/v1/game-types').set(auth(owner)).expect(200);
  expect(result.body.features.map((f: { id: string }) => f.id)).toEqual([
    'secret-reveal',
    'draw-together',
    'pass-the-doodle',
  ]);
  await request(app)
    .post(`/api/v1/boards/${await board()}/remixes`)
    .set(auth(owner))
    .send({ confirmPermission: true })
    .expect(404);
});
it('makes authorized editable stickers, retries insertion once, and retains inserted instances after library deletion', async () => {
  const id = await board();
  await seed(id);
  const { body } = await request(app)
      .post('/api/v1/stickers')
      .set(auth(owner))
      .send({ boardId: id, ids: ['shape'], name: 'Ghost coffee', shared: false })
      .expect(201),
    sticker = body.sticker;
  await request(app).get(`/api/v1/stickers/${sticker.id}`).set(auth(editor)).expect(404);
  await request(app)
    .patch(`/api/v1/stickers/${sticker.id}`)
    .set(auth(owner))
    .send({ shared: true })
    .expect(200);
  const input = { stickerId: sticker.id, requestId: randomUUID(), x: 300, y: 100 },
    first = await request(app)
      .post(`/api/v1/boards/${id}/sticker-instances`)
      .set(auth(editor))
      .send(input)
      .expect(202),
    again = await request(app)
      .post(`/api/v1/boards/${id}/sticker-instances`)
      .set(auth(editor))
      .send(input)
      .expect(202);
  expect(first.body.objects).toEqual(again.body.objects);
  expect(first.body.objects[0].id).not.toBe('shape');
  await request(app)
    .post(`/api/v1/boards/${id}/sticker-instances`)
    .set(auth(viewer))
    .send({ ...input, requestId: randomUUID() })
    .expect(403);
  const doc = await loadBoardDocument(client.db(), id);
  try {
    const vector = Y.encodeStateVector(doc);
    for (const o of first.body.objects) addObject(doc, o);
    await persistUpdate(client.db(), id, Y.encodeStateAsUpdateV2(doc, vector), 'fixture');
  } finally {
    doc.destroy();
  }
  await request(app).delete(`/api/v1/stickers/${sticker.id}`).set(auth(owner)).expect(204);
  await request(app).get(`/api/v1/stickers/${sticker.id}`).set(auth(editor)).expect(404);
  const saved = await loadBoardDocument(client.db(), id);
  try {
    expect(readObjects(saved)).toHaveLength(2);
  } finally {
    saved.destroy();
  }
  const list = await request(app).get('/api/v1/boards').set(auth(owner)).expect(200);
  expect(list.body.boards.some((b: { id: string }) => b.id === sticker.id)).toBe(false);
});
it('fences a compact reaction lookup by the journal sequence and rechecks live membership', async () => {
  const id = await board();
  await seed(id);
  const row = await client.db().collection('boards').findOne({ id });
  let seq = row!.seq;
  const compact = createApp(client.db(), {
    committedObject: (boardId, objectId) =>
      boardId === id && objectId === 'shape' ? { seq, exists: true } : undefined,
  });
  const url = `/api/v1/boards/${id}/objects/shape/reactions/heart`;
  try {
    await request(compact).put(url).set(auth(editor)).send({ x: 0.5, y: 0.5 }).expect(200);
    await client.db().collection('memberships').deleteOne({ boardId: id, userId: editor.id });
    await request(compact).put(url).set(auth(editor)).send({ x: 0.5, y: 0.5 }).expect(403);
    seq--;
    const stale = await request(compact)
      .put(url)
      .set(auth(owner))
      .send({ x: 0.5, y: 0.5 })
      .expect(409);
    expect(stale.body.error.code).toBe('REACTION_CHANGED');
    expect(
      await client
        .db()
        .collection('board_reactions')
        .countDocuments({ boardId: id, userId: owner.id }),
    ).toBe(0);
  } finally {
    await compact.locals.close?.();
  }
});
it('groups reactions per user, respects viewer opt-in, relays committed changes and clears deleted targets', async () => {
  const id = await board();
  await seed(id);
  const peer = await connect(id, owner),
    url = `/api/v1/boards/${id}/objects/shape/reactions/heart`;
  await request(app).put(url).set(auth(viewer)).send({ x: 0.8, y: 0.9 }).expect(403);
  await request(app)
    .patch(`/api/v1/boards/${id}`)
    .set(auth(owner))
    .send({ allowViewerReactions: true })
    .expect(200);
  await request(app).put(url).set(auth(viewer)).send({ x: 0.8, y: 0.9 }).expect(200);
  await request(app).put(url).set(auth(viewer)).send({ x: 0.8, y: 0.9 }).expect(200);
  await wait(() => peer.controls.includes('playful-changed'));
  let r = await request(app).get(`/api/v1/boards/${id}/playful`).set(auth(owner)).expect(200);
  expect(r.body.reactions).toHaveLength(1);
  expect(r.body.reactions[0]).toMatchObject({ objectId: 'shape', x: 0.8, y: 0.9 });
  await request(app).put(url).set(auth(editor)).send({ x: 0.8, y: 0.9 }).expect(200);
  await request(app).delete(url).set(auth(viewer)).expect(204);
  r = await request(app).get(`/api/v1/boards/${id}/playful`).set(auth(owner)).expect(200);
  expect(r.body.reactions).toHaveLength(1);
  const d = new Y.Doc();
  Y.applyUpdateV2(d, Y.encodeStateAsUpdateV2(peer.doc));
  let update: Uint8Array | undefined;
  d.on('updateV2', (u) => (update = u));
  objectsMap(d).delete('shape');
  const n = peer.send(update!);
  await wait(() => peer.acks.has(n));
  expect(await client.db().collection('board_reactions').countDocuments({ boardId: id })).toBe(0);
  d.destroy();
  r = await request(app).get(`/api/v1/boards/${id}/playful`).set(auth(owner)).expect(200);
  expect(r.body.reactions).toHaveLength(0);
  peer.ws.close();
});
it('provides at least 100 unique funny prompts and lets any joined player choose one before starting', async () => {
  expect(FUNNY_DRAWING_PROMPTS.length).toBeGreaterThanOrEqual(100);
  expect(new Set(FUNNY_DRAWING_PROMPTS).size).toBe(FUNNY_DRAWING_PROMPTS.length);
  expect(FUNNY_DRAWING_PROMPTS.every((p) => p.length <= 240)).toBe(true);
  const first = FUNNY_DRAWING_PROMPTS[0];
  for (let i = 0; i < 100; i++) {
    const selected = randomGamePrompt(first);
    expect(FUNNY_DRAWING_PROMPTS).toContain(selected);
    expect(selected).not.toBe(first);
  }
  const id = await board();
  let game = (
    await request(app)
      .post(`/api/v1/boards/${id}/game-sessions`)
      .set(auth(owner))
      .send({ mode: 'draw-together', duration: 10 })
      .expect(201)
  ).body.session as GameSession;
  expect(FUNNY_DRAWING_PROMPTS).toContain(game.prompt);
  await action(game, editor, 'prompt', 409, { prompt: 'A donkey on a horse' });
  await action(game, viewer, 'prompt', 403, { prompt: 'A donkey on a horse' });
  game = (await action(game, editor, 'join')).body.session;
  game = (await action(game, editor, 'prompt', 200, { prompt: 'A donkey on a horse' })).body
    .session;
  expect(game.prompt).toBe('A donkey on a horse');
  game = (await action(game, editor, 'prompt')).body.session;
  expect(FUNNY_DRAWING_PROMPTS).toContain(game.prompt);
  game = (await action(game, owner, 'start')).body.session;
  await action(game, editor, 'prompt', 409, { prompt: 'Too late' });
  game = (await action(game, owner, 'end')).body.session;
  const oldPrompt = game.prompt;
  game = (await action(game, owner, 'new-round')).body.session;
  expect(FUNNY_DRAWING_PROMPTS).toContain(game.prompt);
  expect(game.prompt).not.toBe(oldPrompt);
});

it('lets invited editors join a running secret round, saves each private draft and reveals every player', async () => {
  const id = await board();
  let game = await createGame(id);
  game = (await action(game, owner, 'start')).body.session;
  const invite = await request(app)
    .post(`/api/v1/boards/${id}/game-invitations`)
    .set(auth(owner))
    .send({ sessionId: game.id })
    .expect(201);
  const token = new URL(invite.body.url).pathname.split('/').at(-1);
  await request(app).post(`/api/v1/invites/${token}/accept`).set(auth(outsider)).expect(200);
  for (const u of [editor, outsider]) game = (await action(game, u, 'join')).body.session;
  expect(game.participants).toEqual([owner.id, editor.id, outsider.id]);
  await action(game, viewer, 'join', 403);
  for (const [i, u] of [owner, editor, outsider].entries()) {
    const d = new Y.Doc();
    addObject(d, {
      id: `private-${i}`,
      type: 'sticky',
      x: 50,
      y: 50,
      w: 100,
      h: 80,
      text: ['robot', 'donkey', 'horse'][i],
    });
    await request(app)
      .post(`/api/v1/game-sessions/${game.id}/draft`)
      .set(auth(u))
      .send({ state: Buffer.from(Y.encodeStateAsUpdateV2(d)).toString('base64') })
      .expect(200);
    d.destroy();
  }
  for (const [i, u] of [owner, editor, outsider].entries()) {
    const own = await request(app)
      .get(`/api/v1/game-sessions/${game.id}/draft`)
      .set(auth(u))
      .expect(200);
    const d = new Y.Doc();
    Y.applyUpdateV2(d, Buffer.from(own.body.state, 'base64'));
    expect(readObjects(d).map((o) => o.text)).toEqual([['robot', 'donkey', 'horse'][i]]);
    d.destroy();
  }
  const shared = await loadBoardDocument(client.db(), id);
  expect(readObjects(shared)).toHaveLength(0);
  shared.destroy();
  game = (await action(game, owner, 'end')).body.session;
  for (const u of [owner, editor, outsider]) {
    const result = await request(app)
      .get(`/api/v1/game-sessions/${game.id}/results/1`)
      .set(auth(u))
      .expect(200);
    expect(
      result.body.objects
        .filter((o: { type: string }) => o.type === 'sticky')
        .map((o: { text: string }) => o.text),
    ).toEqual(['robot', 'donkey', 'horse']);
  }
});

it('rotates all three doodle players for their configured three turns and completes only after turn nine', async () => {
  const id = await board();
  await client
    .db()
    .collection('memberships')
    .insertOne({ boardId: id, userId: outsider.id, role: 'editor' });
  for (const turnsPerPlayer of [0, 11, 1.5]) {
    await request(app)
      .post(`/api/v1/boards/${id}/game-sessions`)
      .set(auth(owner))
      .send({ mode: 'pass-the-doodle', turnsPerPlayer })
      .expect(400);
  }
  let game = (
    await request(app)
      .post(`/api/v1/boards/${id}/game-sessions`)
      .set(auth(owner))
      .send({ mode: 'pass-the-doodle', duration: 10, turnsPerPlayer: 3 })
      .expect(201)
  ).body.session as GameSession;
  for (const u of [editor, outsider]) game = (await action(game, u, 'join')).body.session;
  game = (await action(game, owner, 'start')).body.session;
  const players = [owner, editor, outsider];
  for (let turn = 0; turn < 9; turn++) {
    expect(game.phase).toBe('running');
    expect(game.turn).toBe(turn);
    expect(game.activeUserId).toBe(players[turn % 3].id);
    expect(game.turnsPerPlayer).toBe(3);
    for (const u of players) expect(gameCanvasLocked(game, u.id)).toBe(u.id !== game.activeUserId);
    const before = new Y.Doc(),
      after = new Y.Doc();
    const existing = await loadBoardDocument(client.db(), id);
    Y.applyUpdateV2(before, Y.encodeStateAsUpdateV2(existing));
    Y.applyUpdateV2(after, Y.encodeStateAsUpdateV2(existing));
    existing.destroy();
    addObject(after, {
      id: `turn-${turn}`,
      type: 'sticky',
      x: game.area.x + 20 + turn * 80,
      y: game.area.y + 20,
      w: 60,
      h: 60,
      text: String(turn + 1),
    });
    assertGameChanges(before, after, game, game.activeUserId!);
    await persistUpdate(
      client.db(),
      id,
      Y.encodeStateAsUpdateV2(after, Y.encodeStateVector(before)),
      'fixture',
    );
    before.destroy();
    after.destroy();
    await action(game, players[(turn + 1) % 3], 'pass', 409);
    game = (await action(game, players[turn % 3], 'pass')).body.session;
  }
  expect(game.phase).toBe('revealed');
  expect(game.activeUserId).toBeUndefined();
  const result = await request(app)
    .get(`/api/v1/game-sessions/${game.id}/results/1`)
    .set(auth(editor))
    .expect(200);
  expect(result.body.objects).toHaveLength(9);
  game = (await action(game, owner, 'new-round')).body.session;
  expect(game.turnsPerPlayer).toBe(3);
  expect(game.turn).toBe(0);
});

it('keeps private drafts out of shared state, rejects early reveal and publishes a durable result for all players', async () => {
  const id = await board();
  let game = await createGame(id);
  await action(game, viewer, 'join', 403);
  game = (await action(game, editor, 'join')).body.session;
  await action(game, editor, 'start', 403);
  game = (await action(game, owner, 'start')).body.session;
  const privateDoc = new Y.Doc();
  addObject(privateDoc, {
    id: 'secret',
    type: 'pen',
    x: 10,
    y: 10,
    w: 100,
    h: 100,
    points: [0, 0, 70, 50],
    brush: { v: 1, kind: 'rainbow' },
  });
  addObject(privateDoc, { id: 'private-box', type: 'rectangle', x: 130, y: 120, w: 70, h: 60 });
  addObject(privateDoc, {
    id: 'private-note',
    type: 'sticky',
    x: 300,
    y: 120,
    w: 130,
    h: 100,
    text: 'Keep it private',
  });
  addObject(privateDoc, {
    id: 'private-arrow',
    type: 'arrow',
    x: 200,
    y: 150,
    w: 100,
    h: 20,
    fromId: 'private-box',
    toId: 'private-note',
    fromAnchor: 'right',
    toAnchor: 'left',
  });
  const state = Buffer.from(Y.encodeStateAsUpdateV2(privateDoc)).toString('base64');
  privateDoc.destroy();
  await request(app)
    .post(`/api/v1/game-sessions/${game.id}/draft`)
    .set(auth(owner))
    .send({ state })
    .expect(200);
  const other = await request(app)
    .get(`/api/v1/game-sessions/${game.id}/draft`)
    .set(auth(editor))
    .expect(200);
  expect(other.body.state).toBe(null);
  await request(app).get(`/api/v1/game-sessions/${game.id}/draft`).set(auth(viewer)).expect(403);
  await request(app).get(`/api/v1/game-sessions/${game.id}`).set(auth(outsider)).expect(403);
  const shared = await loadBoardDocument(client.db(), id);
  try {
    expect(readObjects(shared)).toHaveLength(0);
  } finally {
    shared.destroy();
  }
  await action(game, owner, 'reveal', 409);
  game = (await action(game, owner, 'ready')).body.session;
  game = (await action(game, editor, 'ready')).body.session;
  await request(app)
    .post(`/api/v1/game-sessions/${game.id}/draft`)
    .set(auth(owner))
    .send({ state })
    .expect(409);
  await action(game, owner, 'reveal', 409);
  // Ready never bypasses the deadline. An ordinary participant read publishes it once.
  await client
    .db()
    .collection<{ _id: string; endAt: number }>('game_sessions')
    .updateOne({ _id: game.id }, { $set: { endAt: Date.now() - 1 } });
  const reveals = await Promise.all(
    [owner, editor].map((u) =>
      request(app).get(`/api/v1/game-sessions/${game.id}`).set(auth(u)).expect(200),
    ),
  );
  game = reveals[0].body.session;
  if (game.phase !== 'revealed')
    game = (await request(app).get(`/api/v1/game-sessions/${game.id}`).set(auth(owner)).expect(200))
      .body.session;
  expect(reveals[1].body.session.resultBoardId).toBe(game.resultBoardId);
  expect(
    (await client.db().collection('boards').findOne({ id: game.resultBoardId }))?.ownerId,
  ).toBe(owner.id);
  expect(game.resultBoardId).toBeTruthy();
  const result = await loadBoardDocument(client.db(), game.resultBoardId!);
  try {
    expect(readObjects(result).filter((o) => o.type === 'pen')).toHaveLength(1);
    expect(readObjects(result).find((o) => o.type === 'pen')?.brush?.kind).toBe('rainbow');
    expect(readObjects(result).filter((o) => o.type === 'text')).toHaveLength(2);
    const objects = readObjects(result),
      arrow = objects.find((o) => o.type === 'arrow')!;
    expect(objects.find((o) => o.id === arrow.fromId)?.type).toBe('rectangle');
    expect(objects.find((o) => o.id === arrow.toId)?.text).toBe('Keep it private');
    expect(arrow.fromId).not.toBe('private-box');
  } finally {
    result.destroy();
  }
  await request(app).get(`/api/v1/boards/${game.resultBoardId}`).set(auth(editor)).expect(200);
  game = (await action(game, owner, 'new-round')).body.session;
  const next = await request(app)
    .get(`/api/v1/game-sessions/${game.id}/draft`)
    .set(auth(owner))
    .expect(200);
  expect(next.body.state).toBe(null);
});
it('reveals both saved private drawings when the host ends early and keeps each round private and immutable', async () => {
  const id = await board();
  let game = await createGame(id);
  game = (await action(game, editor, 'join')).body.session;
  game = (await action(game, owner, 'start')).body.session;
  for (const [i, u] of [owner, editor].entries()) {
    const doc = new Y.Doc();
    addObject(doc, {
      id: randomUUID(),
      type: 'text',
      x: 30,
      y: 40,
      w: 180,
      h: 60,
      text: 'Private drawing ' + i,
    });
    await request(app)
      .post(`/api/v1/game-sessions/${game.id}/draft`)
      .set(auth(u))
      .send({ state: Buffer.from(Y.encodeStateAsUpdateV2(doc)).toString('base64') })
      .expect(200);
    doc.destroy();
  }
  await action(game, editor, 'end', 403);
  game = (await action(game, owner, 'end')).body.session;
  expect(game.phase).toBe('revealed');
  expect(game.resultBoardId).toBeTruthy();
  const url = `/api/v1/game-sessions/${game.id}/results/1`,
    first = await request(app).get(url).set(auth(owner)).expect(200);
  expect(first.body.result.reason).toBe('host');
  expect(first.body.objects.some((o: { text: string }) => o.text === 'Private drawing 0')).toBe(
    true,
  );
  expect(first.body.objects.some((o: { text: string }) => o.text === 'Private drawing 1')).toBe(
    true,
  );
  // Older releases saved a reveal canvas without a separate history record.
  await client.db().collection('game_round_results').deleteOne({ sessionId: game.id, round: 1 });
  const restored = await request(app).get(url).set(auth(owner)).expect(200);
  expect(restored.body.result.reason).toBe('saved');
  expect(restored.body.objects).toEqual(first.body.objects);
  await request(app).get(url).set(auth(viewer)).expect(403);
  expect(
    (await request(app).get(`/api/v1/boards/${id}/game-results`).set(auth(viewer)).expect(200)).body
      .results,
  ).toHaveLength(0);
  game = (await action(game, owner, 'new-round')).body.session;
  game = (await action(game, owner, 'start')).body.session;
  game = (await action(game, owner, 'end')).body.session;
  const history = await request(app)
    .get(`/api/v1/boards/${id}/game-results`)
    .set(auth(editor))
    .expect(200);
  expect(history.body.results).toHaveLength(2);
  expect((await request(app).get(url).set(auth(editor)).expect(200)).body.objects).toEqual(
    first.body.objects,
  );
});
it('archives shared and doodle results for manual, deadline and final-turn endings without following later edits', async () => {
  for (const [mode, cause] of [
    ['draw-together', 'host'],
    ['draw-together', 'timer'],
    ['pass-the-doodle', 'turns'],
    ['pass-the-doodle', 'host'],
  ] as const) {
    const id = await board();
    let game = await createGame(id, mode);
    game = (await action(game, owner, 'start')).body.session;
    const d = new Y.Doc();
    addObject(d, {
      id: randomUUID(),
      type: 'sticky',
      x: game.area.x + 30,
      y: game.area.y + 30,
      text: mode + ' ' + cause,
    });
    await persistUpdate(client.db(), id, Y.encodeStateAsUpdateV2(d), 'fixture');
    d.destroy();
    if (cause === 'timer') {
      await client
        .db()
        .collection<{ _id: string; endAt: number }>('game_sessions')
        .updateOne({ _id: game.id }, { $set: { endAt: Date.now() - 1 } });
      game = (
        await request(app).get(`/api/v1/game-sessions/${game.id}`).set(auth(owner)).expect(200)
      ).body.session;
    } else game = (await action(game, owner, cause === 'turns' ? 'pass' : 'end')).body.session;
    const url = `/api/v1/game-sessions/${game.id}/results/1`,
      result = await request(app).get(url).set(auth(viewer)).expect(200);
    expect(result.body.result.reason).toBe(cause);
    expect(result.body.objects).toHaveLength(1);
    expect(result.body.objects[0].text).toBe(mode + ' ' + cause);
    const changed = new Y.Doc();
    addObject(changed, {
      id: randomUUID(),
      type: 'rectangle',
      x: game.area.x + 70,
      y: game.area.y + 70,
    });
    await persistUpdate(client.db(), id, Y.encodeStateAsUpdateV2(changed), 'later-edit');
    changed.destroy();
    expect((await request(app).get(url).set(auth(owner)).expect(200)).body.objects).toEqual(
      result.body.objects,
    );
    expect(
      await client
        .db()
        .collection('game_round_results')
        .countDocuments({ sessionId: game.id, round: 1 }),
    ).toBe(1);
  }
});
it('paginates round history without losing entries with the same completion timestamp', async () => {
  const id = await board();
  let game = await createGame(id, 'draw-together');
  game = (await action(game, owner, 'start')).body.session;
  await action(game, owner, 'end');
  const records = client.db().collection<any>('game_round_results'),
    original = await records.findOne({ sessionId: game.id }),
    when = new Date();
  await records.updateOne({ _id: original._id }, { $set: { completedAt: when } });
  await records.insertMany(
    Array.from({ length: 45 }, () => ({
      ...original,
      _id: randomUUID(),
      id: randomUUID(),
      completedAt: when,
    })),
  );
  const first = (
    await request(app).get(`/api/v1/boards/${id}/game-results`).set(auth(owner)).expect(200)
  ).body;
  const second = (
    await request(app)
      .get(`/api/v1/boards/${id}/game-results?before=${encodeURIComponent(first.before)}`)
      .set(auth(owner))
      .expect(200)
  ).body;
  expect(first.results).toHaveLength(40);
  expect(second.results).toHaveLength(6);
  expect(new Set([...first.results, ...second.results].map((r) => r.id)).size).toBe(46);
});
it('retains an independent used-sticker library after source deletion and respects library ownership', async () => {
  const id = await board();
  await seed(id);
  const created = await request(app)
    .post('/api/v1/stickers')
    .set(auth(owner))
    .send({ boardId: id, ids: ['shape'], name: 'Reusable', shared: true });
  expect(created.status).toBe(201);
  const original = created.body.sticker;
  await request(app)
    .post('/api/v1/stickers/import')
    .set(auth(editor))
    .send({ stickerId: original.id })
    .expect(201);
  const library = await request(app).get('/api/v1/stickers').set(auth(editor)).expect(200);
  const imported = library.body.stickers.find(
    (s: { sourceStickerId?: string }) => s.sourceStickerId === original.id,
  );
  expect(imported.id).not.toBe(original.id);
  await request(app)
    .patch('/api/v1/stickers/' + imported.id)
    .set(auth(owner))
    .send({ shared: true })
    .expect(404);
  await request(app)
    .delete('/api/v1/stickers/' + original.id)
    .set(auth(owner))
    .expect(204);
  await request(app)
    .get('/api/v1/stickers/' + imported.id)
    .set(auth(editor))
    .expect(200);
  await request(app)
    .delete('/api/v1/stickers/' + imported.id)
    .set(auth(editor))
    .expect(204);
});
it('edits the owned sticker document, shares its link to signed-in nonmembers, and fences private copies', async () => {
  const id = await board();
  await seed(id);
  const r = await request(app)
      .post('/api/v1/stickers')
      .set(auth(owner))
      .send({ boardId: id, ids: ['shape'], name: 'Editable sticker', shared: false })
      .expect(201),
    sticker = r.body.sticker;
  await request(app).post(`/api/v1/stickers/${sticker.id}/edit`).set(auth(editor)).expect(404);
  const editable = await request(app)
    .post(`/api/v1/stickers/${sticker.id}/edit`)
    .set(auth(owner))
    .expect(200);
  expect(editable.body.boardId).toBe(sticker.assetBoardId);
  const document = await loadBoardDocument(client.db(), sticker.assetBoardId);
  addObject(document, { id: randomUUID(), type: 'ellipse', x: 80, y: 80 });
  await persistUpdate(
    client.db(),
    sticker.assetBoardId,
    Y.encodeStateAsUpdateV2(document),
    'sticker-edit',
  );
  document.destroy();
  expect(
    (await request(app).get(`/api/v1/stickers/${sticker.id}`).set(auth(owner)).expect(200)).body
      .sticker.objects,
  ).toHaveLength(2);
  await request(app)
    .patch(`/api/v1/stickers/${sticker.id}`)
    .set(auth(owner))
    .send({ shared: true })
    .expect(200);
  await request(app).get(`/api/v1/stickers/${sticker.id}`).set(auth(outsider)).expect(200);
  await request(app)
    .post('/api/v1/stickers/import')
    .set(auth(outsider))
    .send({ stickerId: sticker.id })
    .expect(201);
  const mine = (
    await request(app).get('/api/v1/stickers').set(auth(outsider)).expect(200)
  ).body.stickers.find((s: { sourceStickerId: string }) => s.sourceStickerId === sticker.id);
  await request(app).post(`/api/v1/stickers/${mine.id}/edit`).set(auth(outsider)).expect(200);
  await request(app)
    .post('/api/v1/stickers/import')
    .set(auth(owner))
    .send({ stickerId: mine.id })
    .expect(404);
  await request(app).post(`/api/v1/stickers/${mine.id}/edit`).set(auth(owner)).expect(404);
  await request(app)
    .patch(`/api/v1/stickers/${mine.id}`)
    .set(auth(outsider))
    .send({ shared: true })
    .expect(200);
});
it('keeps round-result images independent and protected from cleanup', async () => {
  const id = await board();
  let game = await createGame(id, 'draw-together');
  game = (await action(game, owner, 'start')).body.session;
  const bytes = PNG.sync.write(new PNG({ width: 1, height: 1 }));
  const upload = await request(app)
    .post(`/api/v1/boards/${id}/images`)
    .set(auth(owner))
    .set('Content-Type', 'image/png')
    .send(bytes)
    .expect(201);
  const doc = new Y.Doc();
  addObject(doc, {
    id: 'round-image',
    type: 'image',
    imageId: upload.body.imageId,
    x: game.area.x + 40,
    y: game.area.y + 40,
    w: 70,
    h: 70,
  });
  await persistUpdate(client.db(), id, Y.encodeStateAsUpdateV2(doc), 'fixture');
  doc.destroy();
  game = (await action(game, owner, 'end')).body.session;
  const r = await request(app)
    .get(`/api/v1/game-sessions/${game.id}/results/1`)
    .set(auth(viewer))
    .expect(200);
  const imageId = r.body.objects[0].imageId;
  expect(imageId).not.toBe(upload.body.imageId);
  await request(app)
    .get(`/api/v1/game-sessions/${game.id}/results/1/images/${imageId}`)
    .set(auth(viewer))
    .expect(200);
  await request(app)
    .get(`/api/v1/game-sessions/${game.id}/results/1/images/${upload.body.imageId}`)
    .set(auth(viewer))
    .expect(404);
  await request(app)
    .get(`/api/v1/game-sessions/${game.id}/results/1`)
    .set(auth(outsider))
    .expect(403);
  const old = new Date(Date.now() - 90 * 86400000);
  await client
    .db()
    .collection('boards')
    .updateOne({ id: game.resultBoardId }, { $set: { deleted: true, deletedAt: old } });
  const cleanup = await collectUnusedImages(client.db());
  expect(cleanup.retained).toBeGreaterThan(0);
  expect(
    await client.db().collection('canvas_images').findOne({ boardId: game.resultBoardId, imageId }),
  ).toBeTruthy();
});
it('locks the whole canvas to the active player, rotates turns and pauses on disconnect', async () => {
  const id = await board();
  let game = await createGame(id, 'pass-the-doodle');
  game = (await action(game, editor, 'join')).body.session;
  game = (await action(game, owner, 'start')).body.session;
  const host = await connect(id, owner);
  let friend = await connect(id, editor);
  function drawing(x: number, y: number) {
    const d = new Y.Doc();
    addObject(d, { id: randomUUID(), type: 'pen', x, y, w: 50, h: 50, points: [0, 0, 50, 50] });
    const u = Y.encodeStateAsUpdateV2(d);
    d.destroy();
    return u;
  }
  const outside = friend.send(drawing(-200, -200));
  const denied = outside;
  await wait(() => friend.errors.includes('GAME_AREA_LOCKED'));
  expect(friend.acks.has(denied)).toBe(false);
  await wait(() => friend.ws.readyState === WebSocket.CLOSED);
  friend = await connect(id, editor);
  const accepted = host.send(drawing(game.area.x + 20, game.area.y + 20));
  await wait(() => host.acks.has(accepted));
  game = (await action(game, owner, 'pass')).body.session;
  expect(game.activeUserId).toBe(editor.id);
  const now = friend.send(drawing(game.area.x + 100, game.area.y + 50));
  await wait(() => friend.acks.has(now));
  friend.ws.close();
  await wait(() => friend.ws.readyState === WebSocket.CLOSED);
  let paused: GameSession | undefined;
  for (let i = 0; i < 40; i++) {
    paused = (
      await request(app).get(`/api/v1/game-sessions/${game.id}`).set(auth(owner)).expect(200)
    ).body.session;
    if (paused?.phase === 'paused') break;
    await new Promise((r) => setTimeout(r, 50));
  }
  expect(paused?.phase).toBe('paused');
  game = (await action(paused!, owner, 'skip')).body.session;
  expect(game.phase).toBe('revealed');
  host.ws.close();
});
it('preserves an existing viewer role through game invitations and keeps session return destinations', async () => {
  const id = await board(),
    game = await createGame(id, 'draw-together'),
    invite = await request(app)
      .post(`/api/v1/boards/${id}/game-invitations`)
      .set(auth(owner))
      .send({ sessionId: game.id, role: 'editor' })
      .expect(201),
    url = new URL(invite.body.url),
    token = url.pathname.split('/').at(-1);
  const result = await request(app)
    .post(`/api/v1/invites/${token}/accept`)
    .set(auth(viewer))
    .expect(200);
  expect(result.body.sessionId).toBe(game.id);
  expect(
    (await client.db().collection('memberships').findOne({ boardId: id, userId: viewer.id }))?.role,
  ).toBe('viewer');
  expect(safeDestination(url.pathname + url.search)).toBe(url.pathname + url.search);
  expect(safeDestination(`/board/${id}?panel=play&session=${game.id}`)).toContain('panel=play');
  expect(safeDestination('//evil.example')).toBe('/dashboard');
  const editing = `/board/${id}?editSticker=${randomUUID()}&returnBoard=${id}`;
  expect(safeDestination(editing)).toBe(editing);
  expect(safeDestination(`/board/${id}?resultRound=2`)).toBe(`/board/${id}?resultRound=2`);
  expect(safeDestination(`/board/${id}?returnBoard=https://evil.example`)).toBe('/dashboard');
  expect(safeDestination(`/board/${id}?resultRound=0`)).toBe('/dashboard');
});
it('protects moved, resized, deleted and attached geometry in reserved areas without locking the rest of a board', () => {
  const before = new Y.Doc(),
    after = new Y.Doc();
  addObject(before, { id: 'shape', type: 'rectangle', x: 150, y: 150 });
  Y.applyUpdateV2(after, Y.encodeStateAsUpdateV2(before));
  objectsMap(after).get('shape')!.set('x', 500);
  const p = {
    id: randomUUID(),
    revision: 1,
    mode: 'pass-the-doodle' as const,
    phase: 'running' as const,
    area: { x: 100, y: 100, w: 300, h: 300 },
    participants: ['a', 'b'],
    activeUserId: 'a',
    endAt: Date.now() + 30000,
  };
  expect(() => assertGameChanges(before, after, p, 'b')).toThrow();
  expect(() => assertGameChanges(before, after, p, 'a')).not.toThrow();
  before.destroy();
  after.destroy();
});
it('locks expired and paused doodle turns across the whole canvas and restores editing after completion', () => {
  const game = {
    id: randomUUID(),
    revision: 1,
    mode: 'pass-the-doodle' as const,
    phase: 'running' as const,
    area: { x: 100, y: 100, w: 300, h: 300 },
    participants: ['a', 'b'],
    activeUserId: 'a',
    endAt: Date.now() + 30000,
  };
  const before = new Y.Doc(),
    after = new Y.Doc();
  addObject(before, { id: 'outside', type: 'rectangle', x: -400, y: -400 });
  Y.applyUpdateV2(after, Y.encodeStateAsUpdateV2(before));
  objectsMap(after).get('outside')!.set('x', -500);
  expect(gameCanvasLocked(game, 'b')).toBe(true);
  expect(() => assertGameChanges(before, after, game, 'b')).toThrow();
  expect(() => assertGameChanges(before, after, game, 'a')).not.toThrow();
  expect(() => assertGameChanges(before, after, { ...game, phase: 'paused' }, 'a')).toThrow();
  expect(gameCanvasLocked({ ...game, endAt: Date.now() - 1 }, 'a')).toBe(true);
  expect(() => assertGameChanges(before, after, { ...game, phase: 'revealed' }, 'b')).not.toThrow();
  expect(() =>
    assertGameChanges(before, after, { ...game, mode: 'draw-together' }, 'outsider'),
  ).not.toThrow();
  before.destroy();
  after.destroy();
});
it('copies embedded images with independent authorization and rolls back a failed asset transfer', async () => {
  const id = await board(),
    png = new PNG({ width: 2, height: 2 });
  png.data.fill(255);
  const image = await request(app)
    .post(`/api/v1/boards/${id}/images`)
    .set(auth(owner))
    .set('Content-Type', 'image/png')
    .send(PNG.sync.write(png))
    .expect(201);
  const doc = new Y.Doc();
  addObject(doc, {
    id: 'photo',
    type: 'image',
    x: 10,
    y: 10,
    imageId: image.body.imageId,
    w: 100,
    h: 100,
  });
  await persistUpdate(client.db(), id, Y.encodeStateAsUpdateV2(doc), 'fixture');
  doc.destroy();
  await request(app)
    .patch(`/api/v1/boards/${id}`)
    .set(auth(owner))
    .send({ allowRemix: true })
    .expect(200);
  const sticker = await request(app)
    .post('/api/v1/stickers')
    .set(auth(owner))
    .send({ boardId: id, ids: ['photo'], name: 'A picture', shared: true })
    .expect(201);
  await request(app)
    .get(
      `/api/v1/stickers/${sticker.body.sticker.id}/images/${sticker.body.sticker.objects[0].imageId}`,
    )
    .set(auth(editor))
    .expect(200);
  const input = { stickerId: sticker.body.sticker.id, requestId: randomUUID(), x: 100, y: 100 },
    instance = await request(app)
      .post(`/api/v1/boards/${id}/sticker-instances`)
      .set(auth(editor))
      .send(input)
      .expect(202);
  await request(app)
    .delete(`/api/v1/stickers/${sticker.body.sticker.id}`)
    .set(auth(owner))
    .expect(204);
  await request(app)
    .get(`/api/v1/boards/${id}/images/${instance.body.objects[0].imageId}`)
    .set(auth(editor))
    .expect(200);
  // A missing source image must not leave a half-created canvas or credit.
  await client.db().collection('canvas_images').deleteMany({ boardId: id });
  const count = await client.db().collection('boards').countDocuments();
  await request(app)
    .post('/api/v1/stickers')
    .set(auth(owner))
    .send({ boardId: id, ids: ['photo'], name: 'Missing image' })
    .expect(404);
  expect(await client.db().collection('boards').countDocuments()).toBe(count);
});
it('admits four players, bounds the lobby and handles action retries and concurrent revisions', async () => {
  const id = await board();
  await client
    .db()
    .collection('memberships')
    .updateOne({ boardId: id, userId: viewer.id }, { $set: { role: 'editor' } });
  await client
    .db()
    .collection('memberships')
    .insertOne({ boardId: id, userId: outsider.id, role: 'editor' });
  let game = await createGame(id, 'draw-together');
  for (const user of [editor, viewer, outsider])
    game = (await action(game, user, 'join')).body.session;
  expect(game.participants).toHaveLength(4);
  const input = { action: 'start', revision: game.revision, requestId: randomUUID() },
    url = `/api/v1/game-sessions/${game.id}/actions`,
    first = await request(app).post(url).set(auth(owner)).send(input).expect(200),
    again = await request(app).post(url).set(auth(owner)).send(input).expect(200);
  expect(first.body.session.revision).toBe(again.body.session.revision);
  await request(app)
    .post(url)
    .set(auth(owner))
    .send({ ...input, action: 'end' })
    .expect(409);
  await action(game, owner, 'start', 409);
  game = first.body.session;
  const peers = await Promise.all([owner, editor, viewer, outsider].map((u) => connect(id, u)));
  const ids = peers.map((p, i) => {
    const doc = new Y.Doc();
    addObject(doc, {
      id: `brush-${i}`,
      type: 'pen',
      x: game.area.x + 30 + i * 100,
      y: game.area.y + 100,
      w: 60,
      h: 40,
      points: [0, 0, 20, 30, 60, 40],
      brush: { v: 1, kind: (['chalk', 'neon', 'rainbow', 'pixel'] as const)[i] },
    });
    const n = p.send(Y.encodeStateAsUpdateV2(doc));
    doc.destroy();
    return n;
  });
  await wait(() => peers.every((p, i) => p.acks.has(ids[i]) && readObjects(p.doc).length === 4));
  for (const p of peers) p.ws.close();
  game = (await action(game, owner, 'pause')).body.session;
  expect(game.phase).toBe('paused');
  game = (await action(game, owner, 'resume')).body.session;
  await client
    .db()
    .collection('game_sessions')
    .updateOne({ id: game.id }, { $set: { endAt: Date.now() - 100 } });
  const result = await request(app)
    .get(`/api/v1/game-sessions/${game.id}`)
    .set(auth(owner))
    .expect(200);
  expect(result.body.session.phase).toBe('ended');
});
it('rejects revoked private writers and malformed or oversized binary draft data', async () => {
  const id = await board();
  let game = await createGame(id);
  game = (await action(game, editor, 'join')).body.session;
  game = (await action(game, owner, 'start')).body.session;
  await request(app)
    .post(`/api/v1/game-sessions/${game.id}/draft`)
    .set(auth(editor))
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from([1, 2, 3]))
    .expect(400);
  await request(app)
    .post(`/api/v1/game-sessions/${game.id}/draft`)
    .set(auth(editor))
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.alloc(1_100_000))
    .expect(413);
  await client
    .db()
    .collection('memberships')
    .updateOne({ boardId: id, userId: editor.id }, { $set: { role: 'viewer' } });
  await request(app)
    .post(`/api/v1/game-sessions/${game.id}/draft`)
    .set(auth(editor))
    .send({ state: Buffer.from(Y.encodeStateAsUpdateV2(new Y.Doc())).toString('base64') })
    .expect(409);
});
it('rechecks access before returning an idempotent game action', async () => {
  const id = await board(),
    game = await createGame(id, 'draw-together'),
    input = { action: 'start', revision: game.revision, requestId: randomUUID() },
    url = `/api/v1/game-sessions/${game.id}/actions`;
  await request(app).post(url).set(auth(owner)).send(input).expect(200);
  await client.db().collection('memberships').deleteOne({ boardId: id, userId: owner.id });
  await request(app).post(url).set(auth(owner)).send(input).expect(403);
});
