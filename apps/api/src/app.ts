import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import bcrypt from 'bcryptjs';
import { z, ZodError } from 'zod';
import { randomUUID } from 'node:crypto';
import type { Db } from 'mongodb';
import {
  accessToken,
  hash,
  HttpError,
  logger,
  membership,
  secretToken,
  settings,
  verifyToken,
  type Identity,
} from '@syncteam/server';
import { Registry, collectDefaultMetrics } from 'prom-client';
import { openapi } from './openapi.js';
import { registerInvitations } from './invitations.js';
type Authed = Request & { user: Identity };
const colors = ['#7c5cdb', '#2d9a8d', '#d1804b', '#527ad3', '#c15a93'];
const credentials = z.object({
  email: z
    .string()
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(10).max(72),
});
const boardSchema = z.object({ title: z.string().trim().min(1).max(120) });
const asyncRoute =
  (fn: (req: any, res: Response) => Promise<any>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
export function createApp(db: Db) {
  const app = express();
  const config = settings();
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    helmet(),
    cors({ origin: config.origin, credentials: true }),
    express.json({ limit: '32kb' }),
    cookieParser(),
  );
  app.use(
    pinoHttp({
      logger,
      genReqId: () => randomUUID(),
      autoLogging: process.env.NODE_ENV !== 'test',
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use((req, _res, next) => {
    if (req.headers.origin && req.headers.origin !== config.origin)
      return next(new HttpError(403, 'ORIGIN_DENIED', 'Origin is not allowed.'));
    next();
  });
  app.get('/healthz', (_req, res) => res.json({ status: 'ok', service: 'api' }));
  app.get('/api/v1/openapi.json', (_req, res) => res.json(openapi));
  app.get(
    '/readyz',
    asyncRoute(async (_req, res) => {
      await db.command({ ping: 1 });
      res.json({ status: 'ready' });
    }),
  );
  app.get(
    '/metrics',
    asyncRoute(async (_req, res) => {
      res.type(registry.contentType).send(await registry.metrics());
    }),
  );
  const authLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 50,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' } },
  });
  const cookie = {
    httpOnly: true,
    secure: config.production,
    sameSite: 'strict' as const,
    path: '/api/v1/auth',
    maxAge: 30 * 86400000,
  };
  const clearCookie = {
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite,
    path: cookie.path,
  };
  async function session(user: Identity, res: Response, family = randomUUID()) {
    await db
      .collection('refresh_families')
      .updateOne(
        { family },
        { $setOnInsert: { revoked: false, expiresAt: new Date(Date.now() + cookie.maxAge) } },
        { upsert: true },
      );
    if ((await db.collection('refresh_families').findOne({ family }))?.revoked)
      throw new HttpError(401, 'SESSION_EXPIRED', 'Please sign in again.');
    const refresh = secretToken();
    await db.collection('refresh_tokens').insertOne({
      tokenHash: hash(refresh),
      userId: user.id,
      family,
      expiresAt: new Date(Date.now() + cookie.maxAge),
      revokedAt: null,
    });
    res.cookie('refresh', refresh, cookie);
    return { accessToken: accessToken(user), user };
  }
  const publicUser = (u: any): Identity => ({
    id: u.id,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
  });
  app.post(
    '/api/v1/auth/register',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = credentials
        .extend({ displayName: z.string().trim().min(1).max(60) })
        .parse(req.body);
      const user = {
        id: randomUUID(),
        email: input.email,
        displayName: input.displayName,
        passwordHash: await bcrypt.hash(input.password, 12),
        avatarColor: colors[Math.floor(Math.random() * colors.length)],
        createdAt: new Date(),
      };
      try {
        await db.collection('users').insertOne(user);
      } catch (error: any) {
        if (error.code === 11000)
          throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
        throw error;
      }
      res.status(201).json(await session(publicUser(user), res));
    }),
  );
  app.post(
    '/api/v1/auth/login',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = credentials.parse(req.body);
      const user = await db.collection('users').findOne({ email: input.email });
      const valid = await bcrypt.compare(
        input.password,
        user?.passwordHash ?? '$2b$12$C6UzMDM.H6dfI/f/IKcEe.65DxKQsYXV9YJIsI7xn6f.fKjvKZy7u',
      );
      if (!user || !valid)
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      res.json(await session(publicUser(user), res));
    }),
  );
  app.post(
    '/api/v1/auth/refresh',
    authLimit,
    asyncRoute(async (req, res) => {
      if (req.headers.origin !== config.origin)
        throw new HttpError(403, 'CSRF_DENIED', 'A same-origin request is required.');
      const token = req.cookies.refresh;
      if (typeof token !== 'string')
        throw new HttpError(401, 'SESSION_EXPIRED', 'Please sign in again.');
      const stored = await db
        .collection('refresh_tokens')
        .findOneAndUpdate(
          { tokenHash: hash(token), revokedAt: null, expiresAt: { $gt: new Date() } },
          { $set: { revokedAt: new Date() } },
          { returnDocument: 'before' },
        );
      if (!stored) {
        const reused = await db.collection('refresh_tokens').findOne({ tokenHash: hash(token) });
        if (reused) {
          await db
            .collection('refresh_families')
            .updateOne({ family: reused.family }, { $set: { revoked: true } });
          await db
            .collection('refresh_tokens')
            .updateMany({ family: reused.family }, { $set: { revokedAt: new Date() } });
        }
        res.clearCookie('refresh', clearCookie);
        throw new HttpError(401, 'SESSION_EXPIRED', 'Please sign in again.');
      }
      const user = await db.collection('users').findOne({ id: stored.userId });
      if (!user) throw new HttpError(401, 'SESSION_EXPIRED', 'Please sign in again.');
      res.json(await session(publicUser(user), res, stored.family));
    }),
  );
  app.post(
    '/api/v1/auth/logout',
    asyncRoute(async (req, res) => {
      if (req.headers.origin !== config.origin)
        throw new HttpError(403, 'CSRF_DENIED', 'A same-origin request is required.');
      if (typeof req.cookies.refresh === 'string') {
        const stored = await db
          .collection('refresh_tokens')
          .findOne({ tokenHash: hash(req.cookies.refresh) });
        if (stored) {
          await db
            .collection('refresh_families')
            .updateOne({ family: stored.family }, { $set: { revoked: true } });
          await db
            .collection('refresh_tokens')
            .updateMany({ family: stored.family }, { $set: { revokedAt: new Date() } });
        }
      }
      res.clearCookie('refresh', clearCookie).status(204).end();
    }),
  );
  app.use('/api/v1', (req, _res, next) => {
    try {
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      if (!token) throw new Error();
      (req as Authed).user = verifyToken(token);
      next();
    } catch {
      next(new HttpError(401, 'UNAUTHORIZED', 'Please sign in again.'));
    }
  });
  app.use(
    '/api/v1',
    rateLimit({
      windowMs: 60000,
      limit: 300,
      keyGenerator: (req) => (req as Authed).user.id,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );
  app.get('/api/v1/auth/me', (req, res) => res.json({ user: (req as Authed).user }));
  app.get(
    '/api/v1/boards',
    asyncRoute(async (req: Authed, res) => {
      const page = Math.max(0, Math.min(10000, Number(req.query.page) || 0));
      const members = await db.collection('memberships').find({ userId: req.user.id }).toArray();
      const roles = new Map(members.map((m) => [m.boardId, m.role]));
      const boards = await db
        .collection('boards')
        .find({ id: { $in: [...roles.keys()] }, deleted: { $ne: true } })
        .project({ _id: 0, seq: 0 })
        .sort({ updatedAt: -1 })
        .skip(page * 50)
        .limit(50)
        .toArray();
      res.json({
        boards: boards.map((b) => ({ ...b, role: roles.get(b.id) })),
        page,
        hasMore: boards.length === 50,
      });
    }),
  );
  app.post(
    '/api/v1/boards',
    asyncRoute(async (req: Authed, res) => {
      const { title } = boardSchema.parse(req.body);
      const board = {
        id: randomUUID(),
        ownerId: req.user.id,
        title,
        createdAt: new Date(),
        updatedAt: new Date(),
        archived: false,
        maxEditors: 4,
        seq: 0,
      };
      await db.collection('boards').insertOne(board);
      await db.collection('memberships').insertOne({
        boardId: board.id,
        userId: req.user.id,
        role: 'owner',
        invitedBy: req.user.id,
        joinedAt: new Date(),
      });
      res.status(201).json({ board: { ...board, role: 'owner' } });
    }),
  );
  app.get(
    '/api/v1/boards/:id',
    asyncRoute(async (req: Authed, res) => {
      const { board, role } = await membership(db, req.params.id, req.user.id);
      const { _id: _, seq: _s, ...safe } = board;
      res.json({ board: { ...safe, role } });
    }),
  );
  async function owner(req: Authed) {
    const access = await membership(db, req.params.id, req.user.id);
    if (access.role !== 'owner')
      throw new HttpError(403, 'OWNER_REQUIRED', 'Only the board owner can do this.');
    return access;
  }
  registerInvitations(app, db);
  app.patch(
    '/api/v1/boards/:id',
    asyncRoute(async (req: Authed, res) => {
      await owner(req);
      const patch = boardSchema
        .partial()
        .extend({ archived: z.boolean().optional() })
        .strict()
        .parse(req.body);
      await db
        .collection('boards')
        .updateOne({ id: req.params.id }, { $set: { ...patch, updatedAt: new Date() } });
      res.json({ ok: true });
    }),
  );
  app.delete(
    '/api/v1/boards/:id',
    asyncRoute(async (req: Authed, res) => {
      await owner(req);
      await db.collection('boards').updateOne({ id: req.params.id }, { $set: { deleted: true } });
      await Promise.all(
        [
          'memberships',
          'invites',
          'invitations',
          'board_updates',
          'board_snapshots',
          'ws_tickets',
        ].map((name) => db.collection(name).deleteMany({ boardId: req.params.id })),
      );
      res.status(204).end();
    }),
  );
  app.get(
    '/api/v1/boards/:id/members',
    asyncRoute(async (req: Authed, res) => {
      await membership(db, req.params.id, req.user.id);
      const members = await db.collection('memberships').find({ boardId: req.params.id }).toArray();
      const users = await db
        .collection('users')
        .find({ id: { $in: members.map((m) => m.userId) } })
        .project({ id: 1, displayName: 1, avatarColor: 1, email: 1, _id: 0 })
        .toArray();
      res.json({
        members: users.map((u) => ({ ...u, role: members.find((m) => m.userId === u.id)?.role })),
      });
    }),
  );
  app.post(
    '/api/v1/boards/:id/members',
    asyncRoute(async (req: Authed, res) => {
      await owner(req);
      const input = z
        .object({
          email: z
            .string()
            .email()
            .transform((v) => v.toLowerCase()),
          role: z.enum(['editor', 'viewer']),
        })
        .parse(req.body);
      const user = await db.collection('users').findOne({ email: input.email });
      if (!user)
        throw new HttpError(404, 'USER_NOT_FOUND', 'This person needs to create an account first.');
      if (user.id === req.user.id)
        throw new HttpError(400, 'OWNER_ROLE', 'The owner role cannot be changed.');
      await db.collection('memberships').updateOne(
        { boardId: req.params.id, userId: user.id },
        {
          $set: { role: input.role },
          $setOnInsert: { joinedAt: new Date(), invitedBy: req.user.id },
        },
        { upsert: true },
      );
      res.status(201).json({ ok: true });
    }),
  );
  app.delete(
    '/api/v1/boards/:id/members/:userId',
    asyncRoute(async (req: Authed, res) => {
      await owner(req);
      if (req.params.userId === req.user.id)
        throw new HttpError(400, 'OWNER_ROLE', 'The owner cannot be removed.');
      const removedUser = await db.collection('users').findOne({ id: req.params.userId });
      if (removedUser)
        await db
          .collection('invitations')
          .updateMany(
            { boardId: req.params.id, recipientEmail: removedUser.email },
            { $set: { status: 'revoked', respondedAt: new Date() } },
          );
      await db
        .collection('memberships')
        .deleteOne({ boardId: req.params.id, userId: req.params.userId });
      res.status(204).end();
    }),
  );
  app.post(
    '/api/v1/boards/:id/invites',
    asyncRoute(async (req: Authed, res) => {
      await owner(req);
      const { role } = z.object({ role: z.enum(['editor', 'viewer']) }).parse(req.body);
      const token = secretToken();
      await db.collection('invites').insertOne({
        boardId: req.params.id,
        tokenHash: hash(token),
        role,
        expiresAt: new Date(Date.now() + 7 * 86400000),
        maxUses: 20,
        usedCount: 0,
      });
      res.status(201).json({ url: `${config.origin}/invite/${token}`, expiresInDays: 7 });
    }),
  );
  app.post(
    '/api/v1/invites/:token/accept',
    asyncRoute(async (req: Authed, res) => {
      const invite = await db.collection('invites').findOneAndUpdate(
        {
          tokenHash: hash(req.params.token),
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
          'INVITE_EXPIRED',
          'This invite has expired or is no longer available.',
        );
      await db
        .collection('memberships')
        .updateOne(
          { boardId: invite.boardId, userId: req.user.id },
          { $setOnInsert: { role: invite.role, joinedAt: new Date() } },
          { upsert: true },
        );
      res.json({ boardId: invite.boardId });
    }),
  );
  app.post(
    '/api/v1/boards/:id/ticket',
    asyncRoute(async (req: Authed, res) => {
      await membership(db, req.params.id, req.user.id);
      const ticket = secretToken();
      await db.collection('ws_tickets').insertOne({
        tokenHash: hash(ticket),
        boardId: req.params.id,
        user: req.user,
        expiresAt: new Date(Date.now() + 30000),
      });
      res.json({ ticket });
    }),
  );
  app.get(
    '/api/v1/boards/:id/versions',
    asyncRoute(async (req: Authed, res) => {
      await membership(db, req.params.id, req.user.id);
      res.json({
        versions: await db
          .collection('board_snapshots')
          .find({ boardId: req.params.id })
          .project({ state: 0 })
          .sort({ upToSeq: -1 })
          .limit(50)
          .toArray(),
      });
    }),
  );
  app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Endpoint not found.')));
  app.use((error: any, req: Request, res: Response, _next: NextFunction) => {
    const invalid = error instanceof ZodError;
    const status =
      error instanceof HttpError
        ? error.status
        : invalid || error.type === 'entity.parse.failed'
          ? 400
          : 500;
    if (status >= 500) logger.error({ err: error, requestId: req.id }, 'Request failed');
    res.status(status).json({
      error: {
        code:
          error instanceof HttpError
            ? error.code
            : invalid
              ? 'VALIDATION_ERROR'
              : status === 400
                ? 'INVALID_JSON'
                : 'INTERNAL_ERROR',
        message:
          status >= 500
            ? 'Something went wrong. Please try again.'
            : invalid
              ? error.issues[0]?.message
              : error.message,
        requestId: req.id,
      },
    });
  });
  return app;
}
