import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { createPasswordService } from './passwords.js';
import { z, ZodError } from 'zod';
import { randomInt, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { ObjectId, type Binary, type Db } from 'mongodb';
import {
  BOARD_CARD_COLORS,
  MAX_IMAGE_BYTES,
  readObjects,
  readSnapshotObjects,
} from '@syncteam/shared';
import {
  accessToken,
  authorizeSession,
  hash,
  HttpError,
  logger,
  loadBoardDocument,
  membership,
  presenceCollection,
  PRESENCE_LEASE_MS,
  secretToken,
  settings,
  verifyToken,
  type Identity,
  transaction,
  emailDeliveryConfigured,
} from '@syncteam/server';
import { Registry, Gauge, collectDefaultMetrics } from 'prom-client';
import { openapi } from './openapi.js';
import { registerInvitations } from './invitations.js';
import { adminRouter } from './admin.js';
import { canvasAssets } from './canvas-assets.js';
import { boardExtras, guestRoutes } from './board-extras.js';
import { MongoRateLimitStore } from './rate-limit-store.js';
import { accountAuth, verificationRequired } from './account-auth.js';
import { asyncRoute, type Authed } from './http.js';
import { credentials } from './credentials.js';
import { previewBarrier } from './preview-barrier.js';
import { playfulRoutes, type CommittedObjectLookup } from './playful.js';
import { gameRoutes } from './games.js';
const colors = ['#7c5cdb', '#2d9a8d', '#d1804b', '#527ad3', '#c15a93'];
const boardSchema = z.object({
  title: z.string().trim().min(1).max(120),
  cardColor: z.enum(BOARD_CARD_COLORS).optional(),
  allowRemix: z.boolean().optional(),
  allowViewerReactions: z.boolean().optional(),
});
export function createApp(
  db: Db,
  options: {
    webRoot?: string;
    publicMetrics?: boolean;
    committedObject?: CommittedObjectLookup;
  } = {},
) {
  const app = express();
  const config = settings();
  if (config.production && verificationRequired() && !emailDeliveryConfigured())
    throw new Error('Email verification requires a configured SMTP or HTTPS email sender');
  const assets = canvasAssets(undefined, db);
  const registry = new Registry();
  // The compact host exports the sync registry for this same process. Avoid
  // an unused second set of process/GC/event-loop observers in that topology.
  if (options.publicMetrics !== false) collectDefaultMetrics({ register: registry });
  const backupSuccess = new Gauge({
    name: 'syncteam_backup_last_success_timestamp_seconds',
    help: 'Last completed encrypted backup',
    registers: [registry],
  });
  app.disable('x-powered-by');
  app.set(
    'trust proxy',
    config.production
      ? (process.env.TRUST_PROXY ?? 'loopback, uniquelocal').split(',').map((value) => value.trim())
      : 1,
  );
  app.use((req, res, next) => {
    if (config.production && !['/healthz', '/readyz', '/metrics'].includes(req.path)) {
      if (!req.secure)
        return next(new HttpError(403, 'HTTPS_REQUIRED', 'Use the HTTPS website address.'));
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin !== config.origin)
        return next(new HttpError(403, 'ORIGIN_DENIED', 'Use the configured website address.'));
    }
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", config.origin.replace(/^http/, 'ws')],
          frameAncestors: ["'none'"],
        },
      },
    }),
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
      if (options.publicMetrics === false)
        throw new HttpError(404, 'NOT_FOUND', 'Endpoint not found.');
      const backup = await db.collection('operations').findOne({ kind: 'backup' });
      backupSuccess.set(
        backup?.lastSuccess instanceof Date ? backup.lastSuccess.getTime() / 1000 : 0,
      );
      res.type(registry.contentType).send(await registry.metrics());
    }),
  );
  const authLimit = rateLimit({
    store: new MongoRateLimitStore(db, 'auth'),
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.AUTH_RATE_LIMIT ?? 50),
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
    if (verificationRequired() && user.emailVerified !== true)
      throw new HttpError(403, 'EMAIL_UNVERIFIED', 'Verify your email before signing in.');
    const refresh = secretToken();
    await transaction(db, async (mongoSession) => {
      const validUser = await db.collection('users').updateOne(
        {
          id: user.id,
          ...(verificationRequired() ? { emailVerified: true } : {}),
          $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, user.authVersion ?? 0] },
        },
        { $inc: { sessionFence: 1 } },
        { session: mongoSession },
      );
      if (!validUser.matchedCount)
        throw new HttpError(401, 'SESSION_EXPIRED', 'Credentials changed. Please sign in again.');
      await db.collection('refresh_families').updateOne(
        { family },
        {
          $setOnInsert: { revoked: false, expiresAt: new Date(Date.now() + cookie.maxAge) },
          $set: { userId: user.id, emailVerified: user.emailVerified === true },
        },
        { upsert: true, session: mongoSession },
      );
      if (
        (await db.collection('refresh_families').findOne({ family }, { session: mongoSession }))
          ?.revoked
      )
        throw new HttpError(401, 'SESSION_EXPIRED', 'Please sign in again.');
      await db.collection('refresh_tokens').insertOne(
        {
          tokenHash: hash(refresh),
          userId: user.id,
          family,
          expiresAt: new Date(Date.now() + cookie.maxAge),
          revokedAt: null,
        },
        { session: mongoSession },
      );
    });
    res.cookie('refresh', refresh, cookie);
    return { accessToken: accessToken({ ...user, sessionId: family }), user };
  }
  const publicUser = (u: any): Identity => ({
    id: u.id,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
    email: u.email,
    emailVerified: u.emailVerified === true,
    authVersion: u.authVersion ?? 0,
  });
  const passwords = createPasswordService();
  const accounts = accountAuth(db, config, session, publicUser, authLimit, passwords);
  const cleanupInterval = Number(process.env.CANVAS_ASSET_GC_INTERVAL_MS ?? 3600000);
  if (!Number.isInteger(cleanupInterval) || cleanupInterval < 60000 || cleanupInterval > 86400000)
    throw new Error('CANVAS_ASSET_GC_INTERVAL_MS must be between one minute and one day');
  let cleanup: Promise<unknown> | undefined;
  const sweepImages = () => {
    cleanup ??= assets
      .collect()
      .then((result) => {
        if (result.deleted) logger.info(result, 'Unused image storage reclaimed');
      })
      .catch((error) => logger.warn({ error }, 'Image cleanup deferred'))
      .finally(() => {
        cleanup = undefined;
      });
  };
  const cleanupTimer =
    process.env.CANVAS_ASSET_STORE === 'mongodb' && process.env.CANVAS_ASSET_GC_ENABLED !== '0'
      ? setInterval(sweepImages, cleanupInterval)
      : undefined;
  const initialCleanup = cleanupTimer ? setTimeout(sweepImages, 60000) : undefined;
  cleanupTimer?.unref();
  initialCleanup?.unref();
  app.locals.close = async () => {
    clearInterval(cleanupTimer);
    clearTimeout(initialCleanup);
    await cleanup;
    await accounts.close();
    await passwords.close();
  };
  app.use('/api/v1/auth', accounts.router);
  app.post(
    '/api/v1/auth/register',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = credentials
        .extend({ displayName: z.string().trim().min(1).max(60) })
        .parse(req.body);
      if (verificationRequired() && !accounts.configuredMail)
        throw new HttpError(
          503,
          'EMAIL_UNAVAILABLE',
          'Verification email delivery is not configured. Please contact the app owner.',
        );
      const user = {
        id: randomUUID(),
        email: input.email,
        displayName: input.displayName,
        passwordHash: await passwords.hash(input.password, 12),
        avatarColor: colors[Math.floor(Math.random() * colors.length)],
        createdAt: new Date(),
        emailVerified: false,
      };
      try {
        await db.collection('users').insertOne(user);
      } catch (error: any) {
        if (error.code === 11000)
          throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
        throw error;
      }
      const verificationSent =
        verificationRequired() && accounts.configuredMail
          ? await accounts
              .sendVerification(user)
              .then(() => true)
              .catch(() => false)
          : false;
      if (verificationRequired()) {
        await accounts.beginVerification(user, res);
        res.status(201).json({
          verificationRequired: true,
          verificationSession: true,
          verificationSent,
          user: publicUser(user),
        });
      } else res.status(201).json({ ...(await session(publicUser(user), res)), verificationSent });
    }),
  );
  app.post(
    '/api/v1/auth/login',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = credentials.parse(req.body);
      const user = await db.collection('users').findOne({ email: input.email });
      const valid = await passwords.compare(
        input.password,
        user?.passwordHash ?? '$2b$12$C6UzMDM.H6dfI/f/IKcEe.65DxKQsYXV9YJIsI7xn6f.fKjvKZy7u',
      );
      if (!user?.passwordHash || !valid)
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      if (verificationRequired() && !user.emailVerified) {
        const verificationSent = accounts.configuredMail
          ? await accounts
              .sendVerification(user)
              .then(() => true)
              .catch(() => false)
          : false;
        await accounts.beginVerification(user, res);
        res.json({
          verificationRequired: true,
          verificationSession: true,
          verificationSent,
          email: user.email,
        });
        return;
      }
      res.json(await session(publicUser(user), res));
    }),
  );
  app.post(
    '/api/v1/auth/refresh',
    authLimit,
    previewBarrier(db, true),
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
      if (verificationRequired() && !user.emailVerified)
        throw new HttpError(403, 'EMAIL_UNVERIFIED', 'Verify your email before signing in.');
      res.json(await session(publicUser(user), res, stored.family));
    }),
  );
  app.post(
    '/api/v1/auth/logout',
    authLimit,
    previewBarrier(db, true),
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
  app.use('/api/v1/admin', adminRouter(db, config, passwords));
  app.use('/api/v1/guest', guestRoutes(db, config, authLimit));
  app.use('/api/v1', async (req, _res, next) => {
    try {
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      if (!token) throw new Error();
      const user = verifyToken(token);
      await authorizeSession(db, user);
      if (req.headers['x-syncteam-user'] && req.headers['x-syncteam-user'] !== user.id)
        throw new HttpError(
          403,
          'ACCOUNT_CHANGED',
          'Sign in to the account that owns these pending changes.',
        );
      if (user.guestBoardId) {
        const base = `/boards/${user.guestBoardId}`;
        const read =
          ['GET', 'HEAD'].includes(req.method) &&
          ([
            base,
            `${base}/preview`,
            `${base}/versions`,
            `${base}/comments`,
            `${base}/playful`,
          ].includes(req.path) ||
            req.path.startsWith(`${base}/images/`) ||
            req.path.startsWith(`${base}/versions/`));
        const reaction =
          ['PUT', 'DELETE'].includes(req.method) &&
          req.path.startsWith(`${base}/objects/`) &&
          /^\/boards\/[^/]+\/objects\/[^/]+\/reactions\/(heart|laugh|sparkle|surprise|question)$/.test(
            req.path,
          );
        if (!read && !reaction && !(req.method === 'POST' && req.path === `${base}/ticket`)) {
          next(
            new HttpError(
              403,
              'GUEST_READ_ONLY',
              'Guest access is limited to viewing the invited canvas.',
            ),
          );
          return;
        }
      }
      (req as Authed).user = user;
      next();
    } catch (error) {
      next(
        error instanceof HttpError
          ? error
          : new HttpError(401, 'UNAUTHORIZED', 'Please sign in again.'),
      );
    }
  });
  app.use(
    '/api/v1',
    rateLimit({
      store: new MongoRateLimitStore(db, 'api'),
      windowMs: 60000,
      limit: 300,
      keyGenerator: (req) => (req as Authed).user.id,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );
  app.use('/api/v1', previewBarrier(db));
  app.use('/api/v1', playfulRoutes(db, assets, options.committedObject));
  app.use('/api/v1', gameRoutes(db, config.origin, assets));
  app.use('/api/v1', boardExtras(db, config.origin));
  async function checkWorkspace(workspaceId: string | null | undefined, userId: string) {
    if (
      workspaceId &&
      !(await db.collection('workspaces').findOne({ id: workspaceId, ownerId: userId }))
    )
      throw new HttpError(403, 'WORKSPACE_DENIED', 'Choose a workspace you own.');
  }
  app.get('/api/v1/auth/me', (req, res) => res.json({ user: (req as Authed).user }));
  app.post(
    '/api/v1/presence',
    asyncRoute(async (req: Authed, res) => {
      const userId = req.user.id;
      await presenceCollection(db).updateOne(
        { _id: `web:${userId}` },
        {
          $setOnInsert: { userId },
          $max: { expiresAt: new Date(Date.now() + PRESENCE_LEASE_MS) },
        },
        { upsert: true },
      );
      res.status(204).end();
    }),
  );
  app.get(
    '/api/v1/boards',
    asyncRoute(async (req: Authed, res) => {
      const page = Math.max(0, Math.min(10000, Number(req.query.page) || 0));
      const members = await db.collection('memberships').find({ userId: req.user.id }).toArray();
      const roles = new Map(members.map((m) => [m.boardId, m.role]));
      const boards = await db
        .collection('boards')
        .find({
          id: { $in: [...roles.keys()] },
          deleted: { $ne: true },
          libraryStickerId: { $exists: false },
          gameResultId: { $exists: false },
        })
        .project({
          _id: 0,
          seq: 0,
          editorLeases: 0,
          compactionToken: 0,
          compactionUntil: 0,
          compactionFence: 0,
          compactedThrough: 0,
        })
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
      const { title, workspaceId, cardColor, allowRemix, allowViewerReactions } = boardSchema
        .extend({ workspaceId: z.uuid().optional() })
        .parse(req.body);
      await checkWorkspace(workspaceId, req.user.id);
      const board = {
        id: randomUUID(),
        ownerId: req.user.id,
        title,
        cardColor: cardColor ?? BOARD_CARD_COLORS[randomInt(BOARD_CARD_COLORS.length)],
        createdAt: new Date(),
        updatedAt: new Date(),
        archived: false,
        maxEditors: 4,
        allowRemix: allowRemix ?? false,
        allowViewerReactions: allowViewerReactions ?? false,
        seq: 0,
        syncMode: 0,
        ownerNodeId: 0,
        ownerEpoch: 0,
        ownerEndpoint: 0,
        ownerLeaseUntil: 0,
        ...(workspaceId ? { workspaceId } : {}),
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
      const {
        _id: _,
        seq: _s,
        editorLeases: _l,
        compactionToken: _t,
        compactionUntil: _u,
        compactionFence: _f,
        compactedThrough: _c,
        syncMode: _sm,
        ownerNodeId: _on,
        ownerEpoch: _oe,
        ownerEndpoint: _op,
        ownerLeaseUntil: _ol,
        ...safe
      } = board;
      res.json({ board: { ...safe, role } });
    }),
  );
  async function owner(req: Authed) {
    const access = await membership(db, req.params.id, req.user.id);
    if (access.role !== 'owner')
      throw new HttpError(403, 'OWNER_REQUIRED', 'Only the board owner can do this.');
    return access;
  }
  registerInvitations(app, db, config.origin);
  app.patch(
    '/api/v1/boards/:id',
    asyncRoute(async (req: Authed, res) => {
      await owner(req);
      const patch = boardSchema
        .partial()
        .extend({ archived: z.boolean().optional(), workspaceId: z.uuid().nullable().optional() })
        .strict()
        .parse(req.body);
      await checkWorkspace(patch.workspaceId, req.user.id);
      await db.collection('boards').updateOne(
        { id: req.params.id },
        {
          $set: { ...patch, updatedAt: new Date() },
          ...('allowRemix' in patch || 'allowViewerReactions' in patch
            ? { $inc: { playfulFence: 1 } }
            : {}),
        },
      );
      res.json({ ok: true });
    }),
  );
  app.delete(
    '/api/v1/boards/:id',
    asyncRoute(async (req: Authed, res) => {
      await owner(req);
      await db
        .collection('boards')
        .updateOne({ id: req.params.id }, { $set: { deleted: true, deletedAt: new Date() } });
      await Promise.all(
        [
          'memberships',
          'invites',
          'invitations',
          'board_updates',
          'board_snapshots',
          'ws_tickets',
          'guest_invites',
          'guest_sessions',
          'board_comments',
          'board_reactions',
          'game_sessions',
          'game_drafts',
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
      const roles = new Map(members.map((m) => [m.userId, m.role]));
      const users = await db
        .collection('users')
        .find({ id: { $in: members.map((m) => m.userId) } })
        .project({ id: 1, displayName: 1, avatarColor: 1, email: 1, _id: 0 })
        .toArray();
      res.json({
        members: users.map((u) => ({ ...u, role: roles.get(u.id) })),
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
  app.patch(
    '/api/v1/boards/:id/members/:userId',
    asyncRoute(async (req: Authed, res) => {
      await owner(req);
      const { role } = z
        .object({ role: z.enum(['editor', 'viewer']) })
        .strict()
        .parse(req.body);
      if (req.params.userId === req.user.id)
        throw new HttpError(400, 'OWNER_ROLE', 'The owner role cannot be changed.');
      const changed = await db.collection('memberships').updateOne(
        {
          boardId: req.params.id,
          userId: req.params.userId,
          role: { $in: ['editor', 'viewer'] },
        },
        { $set: { role } },
      );
      if (!changed.matchedCount)
        throw new HttpError(404, 'MEMBER_NOT_FOUND', 'This person is not a canvas member.');
      res.json({ role });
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
      res.json({
        boardId: invite.boardId,
        ...(invite.sessionId ? { sessionId: invite.sessionId } : {}),
      });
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
    '/api/v1/boards/:id/preview',
    asyncRoute(async (req: Authed, res) => {
      await membership(db, req.params.id, req.user.id);
      const doc = await loadBoardDocument(db, req.params.id);
      try {
        res.set('Cache-Control', 'no-store').json({ objects: readObjects(doc) });
      } finally {
        doc.destroy();
      }
    }),
  );
  app.post(
    '/api/v1/boards/:id/images',
    express.raw({ type: 'image/png', limit: MAX_IMAGE_BYTES }),
    asyncRoute(async (req: Authed, res) => {
      await membership(db, req.params.id, req.user.id, true);
      res.status(201).json(await assets.put(req.params.id, req.body));
    }),
  );
  app.get(
    '/api/v1/boards/:id/images/:imageId',
    asyncRoute(async (req: Authed, res) => {
      await membership(db, req.params.id, req.user.id);
      res
        .set('Cache-Control', 'private, no-store')
        .type('png')
        .send(await assets.get(req.params.id, req.params.imageId));
    }),
  );
  app.post(
    '/api/v1/boards/:id/images/:imageId/retain',
    asyncRoute(async (req, res) => {
      await membership(db, req.params.id, req.user.id, true);
      await assets.retain(req.params.id, req.params.imageId);
      res.status(204).end();
    }),
  );
  app.put(
    '/api/v1/boards/:id/images/:imageId',
    express.raw({ type: 'image/png', limit: MAX_IMAGE_BYTES }),
    asyncRoute(async (req: Authed, res) => {
      await membership(db, req.params.id, req.user.id, true);
      res.status(201).json(await assets.put(req.params.id, req.body, req.params.imageId));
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
          .sort({ createdAt: -1, _id: -1 })
          .limit(50)
          .toArray(),
      });
    }),
  );
  app.get(
    '/api/v1/boards/:id/versions/:version',
    asyncRoute(async (req: Authed, res) => {
      await membership(db, req.params.id, req.user.id);
      if (!ObjectId.isValid(req.params.version))
        throw new HttpError(404, 'NOT_FOUND', 'Checkpoint not found.');
      const snapshot = await db
        .collection('board_snapshots')
        .findOne({ boardId: req.params.id, _id: new ObjectId(req.params.version) });
      if (!snapshot) throw new HttpError(404, 'NOT_FOUND', 'Checkpoint not found.');
      res
        .set('Cache-Control', 'no-store')
        .json({ objects: readSnapshotObjects((snapshot.state as Binary).buffer) });
    }),
  );
  if (options.webRoot) {
    const root = resolve(options.webRoot);
    app.use(
      express.static(root, {
        index: false,
        dotfiles: 'deny',
        setHeaders: (res, file) => {
          res.setHeader(
            'Cache-Control',
            file.includes(
              `${process.platform === 'win32' ? '\\' : '/'}assets${process.platform === 'win32' ? '\\' : '/'}`,
            )
              ? 'public, max-age=31536000, immutable'
              : 'no-cache',
          );
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api/') ||
        req.path === '/ws' ||
        req.path.includes('.') ||
        !req.accepts('html')
      )
        return next();
      res.set('Cache-Control', 'no-cache').sendFile(resolve(root, 'index.html'));
    });
  }
  app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Endpoint not found.')));
  app.use((error: any, req: Request, res: Response, _next: NextFunction) => {
    const invalid = error instanceof ZodError;
    const status =
      error instanceof HttpError
        ? error.status
        : error.type === 'entity.too.large'
          ? 413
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
              : status === 413
                ? 'PAYLOAD_TOO_LARGE'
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
