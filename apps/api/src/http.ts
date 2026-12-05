import type { Request, Response, RequestHandler } from 'express';
import type { Identity } from '@syncteam/server';

export type Authed = Request & { user: Identity };
export const asyncRoute =
  (handler: (req: Authed, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) =>
    void Promise.resolve(handler(req as Authed, res)).catch(next);
