import { randomUUID } from 'node:crypto';
import { Router, raw } from 'express';
import { Binary, type Db, type ClientSession } from 'mongodb';
import * as Y from 'yjs';
import { z } from 'zod';
import {
  GAME_MODES,
  randomGamePrompt,
  addObject,
  readObjects,
  validateDocument,
  boardBounds,
  readSnapshotObjects,
  type GameResult,
  type GamePolicy,
  type GameSession,
} from '@syncteam/shared';
import {
  HttpError,
  membership,
  transaction,
  loadBoardDocument,
  secretToken,
  hash,
  presenceCollection,
  pauseDoodle,
} from '@syncteam/server';
import { asyncRoute as route } from './http';
import { insertNewCanvas, type Assets } from './creations';
import { resultStore, resultMetadata } from './game-results';

type Record = Omit<GameSession, 'serverNow'> & { _id: string };
type Draft = {
  _id: string;
  sessionId: string;
  boardId: string;
  userId: string;
  state: Binary;
  version: number;
};
const fail = (message: string) => new HttpError(409, 'ROUND_CHANGED', message);
const policy = (r: Record): GamePolicy => ({
  id: r.id,
  revision: r.revision,
  mode: r.mode,
  phase: r.phase,
  area: r.area,
  participants: r.participants,
  activeUserId: r.activeUserId,
  endAt: r.endAt,
});
export function gameRoutes(db: Db, origin: string, assets: Assets) {
  const archive = resultStore(db, assets);
  const router = Router(),
    sessions = db.collection<Record>('game_sessions'),
    drafts = db.collection<Draft>('game_drafts'),
    actions = db.collection<{ _id: string; userId: string; fingerprint: string; result: Record }>(
      'game_actions',
    );
  async function reveal(game: Record, session?: ClientSession) {
    // Draft writes touch this same session row: reveal and save serialize.
    game.phase = 'revealed';
    delete game.endAt;
    const output = new Y.Doc();
    try {
      for (const [i, userId] of game.participants.entries()) {
        addObject(output, {
          id: randomUUID(),
          type: 'text',
          x: (i % 2) * 700 + 60,
          y: Math.floor(i / 2) * 600 + 40,
          w: 560,
          h: 50,
          text: game.names[userId],
          fontSize: 28,
        });
        const draft = await drafts.findOne(
          { _id: JSON.stringify([game.id, game.round, userId]) },
          { session },
        );
        if (!draft) continue;
        const privateDoc = new Y.Doc();
        try {
          Y.applyUpdateV2(privateDoc, draft.state.buffer);
          const originals = readObjects(privateDoc),
            ids = new Map(originals.map((o) => [o.id, randomUUID()])),
            groups = new Map(
              originals.filter((o) => o.groupId).map((o) => [o.groupId!, randomUUID()]),
            );
          for (const original of originals) {
            let o = original;
            if (o.type === 'pen' && o.points.length >= 2) {
              let left = Infinity,
                top = Infinity,
                right = -Infinity,
                bottom = -Infinity;
              for (let j = 0; j < o.points.length; j += 2) {
                left = Math.min(left, o.points[j]);
                right = Math.max(right, o.points[j]);
                top = Math.min(top, o.points[j + 1]);
                bottom = Math.max(bottom, o.points[j + 1]);
              }
              o = {
                ...o,
                x: o.x + left,
                y: o.y + top,
                w: right - left,
                h: bottom - top,
                points: o.points.map((p, j) => p - (j % 2 ? top : left)),
              };
            }
            addObject(output, {
              ...o,
              id: ids.get(o.id)!,
              fromId: ids.get(o.fromId ?? ''),
              toId: ids.get(o.toId ?? ''),
              groupId: groups.get(o.groupId ?? ''),
              x: o.x + (i % 2) * 700 + 60,
              y: o.y + Math.floor(i / 2) * 600 + 100,
            });
          }
        } finally {
          privateDoc.destroy();
        }
      }
      const result = await insertNewCanvas(
        db,
        { id: game.hostId, displayName: game.names[game.hostId], avatarColor: '#7edcb5' },
        `${game.prompt} — reveal`.slice(0, 120),
        readObjects(output),
        session,
        {
          gameResultId: JSON.stringify([game.id, game.round]),
          memberCopies: game.participants.map((userId) => ({ userId, role: 'editor' })),
          credits: game.participants.map((id) => ({
            id: randomUUID(),
            kind: 'secret-reveal',
            creatorId: id,
            creatorName: game.names[id],
            name: game.prompt,
          })),
        },
      );
      game.resultBoardId = result.id;
    } finally {
      output.destroy();
    }
  }
  async function access(id: string, userId: string, session?: ClientSession) {
    const game = await sessions.findOne({ _id: z.uuid().parse(id) }, { session });
    if (!game) throw new HttpError(404, 'GAME_NOT_FOUND', 'This round is no longer available.');
    const member = await membership(db, game.boardId, userId);
    if (member.board.archived) throw new HttpError(409, 'ARCHIVED', 'Restore the canvas to play.');
    return { game, member };
  }
  async function save(
    game: Record,
    previous: number,
    session?: ClientSession,
    reason: GameResult['reason'] = 'timer',
  ) {
    if (['ended', 'revealed'].includes(game.phase)) await archive.capture(game, reason, session);
    game.revision = previous + 1;
    if (
      !(await sessions.replaceOne({ _id: game.id, revision: previous }, game, { session }))
        .matchedCount
    )
      throw fail('Another player changed this round. Refresh and try again.');
    const board = await db.collection('boards').updateOne(
      {
        id: game.boardId,
        deleted: { $ne: true },
        archived: { $ne: true },
        'gamePolicy.id': game.id,
      },
      { $set: { gamePolicy: policy(game) }, $inc: { playfulFence: 1 } },
      { session },
    );
    if (!board.matchedCount) throw fail('A different round is now active on this canvas.');
  }
  function nextTurn(game: Record) {
    game.turn++;
    if (game.turn >= game.participants.length * (game.turnsPerPlayer ?? 1)) {
      game.phase = 'revealed';
      delete game.endAt;
      delete game.activeUserId;
    } else {
      game.phase = 'running';
      game.activeUserId = game.participants[game.turn % game.participants.length];
      game.endAt = Date.now() + game.duration * 1000;
      game.remaining = game.duration * 1000;
    }
  }
  router.post(
    '/boards/:id/game-sessions',
    route(async (req, res) => {
      const body = z
        .object({
          mode: z.enum(GAME_MODES),
          prompt: z.string().trim().min(1).max(240).optional(),
          duration: z.number().int().min(10).max(600).optional(),
          turnsPerPlayer: z.number().int().min(1).max(10).optional(),
        })
        .strict()
        .parse(req.body);
      await membership(db, req.params.id, req.user.id, true);
      const doc = await loadBoardDocument(db, req.params.id);
      let bounds;
      try {
        bounds = boardBounds(readObjects(doc));
      } finally {
        doc.destroy();
      }
      const duration = body.duration ?? (body.mode === 'pass-the-doodle' ? 30 : 120),
        id = randomUUID();
      const game: Record = {
        _id: id,
        id,
        v: 1,
        revision: 1,
        boardId: req.params.id,
        hostId: req.user.id,
        mode: body.mode,
        prompt: body.prompt ?? randomGamePrompt(),
        duration,
        remaining: duration * 1000,
        round: 1,
        phase: 'lobby',
        area: { x: Math.max(40, bounds.x + bounds.w + 160), y: 40, w: 1000, h: 700 },
        participants: [req.user.id],
        names: { [req.user.id]: req.user.displayName },
        ready: [],
        turn: 0,
        ...(body.mode === 'pass-the-doodle' ? { turnsPerPlayer: body.turnsPerPlayer ?? 1 } : {}),
      };
      await transaction(db, async (session) => {
        const member = await db
          .collection('memberships')
          .findOne(
            { boardId: game.boardId, userId: req.user.id, role: { $in: ['owner', 'editor'] } },
            { session },
          );
        if (!member) throw new HttpError(403, 'READ_ONLY', 'Editing access is required to host.');
        await db
          .collection('memberships')
          .updateOne({ _id: member._id }, { $inc: { gameFence: 1 } }, { session });
        const board = await db.collection('boards').updateOne(
          {
            id: game.boardId,
            deleted: { $ne: true },
            archived: { $ne: true },
            $or: [
              { gamePolicy: { $exists: false } },
              { 'gamePolicy.phase': { $in: ['ended', 'revealed'] } },
            ],
          },
          { $set: { gamePolicy: policy(game) }, $inc: { playfulFence: 1 } },
          { session },
        );
        if (!board.matchedCount) throw fail('Finish the current round before starting a new one.');
        await sessions.insertOne(game, { session });
      });
      res.status(201).json({ session: { ...game, serverNow: Date.now() } });
    }),
  );
  router.get(
    '/boards/:id/game-results',
    route(async (req, res) => {
      await membership(db, req.params.id, req.user.id);
      const cursor =
        req.query.before === undefined
          ? undefined
          : z.string().max(100).parse(req.query.before).split('|');
      const before = cursor
        ? { date: new Date(z.iso.datetime().parse(cursor[0])), id: z.uuid().parse(cursor[1]) }
        : undefined;
      const records = await archive.results
        .find({
          boardId: req.params.id,
          $and: [
            { $or: [{ mode: { $ne: 'secret-reveal' } }, { participants: req.user.id }] },
            ...(before
              ? [
                  {
                    $or: [
                      { completedAt: { $lt: before.date } },
                      { completedAt: before.date, id: { $lt: before.id } },
                    ],
                  },
                ]
              : []),
          ],
        })
        .sort({ completedAt: -1, id: -1 })
        .limit(40)
        .project<Parameters<typeof resultMetadata>[0]>({ state: 0, imageIds: 0 })
        .toArray();
      res.set('Cache-Control', 'no-store').json({
        results: records.map(resultMetadata),
        before:
          records.length === 40
            ? records.at(-1)!.completedAt.toISOString() + '|' + records.at(-1)!.id
            : null,
      });
    }),
  );
  async function readResult(id: string, round: unknown, userId: string) {
    const game = await sessions.findOne({ _id: z.uuid().parse(id) });
    if (!game) throw new HttpError(404, 'GAME_NOT_FOUND', 'This round is no longer available.');
    await membership(db, game.boardId, userId);
    const requestedRound = z.coerce.number().int().min(1).parse(round),
      key = JSON.stringify([game.id, requestedRound]);
    let result = await archive.results.findOne({ _id: key });
    if (
      !result &&
      game.mode === 'secret-reveal' &&
      game.phase === 'revealed' &&
      game.round === requestedRound &&
      game.resultBoardId &&
      game.participants.includes(userId) &&
      (await db
        .collection('boards')
        .findOne({ id: game.resultBoardId, deleted: { $ne: true } }, { projection: { _id: 1 } }))
    ) {
      // Preserve an older saved reveal when opening it for the first time.
      // Earlier rounds without a saved artifact are never reconstructed.
      await transaction(db, (session) => archive.capture(game, 'saved', session));
      result = await archive.results.findOne({ _id: key });
    }
    if (!result)
      throw new HttpError(
        404,
        'RESULT_NOT_FOUND',
        'A saved result is not available for this round.',
      );
    if (result.mode === 'secret-reveal' && !result.participants.includes(userId))
      throw new HttpError(403, 'PRIVATE_RESULT', 'This reveal is only available to its players.');
    return result;
  }
  router.get(
    '/game-sessions/:id/results/:round',
    route(async (req, res) => {
      const r = await readResult(req.params.id, req.params.round, req.user.id);
      res.set('Cache-Control', 'no-store').json({
        result: resultMetadata(r),
        objects: readSnapshotObjects(new Uint8Array(r.state.buffer)),
      });
    }),
  );
  router.get(
    '/game-sessions/:id/results/:round/images/:imageId',
    route(async (req, res) => {
      const r = await readResult(req.params.id, req.params.round, req.user.id),
        id = z.uuid().parse(req.params.imageId);
      if (!r.imageIds.includes(id))
        throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image is not part of this result.');
      res
        .type('png')
        .set('Cache-Control', 'private, no-store')
        .send(await assets.get(r.resultBoardId, id));
    }),
  );
  router.get(
    '/game-sessions/:id',
    route(async (req, res) => {
      let { game } = await access(req.params.id, req.user.id);
      if (
        game.mode === 'pass-the-doodle' &&
        game.phase === 'running' &&
        game.activeUserId &&
        Date.now() > game.endAt! - game.duration * 1000 + 2000
      ) {
        const online = await presenceCollection(db).findOne(
          {
            boardId: game.boardId,
            userId: game.activeUserId,
            $expr: { $gt: ['$expiresAt', '$$NOW'] },
          },
          { projection: { _id: 1 } },
        );
        if (!online) {
          await pauseDoodle(db, game.boardId, game.activeUserId);
          game = (await sessions.findOne({ _id: game.id }))!;
        }
      }
      if (game.phase === 'running' && game.endAt! <= Date.now()) {
        await transaction(db, async (session) => {
          const current = await sessions.findOne({ _id: game.id }, { session });
          if (!current) return;
          if (current.phase !== 'running' || current.endAt! > Date.now()) {
            game = current;
            return;
          }
          const revision = current.revision;
          if (current.mode === 'secret-reveal') await reveal(current, session);
          else if (current.mode === 'pass-the-doodle') nextTurn(current);
          else {
            current.phase = 'ended';
            delete current.endAt;
          }
          await save(current, revision, session);
          game = current;
        });
      }
      res.set('Cache-Control', 'no-store').json({ session: { ...game, serverNow: Date.now() } });
    }),
  );
  router.post(
    '/game-sessions/:id/actions',
    route(async (req, res) => {
      const input = z
        .object({
          action: z.enum([
            'join',
            'start',
            'ready',
            'pause',
            'resume',
            'pass',
            'skip',
            'reveal',
            'end',
            'new-round',
            'order',
            'prompt',
          ]),
          revision: z.number().int().min(1),
          requestId: z.uuid(),
          players: z.array(z.uuid()).min(1).max(4).optional(),
          prompt: z.string().trim().min(1).max(240).optional(),
        })
        .strict()
        .parse(req.body);
      const result = await transaction(db, async (session) => {
        const { game, member } = await access(req.params.id, req.user.id, session),
          revision = game.revision;
        const fingerprint = JSON.stringify({ id: req.params.id, ...input }),
          old = await actions.findOne({ _id: input.requestId }, { session });
        if (old) {
          if (old.userId !== req.user.id || old.fingerprint !== fingerprint)
            throw fail('This action ID has already been used.');
          return old.result;
        }
        if (revision !== input.revision)
          throw new HttpError(
            409,
            'ROUND_REVISION',
            'Another player changed the round. Try the action again.',
          );
        const editor = await db
          .collection('memberships')
          .findOne(
            { boardId: game.boardId, userId: req.user.id, role: { $in: ['owner', 'editor'] } },
            { session },
          );
        if (!editor || member.role === 'viewer')
          throw new HttpError(
            403,
            'READ_ONLY',
            'Spectators can watch; editing access is required to play.',
          );
        await db
          .collection('memberships')
          .updateOne({ _id: editor._id }, { $inc: { gameFence: 1 } }, { session });
        if (
          !['join', 'ready', 'pass', 'prompt'].includes(input.action) &&
          game.hostId !== req.user.id
        )
          throw new HttpError(403, 'HOST_REQUIRED', 'Only the host can do this.');
        switch (input.action) {
          case 'join':
            if (
              game.phase !== 'lobby' &&
              !(
                game.phase === 'running' &&
                game.mode !== 'pass-the-doodle' &&
                game.endAt! > Date.now()
              )
            )
              throw fail('Join Pass the Doodle before it starts, or join the next round.');
            if (!game.participants.includes(req.user.id)) {
              if (game.participants.length >= 4) throw fail('This game has four players already.');
              game.participants.push(req.user.id);
              game.names[req.user.id] = req.user.displayName;
            }
            break;
          case 'prompt':
            if (game.phase !== 'lobby' || !game.participants.includes(req.user.id))
              throw fail('Joined players can choose the prompt before the round starts.');
            game.prompt = input.prompt ?? randomGamePrompt(game.prompt);
            break;
          case 'order':
            if (
              game.phase !== 'lobby' ||
              !input.players ||
              new Set(input.players).size !== game.participants.length ||
              input.players.some((id) => !game.participants.includes(id))
            )
              throw fail('Choose each joined player once.');
            game.participants = input.players;
            break;
          case 'start':
            if (game.phase !== 'lobby') throw fail('This round has already started.');
            game.phase = 'running';
            game.turn = 0;
            game.endAt = Date.now() + game.duration * 1000;
            if (game.mode === 'pass-the-doodle') game.activeUserId = game.participants[0];
            break;
          case 'ready':
            if (
              game.mode !== 'secret-reveal' ||
              game.phase !== 'running' ||
              !game.participants.includes(req.user.id)
            )
              throw fail('Only a player in this secret round can mark Ready.');
            if (!game.ready.includes(req.user.id)) game.ready.push(req.user.id);
            break;
          case 'pause':
            if (game.phase !== 'running' || game.mode === 'secret-reveal')
              throw fail('This round cannot be paused.');
            game.remaining = Math.max(0, game.endAt! - Date.now());
            game.phase = 'paused';
            delete game.endAt;
            break;
          case 'resume':
            if (game.phase !== 'paused') throw fail('This round is not paused.');
            game.phase = 'running';
            game.endAt = Date.now() + Math.max(1000, game.remaining);
            break;
          case 'pass':
            if (
              game.mode !== 'pass-the-doodle' ||
              game.phase !== 'running' ||
              game.activeUserId !== req.user.id
            )
              throw fail('It is not your turn.');
            nextTurn(game);
            break;
          case 'skip':
            if (game.mode !== 'pass-the-doodle' || !['running', 'paused'].includes(game.phase))
              throw fail('No turn to skip.');
            nextTurn(game);
            break;
          case 'reveal': {
            if (
              game.mode !== 'secret-reveal' ||
              game.phase !== 'running' ||
              game.endAt! > Date.now()
            )
              throw fail('The drawings stay private until the timer ends.');
            await reveal(game, session);
            break;
          }
          case 'end':
            if (game.phase === 'lobby') throw fail('Start the round before ending it.');
            if (!['ended', 'revealed'].includes(game.phase)) {
              if (game.mode === 'secret-reveal') await reveal(game, session);
              else {
                game.phase = 'ended';
                delete game.endAt;
                delete game.activeUserId;
              }
            }
            break;
          case 'new-round':
            if (!['ended', 'revealed'].includes(game.phase)) throw fail('Finish this round first.');
            game.round++;
            game.area = { ...game.area, y: game.area.y + game.area.h + 160 };
            game.phase = 'lobby';
            game.ready = [];
            game.turn = 0;
            game.remaining = game.duration * 1000;
            if (game.mode === 'draw-together') game.prompt = randomGamePrompt(game.prompt);
            delete game.endAt;
            delete game.resultBoardId;
            delete game.activeUserId;
            break;
        }
        await save(
          game,
          revision,
          session,
          input.action === 'end'
            ? 'host'
            : input.action === 'pass' || input.action === 'skip'
              ? 'turns'
              : 'timer',
        );
        await actions.insertOne(
          { _id: input.requestId, userId: req.user.id, fingerprint, result: game },
          { session },
        );
        return game;
      });
      res.json({ session: { ...result, serverNow: Date.now() } });
    }),
  );
  router.get(
    '/game-sessions/:id/draft',
    route(async (req, res) => {
      const { game } = await access(req.params.id, req.user.id);
      if (game.mode !== 'secret-reveal' || !game.participants.includes(req.user.id))
        throw new HttpError(403, 'PRIVATE_DRAFT', 'Only your own private draft can be read.');
      const draft = await drafts.findOne({
        _id: JSON.stringify([game.id, game.round, req.user.id]),
      });
      res.set('Cache-Control', 'no-store').json({
        state: draft ? Buffer.from(draft.state.buffer).toString('base64') : null,
        version: draft?.version ?? 0,
      });
    }),
  );
  router.post(
    '/game-sessions/:id/draft',
    raw({ type: 'application/octet-stream', limit: '1mb' }),
    route(async (req, res) => {
      const bytes = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(
            z
              .object({ state: z.string().max(1_400_000) })
              .strict()
              .parse(req.body).state,
            'base64',
          );
      const version = await transaction(db, async (session) => {
        const { game } = await access(req.params.id, req.user.id, session);
        const editor = await db
          .collection('memberships')
          .findOne(
            { boardId: game.boardId, userId: req.user.id, role: { $in: ['owner', 'editor'] } },
            { session },
          );
        if (
          !editor ||
          game.mode !== 'secret-reveal' ||
          game.phase !== 'running' ||
          game.endAt! <= Date.now() ||
          !game.participants.includes(req.user.id) ||
          game.ready.includes(req.user.id)
        )
          throw fail('This private round is closed for drawing.');
        await db
          .collection('memberships')
          .updateOne({ _id: editor._id }, { $inc: { gameFence: 1 } }, { session });
        const id = JSON.stringify([game.id, game.round, req.user.id]),
          previous = await drafts.findOne({ _id: id }, { session }),
          doc = new Y.Doc();
        try {
          if (previous) Y.applyUpdateV2(doc, previous.state.buffer);
          try {
            Y.applyUpdateV2(doc, bytes);
            validateDocument(doc);
          } catch {
            throw new HttpError(
              400,
              'PRIVATE_DRAWING',
              'The private drawing contains unsupported data.',
            );
          }
          const objects = readObjects(doc);
          if (
            objects.length > 1000 ||
            objects.some(
              (o) =>
                o.type === 'image' ||
                Math.min(o.x, o.x + o.w) < 0 ||
                Math.min(o.y, o.y + o.h) < 0 ||
                Math.max(o.x, o.x + o.w) > 600 ||
                Math.max(o.y, o.y + o.h) > 440 ||
                [o.fromId, o.toId].some((id) => id && !objects.some((n) => n.id === id)) ||
                (o.type === 'pen' &&
                  o.points.some(
                    (p, i) =>
                      p + (i % 2 ? o.y : o.x) < 0 || p + (i % 2 ? o.y : o.x) > (i % 2 ? 440 : 600),
                  )),
            )
          )
            throw new HttpError(
              400,
              'PRIVATE_DRAWING',
              'Keep your drawing inside the private area. Images are unavailable in secret rounds.',
            );
          const encoded = Y.encodeStateAsUpdateV2(doc);
          if (encoded.length > 1_000_000)
            throw new HttpError(413, 'DRAFT_LIMIT', 'This private drawing is full.');
          await sessions.updateOne(
            { _id: game.id, revision: game.revision },
            { $inc: { draftFence: 1 } },
            { session },
          );
          const version = (previous?.version ?? 0) + 1;
          await drafts.replaceOne(
            { _id: id },
            {
              sessionId: game.id,
              boardId: game.boardId,
              userId: req.user.id,
              state: new Binary(Buffer.from(encoded)),
              version,
            },
            { upsert: true, session },
          );
          return version;
        } finally {
          doc.destroy();
        }
      });
      res.json({ saved: true, version });
    }),
  );
  router.post(
    '/boards/:id/game-invitations',
    route(async (req, res) => {
      const body = z
        .object({ sessionId: z.uuid(), role: z.enum(['editor', 'viewer']).default('editor') })
        .strict()
        .parse(req.body);
      const member = await membership(db, req.params.id, req.user.id);
      if (member.role !== 'owner')
        throw new HttpError(403, 'OWNER_REQUIRED', 'The canvas owner can invite new people.');
      const { game } = await access(body.sessionId, req.user.id);
      if (game.boardId !== req.params.id)
        throw new HttpError(400, 'WRONG_CANVAS', 'The round belongs to another canvas.');
      const token = secretToken();
      await db.collection('invites').insertOne({
        boardId: game.boardId,
        tokenHash: hash(token),
        role: body.role,
        sessionId: game.id,
        createdBy: req.user.id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
        usedCount: 0,
        maxUses: 20,
      });
      res.status(201).json({
        url: `${origin}/invite/${token}?session=${game.id}`,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      });
    }),
  );
  return router;
}
