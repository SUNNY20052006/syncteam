import { timingSafeEqual } from 'node:crypto';
import type { PasswordService } from './passwords.js';
import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { MongoServerError, type Db } from 'mongodb';
import { z } from 'zod';
import { hash, HttpError, presenceTotals, secretToken } from '@syncteam/server';
import { invitationTransport } from './invitation-mail.js';
import { MongoRateLimitStore } from './rate-limit-store.js';
import { asyncRoute as route } from './http.js';

const adminPath = '/api/v1/admin';
const deviceCookie = 'syncteam_admin_device';
const sessionCookie = 'syncteam_admin_session';
const deviceAge = 365 * 86400000;
const sessionAge = 8 * 3600000;
const inviteAge = 24 * 3600000;
const key = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const email = z.string().trim().toLowerCase().email().max(254);
const password = z
  .string()
  .min(16)
  .max(72)
  .refine((value) => Buffer.byteLength(value) <= 72, {
    message: 'The password must be at most 72 UTF-8 bytes.',
  });
const enrollment = z.object({ code: key, password });

type AdminAccount = {
  _id: string;
  role: 'owner' | 'delegate';
  passwordHash?: string;
  deviceHash?: string;
  inviteHash?: string;
  inviteExpiresAt?: Date;
};

function cookieHash(req: Request, name: string) {
  const parsed = key.safeParse(req.cookies[name]);
  return parsed.success ? hash(parsed.data) : undefined;
}

export function adminRouter(
  db: Db,
  { origin, production }: { origin: string; production: boolean },
  passwords: PasswordService,
) {
  const router = Router();
  const accounts = db.collection<AdminAccount>('admin_accounts');
  const sessions = db.collection<{
    _id: string;
    login: string;
    deviceHash: string;
    expiresAt: Date;
  }>('admin_sessions');
  const bootstrapHash = process.env.ADMIN_SETUP_HASH;
  const send = invitationTransport();
  const cookie = {
    httpOnly: true,
    secure: production,
    sameSite: 'strict' as const,
    path: adminPath,
  };
  const limit = rateLimit({
    store: new MongoRateLimitStore(db, 'admin'),
    windowMs: 15 * 60_000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many admin attempts. Try again later.' },
    },
  });
  const publicAccount = (account: AdminAccount) => ({ login: account._id, role: account.role });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== origin) {
      next(new HttpError(403, 'ORIGIN_DENIED', 'Use the configured SyncTeam address.'));
      return;
    }
    next();
  });

  async function authenticate(req: Request) {
    const id = cookieHash(req, sessionCookie);
    const deviceHash = cookieHash(req, deviceCookie);
    const stored =
      id &&
      deviceHash &&
      (await sessions.findOne({
        _id: id,
        deviceHash,
        expiresAt: { $gt: new Date() },
      }));
    const account = stored && (await accounts.findOne({ _id: stored.login, deviceHash }));
    if (!account) throw new HttpError(401, 'ADMIN_SIGN_IN', 'Sign in on your approved browser.');
    return account;
  }

  function enrollmentDevice(req: Request) {
    const deviceHash = cookieHash(req, deviceCookie);
    if (!deviceHash) throw new HttpError(400, 'ADMIN_DEVICE', 'Allow cookies and try again.');
    return deviceHash;
  }

  async function issueSession(req: Request, res: Response, account: AdminAccount, status = 200) {
    const deviceHash = enrollmentDevice(req);
    const previous = cookieHash(req, sessionCookie);
    if (previous) await sessions.deleteOne({ _id: previous, deviceHash });
    const token = secretToken();
    await sessions.insertOne({
      _id: hash(token),
      login: account._id,
      deviceHash,
      expiresAt: new Date(Date.now() + sessionAge),
    });
    res.cookie(deviceCookie, req.cookies[deviceCookie], { ...cookie, maxAge: deviceAge });
    res.cookie(sessionCookie, token, { ...cookie, maxAge: sessionAge });
    res.status(status).json({ account: publicAccount(account) });
  }

  // Set the browser key before consuming any code, so sign-in works if enrollment's response is lost.
  router.post('/device', (req, res) => {
    if (!cookieHash(req, deviceCookie))
      res.cookie(deviceCookie, secretToken(), { ...cookie, maxAge: deviceAge });
    res.status(204).end();
  });

  router.post(
    '/setup',
    limit,
    route(async (req, res) => {
      const input = enrollment.parse(req.body);
      if (
        !bootstrapHash ||
        !/^[a-f0-9]{64}$/.test(bootstrapHash) ||
        !timingSafeEqual(Buffer.from(hash(input.code)), Buffer.from(bootstrapHash))
      ) {
        throw new HttpError(
          403,
          'ADMIN_SETUP_DENIED',
          'The owner setup code is invalid or unavailable.',
        );
      }
      const deviceHash = enrollmentDevice(req);
      const account: AdminAccount = {
        _id: 'owner',
        role: 'owner',
        deviceHash,
        passwordHash: await passwords.hash(input.password, 12),
      };
      try {
        await accounts.insertOne(account);
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000)
          throw new HttpError(
            409,
            'ADMIN_ALREADY_SETUP',
            'Owner setup is complete. Sign in on the approved browser.',
          );
        throw error;
      }
      await issueSession(req, res, account, 201);
    }),
  );

  router.post(
    '/login',
    limit,
    route(async (req, res) => {
      const input = z
        .object({ login: z.union([z.literal('owner'), email]), password })
        .parse(req.body);
      const deviceHash = cookieHash(req, deviceCookie);
      const account = deviceHash && (await accounts.findOne({ _id: input.login, deviceHash }));
      const valid = await passwords.compare(
        input.password,
        (account && account.passwordHash) ||
          '$2b$12$C6UzMDM.H6dfI/f/IKcEe.65DxKQsYXV9YJIsI7xn6f.fKjvKZy7u',
      );
      if (!account || !account.passwordHash || !valid)
        throw new HttpError(
          401,
          'ADMIN_LOGIN_DENIED',
          'Sign-in failed. Use your admin credentials on the approved browser.',
        );
      await issueSession(req, res, account);
    }),
  );

  router.get(
    '/overview',
    route(async (req, res) => {
      const account = await authenticate(req);
      res.json({ account: publicAccount(account), totals: await presenceTotals(db) });
    }),
  );

  router.post(
    '/logout',
    route(async (req, res) => {
      const id = cookieHash(req, sessionCookie);
      const deviceHash = cookieHash(req, deviceCookie);
      if (id && deviceHash) await sessions.deleteOne({ _id: id, deviceHash });
      res.clearCookie(sessionCookie, cookie).status(204).end();
    }),
  );

  router.post(
    '/invitations',
    route(async (req, res) => {
      const owner = await authenticate(req);
      if (owner.role !== 'owner')
        throw new HttpError(403, 'ADMIN_OWNER_ONLY', 'Only the owner can invite admins.');
      const recipient = email.parse(req.body.email);
      const token = secretToken();
      try {
        await accounts.updateOne(
          { _id: recipient, passwordHash: { $exists: false } },
          {
            $set: {
              role: 'delegate',
              inviteHash: hash(token),
              inviteExpiresAt: new Date(Date.now() + inviteAge),
            },
          },
          { upsert: true },
        );
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000)
          throw new HttpError(
            409,
            'ADMIN_INVITE_CONFLICT',
            'This admin is already enrolled or another invite is in progress.',
          );
        throw error;
      }
      const url = new URL('/admin/accept', origin);
      url.hash = token;
      const emailDelivery = await send(
        recipient,
        'Your SyncTeam admin invitation',
        `The SyncTeam owner invited you to view the admin dashboard. Open this link in the browser you want to approve:\n\n${url.href}\n\nEnter ${recipient} and choose your own password. This link works once and expires in 24 hours.`,
      );
      res.status(201).json({ emailDelivery, url: url.href });
    }),
  );

  router.post(
    '/accept',
    limit,
    route(async (req, res) => {
      const input = enrollment.extend({ email }).parse(req.body);
      const deviceHash = enrollmentDevice(req);
      const invitation = {
        _id: input.email,
        role: 'delegate' as const,
        passwordHash: { $exists: false },
        inviteHash: hash(input.code),
        inviteExpiresAt: { $gt: new Date() },
      };
      const denied = () =>
        new HttpError(
          403,
          'ADMIN_INVITE_INVALID',
          'This invite is invalid, expired, or already used.',
        );
      if (!(await accounts.findOne(invitation, { projection: { _id: 1 } }))) throw denied();
      const passwordHash = await passwords.hash(input.password, 12);
      const account = await accounts.findOneAndUpdate(
        { ...invitation, inviteExpiresAt: { $gt: new Date() } },
        {
          $set: { deviceHash, passwordHash },
          $unset: { inviteHash: '', inviteExpiresAt: '' },
        },
        { returnDocument: 'after' },
      );
      if (!account) throw denied();
      await issueSession(req, res, account, 201);
    }),
  );
  return router;
}
