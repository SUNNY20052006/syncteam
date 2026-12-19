import {
  Router,
  type RequestHandler,
  type Response,
  type Request,
  type NextFunction,
} from 'express';
import type { Db } from 'mongodb';
import {
  randomUUID,
  randomBytes,
  randomInt,
  createHash,
  createHmac,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from 'node:crypto';
import type { PasswordService } from './passwords.js';
import { z } from 'zod';
import {
  authorizeSession,
  hash,
  HttpError,
  secretToken,
  transaction,
  verifyToken,
  type Identity,
  type settings,
  emailDeliveryConfigured,
  emailVerificationRequired,
} from '@syncteam/server';
import rateLimit from 'express-rate-limit';
import { MongoRateLimitStore } from './rate-limit-store';
import { invitationTransport } from './invitation-mail';
import { AccountMailRelay } from './account-mail';
import { asyncRoute as run } from './http';
import { emailSchema, passwordSchema } from './credentials';

const tokenSchema = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
type Provider = 'google' | 'github';
const providerSchema = z.enum(['google', 'github']);
export function verificationRequired() {
  return emailVerificationRequired();
}
export function accountAuth(
  db: Db,
  config: ReturnType<typeof settings>,
  session: (user: Identity, res: Response) => Promise<unknown>,
  publicUser: (user: any) => Identity,
  limit: RequestHandler,
  passwords: PasswordService,
) {
  const router = Router();
  const deliver = invitationTransport();
  const configuredMail = emailDeliveryConfigured();
  const relay = new AccountMailRelay(db, deliver, config.secret, configuredMail);
  const clearPendingCookie = {
    httpOnly: true,
    secure: config.production,
    sameSite: 'strict' as const,
    path: '/api/v1/auth',
  };
  const pendingCookie = { ...clearPendingCookie, maxAge: 600000 };
  async function beginVerification(user: any, res: Response) {
    const token = secretToken();
    await db.collection('account_tokens').insertOne({
      kind: 'pending-login',
      tokenHash: hash(token),
      userId: user.id,
      authVersion: user.authVersion ?? 0,
      expiresAt: new Date(Date.now() + 600000),
    });
    res.cookie('verification', token, pendingCookie);
  }
  const providerConfig = (provider: Provider) => ({
    id: process.env[`${provider.toUpperCase()}_CLIENT_ID`],
    secret: process.env[`${provider.toUpperCase()}_CLIENT_SECRET`],
    redirect: new URL(`/api/v1/auth/oauth/${provider}/callback`, config.origin).href,
  });
  const generic = { message: 'If an eligible account exists, an email will arrive shortly.' };
  async function send(user: any, kind: 'verify' | 'reset') {
    if (!configuredMail)
      throw new HttpError(503, 'EMAIL_UNAVAILABLE', 'Email delivery has not been configured.');
    const now = new Date(),
      cooldownId = `${kind}:${user.id}`;
    try {
      const accepted = await db
        .collection<any>('auth_mail_limits')
        .findOneAndUpdate(
          { _id: cooldownId, expiresAt: { $lte: now } },
          { $set: { expiresAt: new Date(Date.now() + 60000) } },
          { upsert: true, returnDocument: 'after' },
        );
      if (!accepted) return;
    } catch (error: any) {
      if (error.code === 11000) return;
      throw error;
    }
    const token = secretToken();
    const code = randomInt(0, 1000000).toString().padStart(6, '0');
    const path = kind === 'verify' ? '/verify-email' : '/reset-password';
    const url = new URL(path, config.origin);
    url.searchParams.set('email', user.email);
    const proof = {
      tokenHash: hash(token),
      userId: user.id,
      kind,
      ...{
        _id: kind + ':' + user.id,
        method: 'code',
        email: user.email,
        attempts: 0,
        codeHash: createHmac('sha256', config.secret)
          .update(hash(token) + ':' + code)
          .digest('hex'),
      },
      expiresAt: new Date(Date.now() + 600000),
      createdAt: now,
    };
    const message = {
      email: user.email,
      subject: kind === 'verify' ? 'Verify your SyncTeam email' : 'Reset your SyncTeam password',
      text: `Your SyncTeam ${kind === 'verify' ? 'verification' : 'password reset'} code is: ${code}\n\nOpen ${url.href} and enter this six-digit code${kind === 'reset' ? ' with your new password' : ''}. It expires in 10 minutes and can be used once. Do not share it. If you did not request this, ignore this email.`,
    };
    await transaction(db, async (mongoSession) => {
      if (
        !(await db
          .collection('users')
          .findOne(
            { id: user.id, ...(kind === 'verify' ? { emailVerified: { $ne: true } } : {}) },
            { session: mongoSession },
          ))
      )
        return;
      await db
        .collection('account_tokens')
        .deleteMany(
          { userId: user.id, kind, _id: { $ne: (kind + ':' + user.id) as any } },
          { session: mongoSession },
        );
      await relay.enqueue(proof, message, mongoSession);
    });
  }
  async function revoke(userId: string, mongoSession?: import('mongodb').ClientSession) {
    const families = await db
      .collection('refresh_tokens')
      .distinct('family', { userId }, { session: mongoSession });
    await db
      .collection('refresh_families')
      .updateMany(
        { $or: [{ userId }, { family: { $in: families } }] },
        { $set: { revoked: true } },
        { session: mongoSession },
      );
    await db
      .collection('refresh_tokens')
      .updateMany({ userId }, { $set: { revokedAt: new Date() } }, { session: mongoSession });
  }
  router.get('/providers', (_req, res) =>
    res.json({
      providers: (['google', 'github'] as const).filter((p) => {
        const c = providerConfig(p);
        return c.id && c.secret;
      }),
      emailDelivery: configuredMail,
      verificationRequired: verificationRequired(),
    }),
  );
  for (const kind of ['verify', 'reset'] as const)
    router.post(
      kind === 'verify' ? '/verification/request' : '/password/forgot',
      limit,
      run(async (req, res) => {
        const started = performance.now(),
          minimum = 100 + Math.random() * 50;
        const email = emailSchema.parse(req.body.email);
        if (!configuredMail)
          throw new HttpError(503, 'EMAIL_UNAVAILABLE', 'Email delivery has not been configured.');
        const user = await db.collection('users').findOne({ email });
        if (user && (kind !== 'verify' || !user.emailVerified)) await send(user, kind);
        await new Promise((done) =>
          setTimeout(done, Math.max(0, minimum - (performance.now() - started))),
        );
        res.json(generic);
      }),
    );
  const verifyAttempts = rateLimit({
    store: new MongoRateLimitStore(db, 'verification-code'),
    windowMs: 15 * 60 * 1000,
    limit: 10,
    keyGenerator: (req) =>
      hash(
        String(req.body.email ?? '')
          .trim()
          .toLowerCase(),
      ),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: {
        code: 'VERIFICATION_RATE_LIMITED',
        message: 'Too many code attempts. Please wait before trying again.',
      },
    },
  });
  async function consumeCode(
    kind: 'verify' | 'reset',
    email: string,
    code: string,
    mongoSession?: import('mongodb').ClientSession,
  ) {
    const proof = await db
      .collection('account_tokens')
      .findOneAndUpdate(
        { email, kind, method: 'code', attempts: { $lt: 5 }, expiresAt: { $gt: new Date() } },
        { $inc: { attempts: 1 } },
        { session: mongoSession, returnDocument: 'before' },
      );
    if (!proof) return null;
    const expected = createHmac('sha256', config.secret)
      .update(proof.tokenHash + ':' + code)
      .digest();
    const stored = Buffer.from(proof.codeHash, 'hex');
    return stored.length === expected.length && timingSafeEqual(stored, expected) ? proof : null;
  }
  router.post(
    '/verification/confirm',
    limit,
    verifyAttempts,
    run(async (req, res) => {
      const { email, code, signIn, password } = z
        .object({
          email: emailSchema,
          code: z.string().regex(/^\d{6}$/),
          signIn: z.boolean().optional(),
          password: passwordSchema.optional(),
        })
        .parse(req.body);
      const user = await db.collection('users').findOne({ email });
      const pending =
        signIn && typeof req.cookies.verification === 'string'
          ? await db.collection('account_tokens').findOne({
              tokenHash: hash(req.cookies.verification),
              kind: 'pending-login',
              userId: user?.id,
              authVersion: user?.authVersion ?? 0,
              expiresAt: { $gt: new Date() },
            })
          : null;
      if (
        signIn &&
        !pending &&
        (!password ||
          !user?.passwordHash ||
          !(await passwords.compare(password, user.passwordHash)))
      )
        throw new HttpError(
          401,
          'VERIFICATION_SESSION_EXPIRED',
          'Enter your account password with the code to finish signing in.',
        );
      const confirmed = await transaction(db, async (mongoSession) => {
        const proof = await consumeCode('verify', email, code, mongoSession);
        if (!proof) return false;
        if (
          pending &&
          !(await db
            .collection('account_tokens')
            .findOneAndDelete({ _id: pending._id }, { session: mongoSession }))
        )
          throw new HttpError(401, 'VERIFICATION_SESSION_EXPIRED', 'Please sign in again.');
        const updated = await db.collection('users').updateOne(
          {
            id: proof.userId,
            email,
            ...(signIn
              ? { $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, user?.authVersion ?? 0] } }
              : {}),
          },
          { $set: { emailVerified: true, emailVerifiedAt: new Date() } },
          { session: mongoSession },
        );
        if (!updated.matchedCount)
          throw new HttpError(401, 'SESSION_EXPIRED', 'Credentials changed. Please sign in again.');
        await db
          .collection('account_tokens')
          .deleteMany({ userId: proof.userId, kind: 'verify' }, { session: mongoSession });
        return true;
      });
      if (!confirmed)
        throw new HttpError(
          400,
          'CODE_INVALID',
          'This code is incorrect, expired, or has too many attempts. Request a new code.',
        );
      if (signIn) {
        const result = await session(publicUser({ ...user, emailVerified: true }), res);
        res.clearCookie('verification', clearPendingCookie);
        res.json({ ...(result as object), message: 'Email verified. Welcome to SyncTeam.' });
      } else res.json({ message: 'Email verified. You can sign in now.' });
    }),
  );
  router.post(
    '/password/reset',
    limit,
    verifyAttempts,
    run(async (req, res) => {
      const input = z
        .union([
          z.object({
            email: emailSchema,
            code: z.string().regex(/^\d{6}$/),
            password: passwordSchema,
          }),
          z.object({ token: tokenSchema, password: passwordSchema }),
        ])
        .parse(req.body);
      const passwordHash = await passwords.hash(input.password, 12);
      const changed = await transaction(db, async (mongoSession) => {
        const proof =
          'code' in input
            ? await consumeCode('reset', input.email, input.code, mongoSession)
            : await db.collection('account_tokens').findOneAndDelete(
                {
                  tokenHash: hash(input.token),
                  kind: 'reset',
                  method: { $ne: 'code' },
                  expiresAt: { $gt: new Date() },
                },
                { session: mongoSession },
              );
        if (!proof) return null;
        const user = await db.collection('users').findOneAndUpdate(
          { id: proof.userId },
          {
            $set: {
              passwordHash,
              passwordChangedAt: new Date(),
              ...('code' in input ? { emailVerified: true, emailVerifiedAt: new Date() } : {}),
            },
            $inc: { authVersion: 1 },
          },
          { session: mongoSession, returnDocument: 'after' },
        );
        await db
          .collection('account_tokens')
          .deleteMany(
            { userId: proof.userId, kind: { $in: ['reset', 'verify', 'pending-login'] } },
            { session: mongoSession },
          );
        await revoke(proof.userId, mongoSession);
        return user;
      });
      if (!changed)
        throw new HttpError(
          400,
          'CODE_INVALID',
          'This code or reset link is incorrect, expired, or has too many attempts. Request a new code.',
        );
      if ('code' in input) {
        const result = await session(publicUser(changed), res);
        res.clearCookie('verification', clearPendingCookie);
        res.json({ ...(result as object), message: 'Password changed. Welcome to SyncTeam.' });
        return;
      }
      res.clearCookie('refresh', {
        path: '/api/v1/auth',
        httpOnly: true,
        secure: config.production,
        sameSite: 'strict',
      });
      res.json({ message: 'Password changed. Sign in again on your devices.' });
    }),
  );
  const cipherKey = createHash('sha256').update(config.secret).digest();
  function encrypt(value: string) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', cipherKey, iv);
    const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64url');
  }
  function decrypt(value: string) {
    const b = Buffer.from(value, 'base64url'),
      cipher = createDecipheriv('aes-256-gcm', cipherKey, b.subarray(0, 12));
    cipher.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString('utf8');
  }
  const oauthCookie = {
    httpOnly: true,
    secure: config.production,
    sameSite: 'lax' as const,
    path: '/api/v1/auth/oauth',
    maxAge: 600000,
  };
  async function accountIdentity(req: Request) {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    let user: Identity;
    try {
      user = verifyToken(token ?? '');
      await authorizeSession(db, user);
    } catch {
      throw new HttpError(401, 'UNAUTHORIZED', 'Sign in before linking a provider.');
    }
    if (user.guestBoardId)
      throw new HttpError(403, 'GUEST_READ_ONLY', 'Guests cannot link accounts.');
    return user;
  }
  router.get(
    '/oauth/connections',
    limit,
    run(async (req, res) => {
      const user = await accountIdentity(req);
      const identities = await db
        .collection('oauth_identities')
        .find({ userId: user.id }, { projection: { _id: 0, provider: 1 } })
        .toArray();
      res.set('Cache-Control', 'no-store').json({
        providers: providerSchema.options.filter((provider) =>
          identities.some((identity) => identity.provider === provider),
        ),
      });
    }),
  );
  async function start(req: any, res: Response, linked?: Identity) {
    const provider = providerSchema.parse(req.params.provider),
      cfg = providerConfig(provider);
    if (!cfg.id || !cfg.secret)
      throw new HttpError(
        503,
        'OAUTH_UNAVAILABLE',
        `${provider === 'google' ? 'Google' : 'GitHub'} sign-in is not configured.`,
      );
    const state = secretToken(),
      browser = secretToken(),
      verifier = secretToken();
    const next =
      typeof req.query.next === 'string' &&
      /^\/(?:dashboard|account|create|board\/[a-zA-Z0-9-]+|invite\/[a-zA-Z0-9_-]+)$/.test(
        req.query.next,
      )
        ? req.query.next
        : '/dashboard';
    await db.collection('oauth_states').insertOne({
      stateHash: hash(state),
      browserHash: hash(browser),
      provider,
      verifier: encrypt(verifier),
      next,
      linked: linked ? { id: linked.id, sessionId: linked.sessionId } : undefined,
      expiresAt: new Date(Date.now() + 600000),
    });
    res.cookie('oauth_browser', browser, oauthCookie);
    const url = new URL(
      provider === 'google'
        ? 'https://accounts.google.com/o/oauth2/v2/auth'
        : 'https://github.com/login/oauth/authorize',
    );
    url.search = new URLSearchParams({
      client_id: cfg.id,
      redirect_uri: cfg.redirect,
      response_type: 'code',
      scope: provider === 'google' ? 'openid email profile' : 'read:user user:email',
      state,
      code_challenge: hashBuffer(verifier),
      code_challenge_method: 'S256',
    }).toString();
    return url.href;
  }
  router.get(
    '/oauth/:provider/start',
    limit,
    run(async (req, res) => res.redirect(await start(req, res))),
  );
  router.post(
    '/oauth/:provider/link',
    limit,
    run(async (req, res) => {
      const user = await accountIdentity(req);
      res.json({ url: await start(req, res, user) });
    }),
  );
  async function json(url: string, init: RequestInit) {
    const result = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if (!result.ok)
      throw new HttpError(
        502,
        'OAUTH_PROVIDER_ERROR',
        'The sign-in provider could not complete this request.',
      );
    const text = await result.text();
    if (text.length > 128000)
      throw new HttpError(502, 'OAUTH_PROVIDER_ERROR', 'Invalid provider response.');
    return JSON.parse(text);
  }
  router.get(
    '/oauth/:provider/callback',
    limit,
    run(async (req, res) => {
      const provider = providerSchema.parse(req.params.provider),
        cfg = providerConfig(provider);
      const state = tokenSchema.parse(req.query.state),
        browser = req.cookies.oauth_browser;
      if (typeof browser !== 'string')
        throw new HttpError(
          400,
          'OAUTH_STATE_INVALID',
          'This sign-in request expired. Please start again.',
        );
      const proof = await db.collection('oauth_states').findOneAndDelete({
        provider,
        stateHash: hash(state),
        browserHash: hash(browser),
        expiresAt: { $gt: new Date() },
      });
      res.clearCookie('oauth_browser', {
        httpOnly: oauthCookie.httpOnly,
        secure: oauthCookie.secure,
        sameSite: oauthCookie.sameSite,
        path: oauthCookie.path,
      });
      if (!proof)
        throw new HttpError(
          400,
          'OAUTH_STATE_INVALID',
          'This sign-in request expired. Please start again.',
        );
      res.locals.oauthLinked = !!proof.linked;
      if (req.query.error)
        return res.redirect(
          new URL(`${proof.linked ? '/account' : '/signin'}?oauthError=cancelled`, config.origin)
            .href,
        );
      const code = z.string().min(1).max(2048).parse(req.query.code);
      const result = await json(
        provider === 'google'
          ? 'https://oauth2.googleapis.com/token'
          : 'https://github.com/login/oauth/access_token',
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            client_id: cfg.id!,
            client_secret: cfg.secret!,
            code,
            grant_type: 'authorization_code',
            redirect_uri: cfg.redirect,
            code_verifier: decrypt(proof.verifier),
          }),
        },
      );
      if (typeof result.access_token !== 'string' || result.error)
        throw new HttpError(
          502,
          'OAUTH_PROVIDER_ERROR',
          'The provider rejected the authorization code.',
        );
      const headers = {
        Authorization: `Bearer ${result.access_token}`,
        Accept: 'application/json',
        'User-Agent': 'SyncTeam',
      };
      let subject: string, email: string, name: string;
      if (provider === 'google') {
        const profile = await json('https://openidconnect.googleapis.com/v1/userinfo', { headers });
        if (profile.email_verified !== true)
          throw new HttpError(403, 'EMAIL_UNVERIFIED', 'Verify your email with Google first.');
        subject = z.string().min(1).max(255).parse(profile.sub);
        email = emailSchema.parse(profile.email);
        name = z.string().min(1).max(60).catch('Team member').parse(profile.name);
      } else {
        const profile = await json('https://api.github.com/user', { headers });
        const emails = await json('https://api.github.com/user/emails', { headers });
        const verified = Array.isArray(emails)
          ? emails.find((e) => e.primary && e.verified)
          : undefined;
        if (!verified)
          throw new HttpError(
            403,
            'EMAIL_UNVERIFIED',
            'Add a verified primary email to GitHub first.',
          );
        subject = String(z.number().int().positive().parse(profile.id));
        email = emailSchema.parse(verified.email);
        name = String(profile.name || profile.login).slice(0, 60);
      }
      let user: any;
      await transaction(db, async (mongoSession) => {
        const identity = await db
          .collection('oauth_identities')
          .findOne({ provider, subject }, { session: mongoSession });
        if (proof.linked) {
          if (!proof.linked.sessionId)
            throw new HttpError(401, 'SESSION_EXPIRED', 'Sign in again before linking.');
          const active = await db
            .collection('refresh_families')
            .findOneAndUpdate(
              { family: proof.linked.sessionId, revoked: false, expiresAt: { $gt: new Date() } },
              { $inc: { linkFence: 1 } },
              { session: mongoSession, returnDocument: 'after' },
            );
          user = await db
            .collection('users')
            .findOne({ id: proof.linked.id }, { session: mongoSession });
          if (!active || !user || user.email !== email)
            throw new HttpError(
              403,
              'OAUTH_LINK_DENIED',
              'Use the same verified email as your SyncTeam account.',
            );
          if (identity && identity.userId !== user.id)
            throw new HttpError(
              409,
              'OAUTH_LINK_DENIED',
              'This provider identity is already linked.',
            );
        } else if (identity) {
          user = await db
            .collection('users')
            .findOne({ id: identity.userId }, { session: mongoSession });
          if (user && user.email !== email)
            throw new HttpError(
              403,
              'OAUTH_EMAIL_CHANGED',
              'Use the verified email linked to your SyncTeam account.',
            );
        } else {
          if (await db.collection('users').findOne({ email }, { session: mongoSession }))
            throw new HttpError(
              409,
              'OAUTH_LINK_REQUIRED',
              'Sign in with your password, then link this provider from Account settings.',
            );
          user = {
            id: randomUUID(),
            email,
            displayName: name,
            avatarColor: '#7c5cdb',
            emailVerified: true,
            emailVerifiedAt: new Date(),
            createdAt: new Date(),
          };
          await db.collection('users').insertOne(user, { session: mongoSession });
        }
        if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'This account is unavailable.');
        if (!identity)
          await db
            .collection('oauth_identities')
            .insertOne(
              { provider, subject, userId: user.id, createdAt: new Date() },
              { session: mongoSession },
            );
        await db
          .collection('users')
          .updateOne(
            { id: user.id },
            { $set: { emailVerified: true, emailVerifiedAt: new Date() } },
            { session: mongoSession },
          );
        user.emailVerified = true;
      });
      if (!proof.linked) await session(publicUser(user), res);
      res.redirect(new URL(proof.linked ? '/account' : proof.next, config.origin).href);
    }),
  );
  router.use((error: any, req: Request, res: Response, next: NextFunction) => {
    if (req.path.endsWith('/callback') && req.headers.accept?.includes('text/html')) {
      const code = error instanceof HttpError ? error.code : 'OAUTH_PROVIDER_ERROR';
      res.redirect(
        new URL(
          `${res.locals.oauthLinked ? '/account' : '/signin'}?oauthError=${encodeURIComponent(code)}`,
          config.origin,
        ).href,
      );
      return;
    }
    next(error);
  });
  return {
    router,
    sendVerification: (user: any) => send(user, 'verify'),
    beginVerification,
    configuredMail,
    close: () => relay.close(),
  };
}
function hashBuffer(value: string) {
  return createHash('sha256').update(value).digest('base64url');
}
