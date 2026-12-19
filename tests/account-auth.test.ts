import { beforeAll, afterAll, afterEach, describe, it, expect, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { createServer, type Server } from 'node:net';
import { randomUUID, createHmac } from 'node:crypto';
import { resolve } from 'node:path';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { ensureIndexes, hash } from '@syncteam/server';
import { createApp } from '../apps/api/src/app';
import { AccountMailRelay } from '../apps/api/src/account-mail';
import { createSyncServer } from '../apps/sync/src/server';
import { WebSocket } from 'ws';
let mongo: MongoMemoryReplSet, client: MongoClient, smtp: Server, app: ReturnType<typeof createApp>;
const messages: string[] = [],
  origin = 'http://localhost:5173';
const envKeys = [
  'NODE_ENV',
  'JWT_SECRET',
  'WEB_ORIGIN',
  'AUTH_RATE_LIMIT',
  'SMTP_URL',
  'INVITE_FROM',
  'REQUIRE_EMAIL_VERIFICATION',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'REDIS_URL',
];
const previousEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
beforeAll(async () => {
  smtp = createServer((socket) => {
    socket.write('220 local test SMTP\r\n');
    let buffer = '',
      data = false,
      body = '';
    socket.on('data', (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line === '.') {
            messages.push(body.replace(/=\r\n/g, '').replace(/=3D/g, '='));
            body = '';
            data = false;
            socket.write('250 accepted\r\n');
          } else body += line + '\r\n';
        } else if (line.startsWith('EHLO')) socket.write('250 local\r\n');
        else if (line === 'DATA') {
          data = true;
          socket.write('354 continue\r\n');
        } else if (line === 'QUIT') {
          socket.end('221 bye\r\n');
        } else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>((done) => smtp.listen(0, '127.0.0.1', done));
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'account-test-secret-over-thirty-two-characters',
    WEB_ORIGIN: origin,
    AUTH_RATE_LIMIT: '1000',
    SMTP_URL: `smtp://127.0.0.1:${(smtp.address() as { port: number }).port}`,
    INVITE_FROM: 'SyncTeam <test@example.com>',
    REQUIRE_EMAIL_VERIFICATION: '1',
    GOOGLE_CLIENT_ID: 'test-google',
    GOOGLE_CLIENT_SECRET: 'google-test-secret',
    GITHUB_CLIENT_ID: 'test-github',
    GITHUB_CLIENT_SECRET: 'github-test-secret',
  });
  delete process.env.REDIS_URL;
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('account-tests')).connect();
  await ensureIndexes(client.db());
  app = createApp(client.db());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await app?.locals.close?.();
  await client?.close();
  await mongo?.stop();
  await new Promise<void>((done) => smtp.close(() => done()));
  for (const [key, value] of previousEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});
async function proof(kind: 'verify-email' | 'reset-password') {
  const target = await client
    .db()
    .collection('account_tokens')
    .find({ kind: kind === 'verify-email' ? 'verify' : 'reset' })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
  const start = Date.now();
  while (Date.now() - start < 15000) {
    for (const message of [...messages].reverse()) {
      if (kind === 'verify-email') {
        const code = message.match(/verification code is: (\d{6})/)?.[1];
        if (
          code &&
          createHmac('sha256', process.env.JWT_SECRET!)
            .update(target!.tokenHash + ':' + code)
            .digest('hex') === target?.codeHash
        )
          return code;
      } else {
        const code = message.match(/password reset code is: (\d{6})/)?.[1];
        if (
          code &&
          createHmac('sha256', process.env.JWT_SECRET!)
            .update(target!.tokenHash + ':' + code)
            .digest('hex') === target?.codeHash
        )
          return code;
      }
    }
    await new Promise((done) => setTimeout(done, 20));
  }
  throw new Error('The test verification/recovery email was not delivered');
}
function responseCookies(response: { headers: Record<string, unknown> }): string[] {
  const value = response.headers['set-cookie'];
  return Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
}
async function register() {
  const email = `${randomUUID()}@example.com`;
  const r = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, password: 'a good original password', displayName: 'Test account' })
    .expect(201);
  return {
    email,
    ...r.body,
    pendingCookie: responseCookies(r).find((cookie: string) => cookie.startsWith('verification=')),
  };
}
async function verified() {
  const u = await register();
  await request(app)
    .post('/api/v1/auth/verification/confirm')
    .send({ email: u.email, code: await proof('verify-email') })
    .expect(200);
  const signed = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: u.email, password: 'a good original password' })
    .expect(200);
  return { ...u, token: signed.body.accessToken, cookie: signed.headers['set-cookie'][0] };
}
async function oauth(provider: 'google' | 'github', token?: string) {
  const r = token
    ? await request(app)
        .post(`/api/v1/auth/oauth/${provider}/link`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
    : await request(app).get(`/api/v1/auth/oauth/${provider}/start?next=/create`).expect(302);
  return {
    state: new URL(token ? r.body.url : r.headers.location).searchParams.get('state')!,
    cookie: r.headers['set-cookie'][0],
    url: new URL(token ? r.body.url : r.headers.location),
  };
}
function google(email: string, subject: string = randomUUID()) {
  return vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.includes('/token')
              ? { access_token: 'provider-only-test-token' }
              : { sub: subject, email, email_verified: true, name: 'Provider account' },
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    ),
  );
}
describe('account verification, recovery and OAuth', () => {
  it('finishes signup in the initiating browser only after its code is confirmed', async () => {
    const u = await register(),
      code = await proof('verify-email');
    expect(u.verificationSession).toBe(true);
    expect(u.pendingCookie).toContain('HttpOnly');
    expect(u.accessToken).toBeUndefined();
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: u.email, code, signIn: true })
      .expect(401);
    const unrelated = await register();
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .set('Cookie', unrelated.pendingCookie)
      .send({ email: u.email, code, signIn: true })
      .expect(401);
    const complete = await request(app)
      .post('/api/v1/auth/verification/confirm')
      .set('Cookie', u.pendingCookie)
      .send({ email: u.email, code, signIn: true })
      .expect(200);
    expect(complete.body.user.emailVerified).toBe(true);
    expect(responseCookies(complete).some((cookie: string) => cookie.startsWith('refresh='))).toBe(
      true,
    );
    await request(app)
      .get('/api/v1/boards')
      .set('Authorization', `Bearer ${complete.body.accessToken}`)
      .expect(200);
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .set('Cookie', u.pendingCookie)
      .send({ email: u.email, code, signIn: true })
      .expect(401);
  });
  it('offers password fallback without consuming the code when a pending login expires', async () => {
    const u = await register(),
      code = await proof('verify-email');
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'a good original password' })
      .expect(200);
    const cookie = responseCookies(login).find((cookie: string) =>
      cookie.startsWith('verification='),
    );
    if (!cookie) throw new Error('Unverified login must create its restricted verification cookie');
    await client
      .db()
      .collection('account_tokens')
      .updateMany(
        { userId: u.user.id, kind: 'pending-login' },
        { $set: { expiresAt: new Date(0) } },
      );
    const expired = await request(app)
      .post('/api/v1/auth/verification/confirm')
      .set('Cookie', cookie)
      .send({ email: u.email, code, signIn: true })
      .expect(401);
    expect(expired.body.error.code).toBe('VERIFICATION_SESSION_EXPIRED');
    expect(
      (
        await client
          .db()
          .collection('account_tokens')
          .findOne({ userId: u.user.id, kind: 'verify' })
      )?.attempts,
    ).toBe(0);
    const complete = await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: u.email, code, signIn: true, password: 'a good original password' })
      .expect(200);
    expect(complete.body.accessToken).toBeTruthy();
  });
  it('locks guessed reset codes, replaces them on resend, and signs in after code-based recovery', async () => {
    const u = await register();
    await request(app).post('/api/v1/auth/password/forgot').send({ email: u.email }).expect(200);
    const code = await proof('reset-password'),
      wrong = code === '000000' ? '111111' : '000000';
    const reset = (value: string) =>
      request(app)
        .post('/api/v1/auth/password/reset')
        .send({ email: u.email, code: value, password: 'replacement recovery password' });
    for (let i = 0; i < 5; i++) await reset(wrong).expect(400);
    await reset(code).expect(400);
    expect((await client.db().collection('users').findOne({ id: u.user.id }))?.emailVerified).toBe(
      false,
    );
    await client
      .db()
      .collection<any>('auth_mail_limits')
      .updateOne({ _id: `reset:${u.user.id}` }, { $set: { expiresAt: new Date(0) } });
    await request(app).post('/api/v1/auth/password/forgot').send({ email: u.email }).expect(200);
    const fresh = await proof('reset-password');
    if (fresh !== code) await reset(code).expect(400);
    const complete = await reset(fresh).expect(200);
    expect(complete.body.user.emailVerified).toBe(true);
    expect(complete.body.accessToken).toBeTruthy();
    expect(
      await client
        .db()
        .collection('account_tokens')
        .countDocuments({ userId: u.user.id, kind: 'pending-login' }),
    ).toBe(0);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'a good original password' })
      .expect(401);
  });
  it('rejects an expired reset code without issuing a session or changing the password', async () => {
    const u = await verified();
    await request(app).post('/api/v1/auth/password/forgot').send({ email: u.email }).expect(200);
    const code = await proof('reset-password');
    await client
      .db()
      .collection('account_tokens')
      .updateOne({ userId: u.user.id, kind: 'reset' }, { $set: { expiresAt: new Date(0) } });
    const rejected = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ email: u.email, code, password: 'must not replace password' })
      .expect(400);
    expect(rejected.headers['set-cookie']).toBeUndefined();
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'a good original password' })
      .expect(200);
  });
  it('accepts leading-zero codes only for the addressed account', async () => {
    const u = await register();
    const stored = await client
      .db()
      .collection('account_tokens')
      .findOne({ userId: u.user.id, kind: 'verify' });
    await client
      .db()
      .collection('account_tokens')
      .updateOne(
        { userId: u.user.id, kind: 'verify' },
        {
          $set: {
            codeHash: createHmac('sha256', process.env.JWT_SECRET!)
              .update(stored!.tokenHash + ':012345')
              .digest('hex'),
          },
        },
      );
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: `${randomUUID()}@example.com`, code: '012345' })
      .expect(400);
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: u.email, code: '012345' })
      .expect(200);
  });
  it('refuses an already issued WebSocket ticket when its account is unverified', async () => {
    process.env.REQUIRE_EMAIL_VERIFICATION = '0';
    let service: Awaited<ReturnType<typeof createSyncServer>> | undefined,
      socket: WebSocket | undefined;
    try {
      const r = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: `${randomUUID()}@example.com`,
          password: 'socket legacy password',
          displayName: 'Socket',
        })
        .expect(201);
      const board = await request(app)
        .post('/api/v1/boards')
        .set('Authorization', `Bearer ${r.body.accessToken}`)
        .send({ title: 'Unverified socket' })
        .expect(201);
      const ticket = await request(app)
        .post(`/api/v1/boards/${board.body.board.id}/ticket`)
        .set('Authorization', `Bearer ${r.body.accessToken}`)
        .send({})
        .expect(200);
      process.env.REQUIRE_EMAIL_VERIFICATION = '1';
      service = await createSyncServer(client.db());
      await new Promise<void>((done) => service!.http.listen(0, '127.0.0.1', done));
      const port = (service.http.address() as { port: number }).port;
      const status = await new Promise<number | undefined>((done, reject) => {
        socket = new WebSocket(
          `ws://127.0.0.1:${port}/ws?boardId=${board.body.board.id}&ticket=${ticket.body.ticket}`,
          { origin },
        );
        socket.on('error', () => {});
        socket.on('open', () => reject(new Error('An unverified account entered a canvas')));
        socket.on('unexpected-response', (_request, response) => {
          response.resume();
          done(response.statusCode);
        });
      });
      expect(status).toBe(403);
    } finally {
      process.env.REQUIRE_EMAIL_VERIFICATION = '1';
      socket?.terminate();
      await service?.close();
    }
  });
  it('expires codes and replaces earlier codes when a resend is accepted', async () => {
    const u = await register(),
      old = await proof('verify-email');
    await client
      .db()
      .collection('account_tokens')
      .updateOne({ userId: u.user.id, kind: 'verify' }, { $set: { expiresAt: new Date(0) } });
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: u.email, code: old })
      .expect(400);
    await client
      .db()
      .collection<any>('auth_mail_limits')
      .updateOne({ _id: `verify:${u.user.id}` }, { $set: { expiresAt: new Date(0) } });
    await request(app)
      .post('/api/v1/auth/verification/request')
      .send({ email: u.email })
      .expect(200);
    const fresh = await proof('verify-email');
    if (fresh !== old)
      await request(app)
        .post('/api/v1/auth/verification/confirm')
        .send({ email: u.email, code: old })
        .expect(400);
    expect(
      await client
        .db()
        .collection('account_tokens')
        .countDocuments({ userId: u.user.id, kind: 'verify' }),
    ).toBe(1);
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: u.email, code: fresh })
      .expect(200);
  });
  it('persists five incorrect attempts and allows only one concurrent successful confirmation', async () => {
    const u = await register(),
      code = await proof('verify-email'),
      wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++)
      await request(app)
        .post('/api/v1/auth/verification/confirm')
        .send({ email: u.email, code: wrong })
        .expect(400);
    expect(
      (
        await client
          .db()
          .collection('account_tokens')
          .findOne({ userId: u.user.id, kind: 'verify' })
      )?.attempts,
    ).toBe(5);
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: u.email, code })
      .expect(400);
    expect((await client.db().collection('users').findOne({ email: u.email }))?.emailVerified).toBe(
      false,
    );
    await client
      .db()
      .collection<any>('auth_mail_limits')
      .updateOne({ _id: `verify:${u.user.id}` }, { $set: { expiresAt: new Date(0) } });
    await request(app)
      .post('/api/v1/auth/verification/request')
      .send({ email: u.email })
      .expect(200);
    const fresh = await proof('verify-email');
    const statuses = await Promise.all(
      [1, 2].map(
        async () =>
          (
            await request(app)
              .post('/api/v1/auth/verification/confirm')
              .send({ email: u.email, code: fresh })
          ).status,
      ),
    );
    expect(statuses.sort()).toEqual([200, 400]);
  });
  it('shares resend cooldowns and guessing limits across API replicas', async () => {
    const other = createApp(client.db());
    try {
      const u = await register(),
        code = await proof('verify-email'),
        wrong = code === '000000' ? '111111' : '000000';
      const original = await client
        .db()
        .collection('account_tokens')
        .findOne({ userId: u.user.id, kind: 'verify' });
      await Promise.all(
        [app, other].map((a) =>
          request(a).post('/api/v1/auth/verification/request').send({ email: u.email }).expect(200),
        ),
      );
      expect(
        (
          await client
            .db()
            .collection('account_tokens')
            .findOne({ userId: u.user.id, kind: 'verify' })
        )?.tokenHash,
      ).toBe(original?.tokenHash);
      for (let i = 0; i < 10; i++)
        await request(i % 2 ? app : other)
          .post('/api/v1/auth/verification/confirm')
          .send({ email: u.email, code: wrong })
          .expect(400);
      await request(other)
        .post('/api/v1/auth/verification/confirm')
        .send({ email: u.email, code })
        .expect(429);
    } finally {
      await other.locals.close();
    }
  });
  it('keeps old unverified sessions and reset links from bypassing verification', async () => {
    process.env.REQUIRE_EMAIL_VERIFICATION = '0';
    const email = `${randomUUID()}@example.com`;
    let legacy: any;
    try {
      legacy = await request(app)
        .post('/api/v1/auth/register')
        .send({ email, password: 'original unverified password', displayName: 'Legacy' })
        .expect(201);
    } finally {
      process.env.REQUIRE_EMAIL_VERIFICATION = '1';
    }
    await request(app)
      .get('/api/v1/boards')
      .set('Authorization', `Bearer ${legacy.body.accessToken}`)
      .expect(403);
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', legacy.headers['set-cookie'][0])
      .expect(403);
    const legacyReset = randomUUID().replaceAll('-', '') + 'abcdefghijk';
    await client
      .db()
      .collection('account_tokens')
      .insertOne({
        tokenHash: hash(legacyReset),
        kind: 'reset',
        userId: legacy.body.user.id,
        expiresAt: new Date(Date.now() + 60000),
      });
    await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: legacyReset, password: 'new unverified password' })
      .expect(200);
    expect((await client.db().collection('users').findOne({ email }))?.emailVerified).toBe(false);
    const result = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'new unverified password' })
      .expect(200);
    expect(result.body.verificationRequired).toBe(true);
    expect(result.body.accessToken).toBeUndefined();
    expect(responseCookies(result).some((cookie: string) => cookie.startsWith('refresh='))).toBe(
      false,
    );
  });
  it('requires verification by default and fails closed when no email sender is available', async () => {
    delete process.env.REQUIRE_EMAIL_VERIFICATION;
    const savedSmtp = process.env.SMTP_URL,
      savedPassword = process.env.SMTP_PASSWORD;
    let unavailable: ReturnType<typeof createApp> | undefined;
    try {
      const u = await register();
      expect(u.verificationRequired).toBe(true);
      expect(u.accessToken).toBeUndefined();
      process.env.SMTP_URL = '';
      process.env.SMTP_PASSWORD = '';
      unavailable = createApp(client.db());
      const email = `${randomUUID()}@example.com`;
      await request(unavailable)
        .post('/api/v1/auth/register')
        .send({ email, password: 'no sender configured password', displayName: 'No mail' })
        .expect(503);
      expect(await client.db().collection('users').countDocuments({ email })).toBe(0);
    } finally {
      await unavailable?.locals.close();
      process.env.SMTP_URL = savedSmtp;
      if (savedPassword === undefined) delete process.env.SMTP_PASSWORD;
      else process.env.SMTP_PASSWORD = savedPassword;
      process.env.REQUIRE_EMAIL_VERIFICATION = '1';
    }
  });
  it('recovers encrypted email jobs after relay restart and retries failed delivery once', async () => {
    const db = client.db('account-mail-restart'),
      secret = 'isolated relay encryption secret';
    const queued = new AccountMailRelay(db, async () => 'failed', secret, false);
    await queued.enqueue(
      { tokenHash: hash('private proof'), expiresAt: new Date(Date.now() + 60000) },
      { email: 'relay@example.com', subject: 'Verify', text: 'private proof' },
    );
    await queued.close();
    const saved = await db.collection('account_tokens').findOne({});
    expect(JSON.stringify(saved)).not.toContain('private proof');
    const failed = new AccountMailRelay(db, async () => 'failed', secret, true);
    await expect
      .poll(async () => (await db.collection('account_tokens').findOne({}))?.deliveryStatus)
      .toBe('retry');
    await failed.close();
    await db.collection('account_tokens').updateOne({}, { $set: { deliveryNext: new Date(0) } });
    const received: string[] = [];
    const resumed = new AccountMailRelay(
      db,
      async (_email, _subject, text) => {
        received.push(text);
        return 'sent';
      },
      secret,
      true,
    );
    try {
      await expect
        .poll(async () => (await db.collection('account_tokens').findOne({}))?.deliveryStatus)
        .toBe('sent');
      expect(received).toEqual(['private proof']);
      expect((await db.collection('account_tokens').findOne({}))?.deliveryCipher).toBeUndefined();
    } finally {
      await resumed.close();
    }
  });
  it('leases email work across replicas and never sends expired or corrupt messages', async () => {
    const db = client.db('account-mail-concurrent'),
      secret = 'isolated concurrent relay secret';
    const queued = new AccountMailRelay(db, async () => 'failed', secret, false);
    for (const [text, expiresAt] of [
      ['valid', new Date(Date.now() + 60000)],
      ['expired', new Date(0)],
    ] as const)
      await queued.enqueue(
        { tokenHash: hash(text), expiresAt },
        { email: 'relay@example.com', subject: 'Verify', text },
      );
    await queued.close();
    await db.collection('account_tokens').insertOne({
      deliveryCipher: 'tampered',
      deliveryAttempts: 5,
      deliveryStatus: 'pending',
      deliveryNext: new Date(0),
      expiresAt: new Date(Date.now() + 60000),
    });
    const received: string[] = [];
    const deliver = async (_email: string, _subject: string, text: string) => {
      received.push(text);
      await new Promise((done) => setTimeout(done, 100));
      return 'sent';
    };
    const relays = [
      new AccountMailRelay(db, deliver, secret, true),
      new AccountMailRelay(db, deliver, secret, true),
    ];
    try {
      await expect
        .poll(() => db.collection('account_tokens').countDocuments({ deliveryStatus: 'failed' }))
        .toBe(1);
      await expect
        .poll(() => db.collection('account_tokens').countDocuments({ deliveryStatus: 'sent' }))
        .toBe(1);
      expect(received).toEqual(['valid']);
      expect(
        await db
          .collection('account_tokens')
          .countDocuments({ tokenHash: hash('expired'), deliveryStatus: 'pending' }),
      ).toBe(1);
    } finally {
      await Promise.all(relays.map((relay) => relay.close()));
    }
  });
  it('renews a slow delivery lease and fences completion of a replaced email', async () => {
    const db = client.db('account-mail-slow'),
      secret = 'isolated slow relay secret';
    let release!: () => void, releaseNew!: () => void;
    const delivered: string[] = [];
    const deliver = async (_email: string, _subject: string, text: string) => {
      delivered.push(text);
      await new Promise<void>((done) => {
        if (text === 'old code') release = done;
        else releaseNew = done;
      });
      return 'sent';
    };
    const first = new AccountMailRelay(db, deliver, secret, true);
    let second: AccountMailRelay | undefined;
    const proof = { _id: 'verify:slow-user', expiresAt: new Date(Date.now() + 60000) };
    try {
      await first.enqueue(proof, {
        email: 'relay@example.com',
        subject: 'Verify',
        text: 'old code',
      });
      await expect.poll(() => delivered.length).toBe(1);
      const claimed = await db.collection('account_tokens').findOne({});
      await expect
        .poll(
          async () => {
            const current = await db.collection('account_tokens').findOne({});
            return current!.deliveryLeaseUntil > claimed!.deliveryLeaseUntil;
          },
          { timeout: 15000 },
        )
        .toBe(true);
      second = new AccountMailRelay(db, deliver, secret, true);
      await second.enqueue(proof, {
        email: 'relay@example.com',
        subject: 'Verify',
        text: 'new code',
      });
      await expect.poll(() => delivered.length).toBe(2);
      const replacement = await db.collection('account_tokens').findOne({});
      release();
      await first.close();
      const stillSending = await db.collection('account_tokens').findOne({});
      expect(stillSending?.deliveryStatus).toBe('sending');
      expect(stillSending?.deliveryLease).toBe(replacement?.deliveryLease);
      expect(stillSending?.deliveryCipher).toBeDefined();
      releaseNew();
      await expect
        .poll(async () => (await db.collection('account_tokens').findOne({}))?.deliveryStatus)
        .toBe('sent');
      expect(delivered).toEqual(['old code', 'new code']);
      const saved = await db.collection('account_tokens').findOne({});
      expect(saved?.deliveryAttempts).toBe(1);
      expect(saved?.deliveryStatus).toBe('sent');
      expect(saved?.deliveryCipher).toBeUndefined();
    } finally {
      release?.();
      releaseNew?.();
      await Promise.all([first.close(), second?.close()]);
    }
  });
  it('does not authenticate an OAuth-only account through the fallback password hash', async () => {
    await client.db().collection('users').insertOne({
      id: randomUUID(),
      email: 'oauth-only@example.com',
      displayName: 'OAuth only',
      avatarColor: '#7c5cdb',
      emailVerified: true,
    });
    vi.spyOn(bcrypt, 'compare').mockResolvedValueOnce(true as never);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'oauth-only@example.com', password: 'a dummy matching password' })
      .expect(401);
  });
  it('requires a six-digit email code and consumes its keyed proof once without issuing a pre-verification session', async () => {
    const u = await register();
    expect(u.accessToken).toBeUndefined();
    expect(u.verificationRequired).toBe(true);
    const code = await proof('verify-email');
    const stored = await client
      .db()
      .collection('account_tokens')
      .findOne({ userId: u.user.id, kind: 'verify' });
    expect(stored?.code).toBeUndefined();
    expect(stored?.codeHash).toHaveLength(64);
    const pending = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'a good original password' })
      .expect(200);
    expect(pending.body.verificationRequired).toBe(true);
    expect(pending.body.accessToken).toBeUndefined();
    expect(responseCookies(pending).some((cookie: string) => cookie.startsWith('refresh='))).toBe(
      false,
    );
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: u.email, code })
      .expect(200);
    await request(app)
      .post('/api/v1/auth/verification/confirm')
      .send({ email: u.email, code })
      .expect(400);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'a good original password' })
      .expect(200);
  });
  it('returns the same recovery response for unknown emails and revokes all old sessions after a single-use reset', async () => {
    const u = await verified();
    const unknown = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'unknown@example.com' })
      .expect(200);
    const known = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: u.email })
      .expect(200);
    expect(known.body).toEqual(unknown.body);
    const token = await proof('reset-password');
    const results = await Promise.all(
      [1, 2].map(() =>
        request(app)
          .post('/api/v1/auth/password/reset')
          .send({ email: u.email, code: token, password: 'the new test password' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${u.token}`).expect(401);
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', u.cookie)
      .expect(401);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'a good original password' })
      .expect(401);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'the new test password' })
      .expect(200);
  });
  it('rejects a password login that passed its comparison before a concurrent password reset', async () => {
    const u = await verified();
    await request(app).post('/api/v1/auth/password/forgot').send({ email: u.email }).expect(200);
    const token = await proof('reset-password');
    let resume!: (value: boolean) => void, entered!: () => void;
    const reached = new Promise<void>((done) => {
      entered = done;
    });
    vi.spyOn(bcrypt, 'compare').mockImplementationOnce((() => {
      entered();
      return new Promise<boolean>((done) => {
        resume = done;
      });
    }) as typeof bcrypt.compare);
    const signing = request(app)
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'a good original password' })
      .then((r) => r);
    await reached;
    await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ email: u.email, code: token, password: 'the new test password' })
      .expect(200);
    resume(true);
    expect((await signing).status).toBe(401);
  });
  it('binds Google authorization to the initiating browser, sends PKCE and creates a cookie session without URL tokens', async () => {
    const flow = await oauth('google');
    expect(flow.url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(flow.url.searchParams.get('code_challenge')).toHaveLength(43);
    google(`${randomUUID()}@example.com`);
    await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${flow.state}&code=code`)
      .expect(400);
    const callback = await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${flow.state}&code=code`)
      .set('Cookie', flow.cookie)
      .expect(302);
    expect(callback.headers.location).toBe(`${origin}/create`);
    expect(callback.headers.location).not.toContain('token');
    expect(
      (callback.headers['set-cookie'] as unknown as string[]).some((v: string) =>
        v.startsWith('refresh='),
      ),
    ).toBe(true);
    const called = (fetch as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(new URLSearchParams(called.body).get('code_verifier')).toHaveLength(43);
    await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${flow.state}&code=code`)
      .set('Cookie', flow.cookie)
      .expect(400);
  });
  it('requires an authenticated explicit link instead of taking over a matching local email account', async () => {
    const u = await verified(),
      subject = randomUUID();
    google(u.email, subject);
    const unlinked = await oauth('google');
    await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${unlinked.state}&code=code`)
      .set('Cookie', unlinked.cookie)
      .expect(409);
    const linked = await oauth('google', u.token);
    await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${linked.state}&code=code`)
      .set('Cookie', linked.cookie)
      .expect(302);
    expect(
      (await client.db().collection('oauth_identities').findOne({ provider: 'google', subject }))
        ?.userId,
    ).toBe(u.user.id);
    const next = await oauth('google');
    await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${next.state}&code=code`)
      .set('Cookie', next.cookie)
      .expect(302);
  });
  it('requires the verified email to still match a previously linked provider identity', async () => {
    const u = await verified(),
      subject = randomUUID();
    await client
      .db()
      .collection('oauth_identities')
      .insertOne({ provider: 'google', subject, userId: u.user.id });
    google(`${randomUUID()}@example.com`, subject);
    const flow = await oauth('google');
    const response = await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${flow.state}&code=code`)
      .set('Cookie', flow.cookie)
      .expect(403);
    expect(response.body.error.code).toBe('OAUTH_EMAIL_CHANGED');
    expect(
      ((response.headers['set-cookie'] ?? []) as unknown as string[]).some((v) =>
        v.startsWith('refresh='),
      ),
    ).toBe(false);
  });
  it('lists only the signed-in user’s linked provider names and rejects unauthenticated or revoked sessions', async () => {
    const owner = await verified(),
      other = await verified();
    await client
      .db()
      .collection('oauth_identities')
      .insertMany([
        { provider: 'google', subject: randomUUID(), userId: owner.user.id },
        { provider: 'github', subject: randomUUID(), userId: other.user.id },
      ]);
    await request(app).get('/api/v1/auth/oauth/connections').expect(401);
    const listed = await request(app)
      .get(`/api/v1/auth/oauth/connections?userId=${other.user.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(listed.body).toEqual({ providers: ['google'] });
    expect(listed.headers['cache-control']).toBe('no-store');
    await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', origin)
      .set('Cookie', owner.cookie)
      .expect(204);
    await request(app)
      .get('/api/v1/auth/oauth/connections')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(401);
  });
  it.each(['google', 'github'] as const)(
    'persists a %s link and signs back into the same password account and canvas',
    async (provider) => {
      const u = await verified(),
        subject =
          provider === 'google' ? randomUUID() : String(Math.floor(Math.random() * 1e12) + 1);
      const board = await request(app)
        .post('/api/v1/boards')
        .set('Authorization', `Bearer ${u.token}`)
        .send({ title: 'Existing password-account canvas' })
        .expect(201);
      if (provider === 'google') google(u.email, subject);
      else
        vi.stubGlobal(
          'fetch',
          vi.fn(
            async (url: string) =>
              new Response(
                JSON.stringify(
                  url.includes('access_token')
                    ? { access_token: 'github-test-access' }
                    : url.endsWith('/emails')
                      ? [{ primary: true, verified: true, email: u.email }]
                      : { id: Number(subject), login: 'linked-github-user' },
                ),
                { status: 200 },
              ),
          ),
        );
      const linked = await oauth(provider, u.token);
      await request(app)
        .get(`/api/v1/auth/oauth/${provider}/callback?state=${linked.state}&code=code`)
        .set('Cookie', linked.cookie)
        .expect(302);
      expect(
        await client.db().collection('oauth_identities').findOne({ provider, subject }),
      ).toMatchObject({ userId: u.user.id });
      const connections = await request(app)
        .get('/api/v1/auth/oauth/connections')
        .set('Authorization', `Bearer ${u.token}`)
        .expect(200);
      expect(connections.body).toEqual({ providers: [provider] });
      await request(app)
        .post('/api/v1/auth/logout')
        .set('Origin', origin)
        .set('Cookie', u.cookie)
        .expect(204);
      const signin = await oauth(provider);
      const returned = await request(app)
        .get(`/api/v1/auth/oauth/${provider}/callback?state=${signin.state}&code=code`)
        .set('Cookie', signin.cookie)
        .expect(302);
      const refreshCookie = responseCookies(returned).find((cookie) =>
        cookie.startsWith('refresh='),
      )!;
      const session = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', origin)
        .set('Cookie', refreshCookie)
        .expect(200);
      expect(session.body.user.id).toBe(u.user.id);
      const owned = await request(app)
        .get('/api/v1/boards')
        .set('Authorization', `Bearer ${session.body.accessToken}`)
        .expect(200);
      expect(owned.body.boards).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: board.body.board.id, role: 'owner' }),
        ]),
      );
      expect(await client.db().collection('users').countDocuments({ email: u.email })).toBe(1);
      const passwordLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: u.email, password: 'a good original password' })
        .expect(200);
      expect(passwordLogin.body.user.id).toBe(u.user.id);
    },
  );
  it('returns cancelled linking to account settings without saving a connection', async () => {
    const u = await verified(),
      flow = await oauth('google', u.token);
    const cancelled = await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${flow.state}&error=access_denied`)
      .set('Cookie', flow.cookie)
      .expect(302);
    expect(cancelled.headers.location).toBe(`${origin}/account?oauthError=cancelled`);
    expect(
      await client.db().collection('oauth_identities').countDocuments({ userId: u.user.id }),
    ).toBe(0);
  });
  it('signs in with a verified GitHub primary email and preserves the provider identity', async () => {
    const flow = await oauth('github'),
      email = `${randomUUID()}@example.com`,
      subject = Math.floor(Math.random() * 1e12);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(
              url.includes('access_token')
                ? { access_token: 'github-test-access' }
                : url.endsWith('/emails')
                  ? [
                      { primary: false, verified: true, email: 'secondary@example.com' },
                      { primary: true, verified: true, email },
                    ]
                  : { id: subject, login: 'verified-github-user', name: 'GitHub account' },
            ),
            { status: 200 },
          ),
      ),
    );
    const signed = await request(app)
      .get(`/api/v1/auth/oauth/github/callback?state=${flow.state}&code=code`)
      .set('Cookie', flow.cookie)
      .expect(302);
    expect(signed.headers.location).toBe(origin + '/create');
    const user = await client.db().collection('users').findOne({ email });
    expect(user?.emailVerified).toBe(true);
    expect(
      (
        await client
          .db()
          .collection('oauth_identities')
          .findOne({ provider: 'github', subject: String(subject) })
      )?.userId,
    ).toBe(user?.id);
    expect((fetch as ReturnType<typeof vi.fn>).mock.calls.map((call: any[]) => call[0])).toEqual([
      'https://github.com/login/oauth/access_token',
      'https://api.github.com/user',
      'https://api.github.com/user/emails',
    ]);
    expect(
      new URLSearchParams((fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body).get(
        'code_verifier',
      ),
    ).toHaveLength(43);
  });
  it('rejects unverified GitHub primary emails and expired OAuth requests', async () => {
    const flow = await oauth('github');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(
              url.includes('access_token')
                ? { access_token: 'github-only-test-token' }
                : url.endsWith('/emails')
                  ? [{ primary: true, verified: false, email: 'user@example.com' }]
                  : { id: 123, login: 'user' },
            ),
            { status: 200 },
          ),
      ),
    );
    await request(app)
      .get(`/api/v1/auth/oauth/github/callback?state=${flow.state}&code=code`)
      .set('Cookie', flow.cookie)
      .expect(403);
    const expired = await oauth('google');
    await client
      .db()
      .collection('oauth_states')
      .updateOne({ stateHash: hash(expired.state) }, { $set: { expiresAt: new Date(0) } });
    await request(app)
      .get(`/api/v1/auth/oauth/google/callback?state=${expired.state}&code=code`)
      .set('Cookie', expired.cookie)
      .expect(400);
  });
});
