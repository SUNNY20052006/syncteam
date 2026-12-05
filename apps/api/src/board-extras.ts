import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import type { Db } from 'mongodb';
import { z } from 'zod';
import {
  accessToken,
  hash,
  HttpError,
  membership,
  secretToken,
  transaction,
  type Identity,
} from '@syncteam/server';
import { asyncRoute as route } from './http.js';
const day = 86_400_000;

export function guestRoutes(
  db: Db,
  config: { origin: string; production: boolean },
  limit: RequestHandler,
) {
  const router = Router();
  const sessions = db.collection('guest_sessions');
  const cookie = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: config.production,
    path: '/api/v1/guest',
  };
  const tokenShape = z.string().regex(/^[\w-]{43}$/);
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next(
      req.headers.origin === config.origin
        ? undefined
        : new HttpError(403, 'ORIGIN_DENIED', 'Use the configured SyncTeam address.'),
    );
  });
  router.post(
    '/join',
    limit,
    route(async (req, res) => {
      const { token, displayName } = z
        .object({ token: tokenShape, displayName: z.string().trim().min(1).max(60) })
        .parse(req.body);
      const invite = await db.collection('guest_invites').findOneAndUpdate(
        {
          tokenHash: hash(token),
          expiresAt: { $gt: new Date() },
          $expr: { $lt: ['$usedCount', '$maxUses'] },
        },
        { $inc: { usedCount: 1 } },
        { returnDocument: 'after' },
      );
      if (
        !invite ||
        !(await db.collection('boards').findOne({ id: invite.boardId, deleted: { $ne: true } }))
      )
        throw new HttpError(
          404,
          'GUEST_LINK_EXPIRED',
          'This guest link is unavailable or has expired.',
        );
      const user: Identity = {
        id: `guest:${randomUUID()}`,
        displayName,
        avatarColor: '#4c7b98',
        guestBoardId: invite.boardId,
      };
      const raw = secretToken();
      const expiresAt = new Date(Math.min(Date.now() + day, invite.expiresAt.getTime()));
      await sessions.insertOne({
        tokenHash: hash(raw),
        boardId: invite.boardId,
        userId: user.id,
        user,
        role: 'viewer',
        expiresAt,
      });
      res.cookie('syncteam_guest', raw, { ...cookie, expires: expiresAt });
      res.status(201).json({ user, accessToken: accessToken(user) });
    }),
  );
  router.post(
    '/refresh',
    limit,
    route(async (req, res) => {
      const raw = tokenShape.safeParse(req.cookies.syncteam_guest);
      const boardId = z.uuid().parse(req.body.boardId);
      const session =
        raw.success &&
        (await sessions.findOne({
          tokenHash: hash(raw.data),
          boardId,
          expiresAt: { $gt: new Date() },
        }));
      if (!session)
        throw new HttpError(401, 'GUEST_SESSION_EXPIRED', 'Open the guest link to join again.');
      await membership(db, boardId, session.userId);
      res.json({ user: session.user, accessToken: accessToken(session.user) });
    }),
  );
  return router;
}

export function boardExtras(db: Db, origin: string) {
  const router = Router();
  router.post(
    '/boards/:id/guest-links',
    route(async (req, res) => {
      if ((await membership(db, req.params.id, req.user.id)).role !== 'owner')
        throw new HttpError(403, 'OWNER_REQUIRED', 'Only the board owner can create a guest link.');
      const token = secretToken();
      await db.collection('guest_invites').insertOne({
        tokenHash: hash(token),
        boardId: req.params.id,
        expiresAt: new Date(Date.now() + 7 * day),
        maxUses: 20,
        usedCount: 0,
      });
      const url = new URL('/guest', origin);
      url.hash = token;
      res.status(201).json({ url: url.href });
    }),
  );

  router.post(
    '/workspaces',
    route(async (req, res) => {
      const name = z.string().trim().min(1).max(80).parse(req.body.name);
      const workspace = { id: randomUUID(), name, ownerId: req.user.id };
      await db.collection('workspaces').insertOne({ ...workspace });
      res.status(201).json({ workspace });
    }),
  );
  router.get(
    '/workspaces',
    route(async (req, res) => {
      const boardIds = await db
        .collection('memberships')
        .distinct('boardId', { userId: req.user.id });
      const workspaceIds = await db.collection('boards').distinct('workspaceId', {
        id: { $in: boardIds },
        deleted: { $ne: true },
        workspaceId: { $type: 'string' },
      });
      const workspaces = await db
        .collection('workspaces')
        .find({ $or: [{ ownerId: req.user.id }, { id: { $in: workspaceIds } }] })
        .project({ _id: 0 })
        .sort({ name: 1 })
        .toArray();
      res.json({ workspaces });
    }),
  );

  const comments = db.collection('board_comments');
  router.get(
    '/boards/:id/comments',
    route(async (req, res) => {
      await membership(db, req.params.id, req.user.id);
      res.json({
        comments: await comments
          .find({ boardId: req.params.id, deleted: { $ne: true } })
          .project({ _id: 0, boardId: 0 })
          .sort({ createdAt: 1 })
          .limit(500)
          .toArray(),
      });
    }),
  );
  router.post(
    '/boards/:id/comments',
    route(async (req, res) => {
      await membership(db, req.params.id, req.user.id, true);
      const { x, y, text, id } = z
        .object({
          x: z.number().min(-1e7).max(1e7),
          y: z.number().min(-1e7).max(1e7),
          text: z.string().trim().min(1).max(1000),
          id: z.uuid().optional(),
        })
        .parse(req.body);
      const comment = {
        id: id ?? randomUUID(),
        x,
        y,
        text,
        author: req.user.displayName,
        userId: req.user.id,
        createdAt: new Date(),
      };
      const stored = await transaction(db, async (session) => {
        const board = await db
          .collection('boards')
          .updateOne(
            { id: req.params.id, deleted: { $ne: true }, archived: { $ne: true } },
            { $inc: { commentFence: 1 } },
            { session },
          );
        if (!board.matchedCount) throw new HttpError(403, 'READ_ONLY', 'This canvas is read-only.');
        const previous = await comments.findOne(
          { boardId: req.params.id, id: comment.id },
          { session },
        );
        if (previous) {
          if (
            previous.deleted ||
            previous.userId !== req.user.id ||
            previous.text !== text ||
            previous.x !== x ||
            previous.y !== y
          )
            throw new HttpError(
              409,
              'COMMENT_CONFLICT',
              'This comment was removed or its ID is already in use.',
            );
          const { _id: _mongo, boardId: _board, ...existing } = previous;
          return existing;
        }
        if (
          (await comments.countDocuments(
            { boardId: req.params.id, deleted: { $ne: true } },
            { limit: 500, session },
          )) >= 500
        )
          throw new HttpError(409, 'COMMENT_LIMIT', 'This canvas has reached its comment limit.');
        await comments.insertOne({ boardId: req.params.id, ...comment }, { session });
        return comment;
      });
      res.status(201).json({ comment: stored });
    }),
  );
  router.delete(
    '/boards/:id/comments/:commentId',
    route(async (req, res) => {
      const { role } = await membership(db, req.params.id, req.user.id, true);
      const removed = await transaction(db, async (session) => {
        const board = await db
          .collection('boards')
          .updateOne(
            { id: req.params.id, deleted: { $ne: true }, archived: { $ne: true } },
            { $inc: { commentFence: 1 } },
            { session },
          );
        if (!board.matchedCount) throw new HttpError(403, 'READ_ONLY', 'This canvas is read-only.');
        const result = await comments.updateOne(
          {
            boardId: req.params.id,
            id: req.params.commentId,
            ...(role === 'owner' ? {} : { userId: req.user.id }),
          },
          { $set: { deleted: true, deletedAt: new Date() } },
          { session },
        );
        if (!result.matchedCount)
          throw new HttpError(404, 'COMMENT_NOT_FOUND', 'Comment not found.');
        return result;
      });
      if (!removed.matchedCount)
        throw new HttpError(404, 'COMMENT_NOT_FOUND', 'Comment not found.');
      res.status(204).end();
    }),
  );
  return router;
}
