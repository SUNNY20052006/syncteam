import 'dotenv/config';
import { MongoClient, type Db } from 'mongodb';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import pino from 'pino';
import { createClient } from 'redis';
import type { Role } from '@syncteam/shared';
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: ['req.headers.authorization', 'req.headers.cookie', 'password', 'token', 'refreshToken'],
});
export function settings() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith('replace-this'))
    throw new Error('Set JWT_SECRET to at least 32 random characters');
  return {
    secret,
    mongo: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/syncteam',
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
    production: process.env.NODE_ENV === 'production',
  };
}
export async function database() {
  const client = new MongoClient(settings().mongo);
  await client.connect();
  const db = client.db();
  await ensureIndexes(db);
  return { client, db };
}
export async function ensureIndexes(db: Db) {
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('memberships').createIndex({ boardId: 1, userId: 1 }, { unique: true }),
    db.collection('memberships').createIndex({ userId: 1 }),
    db.collection('board_updates').createIndex({ boardId: 1, seq: 1 }, { unique: true }),
    db.collection('board_snapshots').createIndex({ boardId: 1, upToSeq: -1 }),
    db.collection('refresh_tokens').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('invites').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('invitations').createIndex({ id: 1 }, { unique: true }),
    db.collection('invitations').createIndex({ boardId: 1, recipientEmail: 1 }, { unique: true }),
    db.collection('invitations').createIndex({ recipientEmail: 1, status: 1, expiresAt: 1 }),
    ...['invites', 'refresh_tokens', 'refresh_families', 'ws_tickets'].map((name) =>
      db.collection(name).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ),
  ]);
}
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const secretToken = () => randomBytes(32).toString('base64url');
export interface Identity {
  id: string;
  displayName: string;
  avatarColor: string;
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
  const board = await db.collection('boards').findOne({ id: boardId, deleted: { $ne: true } });
  const member = await db.collection('memberships').findOne({ boardId, userId });
  if (!board || !member)
    throw new HttpError(403, 'ACCESS_DENIED', 'You do not have access to this board.');
  if (write && (member.role === 'viewer' || board.archived))
    throw new HttpError(403, 'READ_ONLY', 'This board is read-only.');
  return { board, role: member.role as Role };
}
export async function redisConnection() {
  if (!process.env.REDIS_URL) return null;
  const redis = createClient({ url: process.env.REDIS_URL });
  redis.on('error', (error) => logger.error({ error: error.message }, 'Redis error'));
  await redis.connect();
  return redis;
}
