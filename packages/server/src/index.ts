import 'dotenv/config';
import { MongoClient, type Db } from 'mongodb';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import pino from 'pino';
import { createClient } from 'redis';
import type { Role } from '@syncteam/shared';
import { emailVerificationRequired } from './email-settings';
export { emailVerificationRequired, emailDeliveryConfigured } from './email-settings';
export { PRESENCE_LEASE_MS, presenceCollection, presenceTotals } from './presence';
export { loadBoardDocument } from './board-documents';
export { loadBoardRevision, readBoardUpdates } from './board-documents';
export { transaction, supportsTransactions } from './transactions';
export { previewAuthority } from './preview-authority';
export { pauseDoodle } from './game-sessions';
export {
  reserveEditor,
  renewEditor,
  renewEditors,
  releaseEditor,
  currentEditorLease,
} from './editor-leases';
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: ['req.headers.authorization', 'req.headers.cookie', 'password', 'token', 'refreshToken'],
  serializers:
    process.env.NODE_ENV === 'production'
      ? {
          err: (error: Error & { code?: string | number }) => ({
            type: error.name,
            code: error.code,
          }),
          error: (error: Error & { code?: string | number }) => ({
            type: error.name,
            code: error.code,
          }),
        }
      : undefined,
});
export function settings() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith('replace-this'))
    throw new Error('Set JWT_SECRET to at least 32 random characters');
  const production = process.env.NODE_ENV === 'production';
  const origin = process.env.WEB_ORIGIN ?? 'http://localhost:5173';
  const parsed = new URL(origin);
  for (const provider of ['GOOGLE', 'GITHUB']) {
    if (
      Boolean(process.env[`${provider}_CLIENT_ID`]) !==
      Boolean(process.env[`${provider}_CLIENT_SECRET`])
    )
      throw new Error(`Configure both ${provider}_CLIENT_ID and ${provider}_CLIENT_SECRET`);
  }
  if (parsed.origin !== origin || parsed.username || parsed.password)
    throw new Error('WEB_ORIGIN must be an origin without a path or credentials');
  if (production) {
    if (process.env.ASSET_ENDPOINT && !process.env.ASSET_ENDPOINT.startsWith('https://'))
      throw new Error('Production object storage endpoints must use HTTPS');
    if (
      parsed.protocol !== 'https:' ||
      ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
    )
      throw new Error('Production WEB_ORIGIN must use HTTPS and a public hostname');
    if (!process.env.MONGODB_URI || !process.env.MONGODB_URI.includes('@'))
      throw new Error('Set an authenticated production MONGODB_URI');
    if (
      !process.env.CANVAS_ASSET_DIR &&
      !process.env.ASSET_BUCKET &&
      process.env.CANVAS_ASSET_STORE !== 'mongodb'
    )
      throw new Error('Configure persistent canvas image storage');
    if (!/^[a-f0-9]{64}$/i.test(process.env.ADMIN_SETUP_HASH ?? ''))
      throw new Error('Configure ADMIN_SETUP_HASH for owner enrollment');
  }
  return {
    secret,
    mongo: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/syncteam',
    origin,
    production,
  };
}
export async function database() {
  const config = settings();
  const client = new MongoClient(config.mongo, {
    ...(config.production ? { writeConcern: { w: 'majority' as const, j: true } } : {}),
    ...(process.env.MONGODB_MAX_POOL_SIZE
      ? {
          maxPoolSize: Number(process.env.MONGODB_MAX_POOL_SIZE),
          minPoolSize: 0,
          maxIdleTimeMS: 30000,
        }
      : {}),
    monitorCommands:
      process.env.DB_COMMAND_METRICS === '1' ||
      process.env.SYNC_ADAPTIVE_BATCHING === '1' ||
      process.env.SYNC_LATENCY_BATCHING === '1',
  });
  await client.connect();
  const db = client.db();
  if (settings().production && !(await db.command({ hello: 1 })).setName)
    throw new Error('Production MongoDB must run as a replica set');
  await ensureIndexes(db);
  return { client, db };
}
export async function ensureIndexes(db: Db) {
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('users').createIndex({ id: 1 }, { unique: true }),
    db.collection('boards').createIndex({ id: 1 }, { unique: true }),
    db.collection('memberships').createIndex({ boardId: 1, userId: 1 }, { unique: true }),
    db.collection('memberships').createIndex({ userId: 1 }),
    db.collection('board_updates').createIndex({ boardId: 1, seq: 1 }, { unique: true }),
    db.collection('board_snapshots').createIndex({ boardId: 1, upToSeq: -1 }),
    db.collection('board_snapshots').createIndex({ boardId: 1, createdAt: -1 }),
    db.collection('canvas_image_pins').createIndex({ boardId: 1, imageId: 1 }, { unique: true }),
    db.collection('canvas_images').createIndex({ gcVersion: 1, touchedAt: 1 }),
    db.collection('canvas_images').createIndex({ boardId: 1, imageId: 1 }),
    db.collection('canvas_image_identities').createIndex({ boardId: 1, imageId: 1 }),
    db.collection('rate_limits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('sync_nodes').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('account_tokens').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('account_tokens').createIndex({ email: 1, kind: 1, method: 1 }),
    db.collection('account_tokens').createIndex({ deliveryStatus: 1, deliveryNext: 1 }),
    db.collection('oauth_states').createIndex({ stateHash: 1 }, { unique: true }),
    db.collection('oauth_identities').createIndex({ provider: 1, subject: 1 }, { unique: true }),
    db.collection('oauth_identities').createIndex({ userId: 1, provider: 1 }),
    db.collection('workspaces').createIndex({ id: 1 }, { unique: true }),
    db.collection('workspaces').createIndex({ ownerId: 1 }),
    db.collection('board_comments').createIndex({ boardId: 1, createdAt: 1 }),
    db.collection('board_comments').createIndex({ boardId: 1, id: 1 }, { unique: true }),
    db
      .collection('board_reactions')
      .createIndex({ boardId: 1, objectId: 1, emoji: 1, userId: 1 }, { unique: true }),
    db.collection('stickers').createIndex({ creatorId: 1, createdAt: -1 }),
    db.collection('stickers').createIndex({ ownerId: 1, createdAt: -1 }),
    db.collection('stickers').createIndex(
      { ownerId: 1, sourceStickerId: 1 },
      {
        unique: true,
        partialFilterExpression: { sourceStickerId: { $type: 'string' }, libraryActive: true },
      },
    ),
    db.collection('game_sessions').createIndex({ boardId: 1, phase: 1, activeUserId: 1 }),
    db.collection('game_round_results').createIndex({ boardId: 1, completedAt: -1, id: -1 }),
    db.collection('game_round_results').createIndex({ resultBoardId: 1, imageIds: 1 }),
    db.collection('game_drafts').createIndex({ sessionId: 1, userId: 1 }),
    db.collection('creation_transfers').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('guest_invites').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('guest_sessions').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('guest_sessions').createIndex({ boardId: 1, userId: 1 }),
    db.collection('refresh_tokens').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('refresh_families').createIndex({ family: 1 }, { unique: true }),
    db.collection('ws_tickets').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('invites').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('invitations').createIndex({ id: 1 }, { unique: true }),
    db.collection('invitations').createIndex({ boardId: 1, recipientEmail: 1 }, { unique: true }),
    db.collection('invitations').createIndex({ recipientEmail: 1, status: 1, expiresAt: 1 }),
    ...[
      'invites',
      'refresh_tokens',
      'refresh_families',
      'ws_tickets',
      'admin_sessions',
      'online_presence',
      'guest_invites',
      'guest_sessions',
      'account_tokens',
      'oauth_states',
      'auth_mail_limits',
    ].map((name) => db.collection(name).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })),
  ]);
}
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const secretToken = () => randomBytes(32).toString('base64url');
export interface Identity {
  id: string;
  displayName: string;
  avatarColor: string;
  guestBoardId?: string;
  sessionId?: string;
  email?: string;
  emailVerified?: boolean;
  authVersion?: number;
}
export async function authorizeSession(db: Db, user: Identity) {
  if (user.guestBoardId) {
    await membership(db, user.guestBoardId, user.id);
    return;
  }
  if (!user.sessionId && process.env.NODE_ENV !== 'production' && !emailVerificationRequired())
    return;
  const valid =
    user.sessionId &&
    (await db.collection('refresh_families').findOne({
      family: user.sessionId,
      revoked: false,
      expiresAt: { $gt: new Date() },
    }));
  if (!valid) throw new HttpError(401, 'SESSION_EXPIRED', 'Please sign in again.');
  if (emailVerificationRequired() && valid.emailVerified !== true)
    throw new HttpError(403, 'EMAIL_UNVERIFIED', 'Verify your email and sign in again.');
}
export function accessToken(user: Identity) {
  return jwt.sign(user, settings().secret, {
    expiresIn: '15m',
    issuer: 'syncteam',
    audience: 'syncteam-api',
  });
}
export function verifyToken(token: string): Identity {
  const claims = jwt.verify(token, settings().secret, {
    issuer: 'syncteam',
    audience: 'syncteam-api',
    algorithms: ['HS256'],
  });
  if (typeof claims === 'string' || typeof claims.id !== 'string') throw new Error('Invalid token');
  return claims as Identity;
}
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function membership(db: Db, boardId: string, userId: string, write = false) {
  const [board, member] = await Promise.all([
    db.collection('boards').findOne({ id: boardId, deleted: { $ne: true } }),
    userId.startsWith('guest:')
      ? db.collection('guest_sessions').findOne({ boardId, userId, expiresAt: { $gt: new Date() } })
      : db.collection('memberships').findOne({ boardId, userId }),
  ]);
  if (!board || !member)
    throw new HttpError(403, 'ACCESS_DENIED', 'You do not have access to this board.');
  if (write && (member.role === 'viewer' || board.archived))
    throw new HttpError(403, 'READ_ONLY', 'This board is read-only.');
  return { board, role: member.role as Role };
}
export async function redisConnection() {
  if (!process.env.REDIS_URL) return null;
  const redis = createClient({
    url: process.env.REDIS_URL,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 2000,
      reconnectStrategy: (attempt) => Math.min(2000, 100 * (attempt + 1)),
    },
  });
  redis.on('error', () => logger.warn('Redis connection interrupted'));
  void redis
    .connect()
    .catch(() => logger.warn('Redis unavailable at startup; MongoDB remains authoritative'));
  return redis;
}
