import type { RequestHandler } from 'express';
import type { Db } from 'mongodb';
import { hash, membership, previewAuthority } from '@syncteam/server';
import type { Authed } from './http';

// Mounted after user authentication/rate limiting for board operations. The
// narrowly selected public auth routes retain their own attempt limits.
export function previewBarrier(db: Db, account = false): RequestHandler {
  return async (req, res, next) => {
    try {
      const path = req.path.replace(/^\/api\/v1\/auth/, '');
      if (!['POST', 'PATCH', 'DELETE', 'PUT'].includes(req.method)) return next();
      if (account) {
        if (!['/refresh', '/logout', '/password/reset', '/verification/confirm'].includes(path))
          return next();
        if (
          ['/refresh', '/logout'].includes(path) &&
          (typeof req.cookies.refresh !== 'string' ||
            !(await db
              .collection('refresh_tokens')
              .findOne({ tokenHash: hash(req.cookies.refresh) })))
        )
          return next();
      } else {
        if (
          /^\/(?:presence|boards|workspaces)$/.test(req.path) ||
          /^\/boards\/[^/]+\/(?:sticker-instances|objects\/[^/]+\/reactions\/[^/]+)$/.test(
            req.path,
          ) ||
          /^\/game-sessions\/[^/]+\/draft$/.test(req.path) ||
          /^\/boards\/[^/]+\/(?:ticket|images(?:\/[^/]+\/retain)?|comments(?:\/[^/]+)?|guest-links)$/.test(
            req.path,
          )
        )
          return next();
        const board =
          /^\/boards\/([^/]+)(?:\/members(?:\/[^/]+)?|\/invitations(?:\/[^/]+)?)?$/.exec(req.path);
        if (board && (await membership(db, board[1], (req as Authed).user.id)).role !== 'owner')
          return next();
      }
      const release = await previewAuthority(db).block();
      // A disconnected or uncertain mutation stays fail-closed. Never release
      // on socket close: its MongoDB transaction can still be in flight.
      res.once('finish', () => {
        if (res.statusCode < 500) void release().catch(() => {});
      });
      next();
    } catch (error) {
      next(error);
    }
  };
}
