import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import type { Db } from 'mongodb';
import { z } from 'zod';
import { HttpError, membership } from '@syncteam/server';
import { invitationMailer } from './invitation-mail.js';
import { asyncRoute as route, type Authed as Authenticated } from './http.js';
const inputSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((value) => value.toLowerCase()),
    role: z.enum(['editor', 'viewer']),
  })
  .strict();

export function registerInvitations(app: Express, db: Db, origin: string) {
  const invitations = db.collection('invitations');
  const deliver = invitationMailer(origin);
  async function emailFor(userId: string) {
    const user = await db.collection('users').findOne({ id: userId });
    if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Please sign in again.');
    return user.email as string;
  }
  async function owner(req: Authenticated) {
    const access = await membership(db, req.params.id, req.user.id);
    if (access.role !== 'owner')
      throw new HttpError(403, 'OWNER_REQUIRED', 'Only the board owner can invite people.');
    return access.board;
  }

  app.get(
    '/api/v1/invitations',
    route(async (req, res) => {
      const email = await emailFor(req.user.id);
      const result = await invitations
        .aggregate([
          { $match: { recipientEmail: email, status: 'pending', expiresAt: { $gt: new Date() } } },
          { $lookup: { from: 'boards', localField: 'boardId', foreignField: 'id', as: 'board' } },
          { $unwind: '$board' },
          {
            $match: {
              'board.deleted': { $ne: true },
              $expr: { $eq: ['$board.ownerId', '$invitedBy'] },
            },
          },
          {
            $lookup: {
              from: 'memberships',
              let: { boardId: '$boardId' },
              pipeline: [
                { $match: { userId: req.user.id, $expr: { $eq: ['$boardId', '$$boardId'] } } },
              ],
              as: 'existingMembership',
            },
          },
          { $match: { existingMembership: { $size: 0 } } },
          { $sort: { updatedAt: -1 } },
          {
            $facet: {
              total: [{ $count: 'count' }],
              items: [
                { $limit: 50 },
                {
                  $lookup: {
                    from: 'users',
                    localField: 'invitedBy',
                    foreignField: 'id',
                    as: 'sender',
                  },
                },
                {
                  $project: {
                    _id: 0,
                    id: 1,
                    boardId: 1,
                    role: 1,
                    createdAt: 1,
                    expiresAt: 1,
                    boardTitle: '$board.title',
                    inviterName: {
                      $ifNull: [{ $arrayElemAt: ['$sender.displayName', 0] }, 'A teammate'],
                    },
                    inviterColor: {
                      $ifNull: [{ $arrayElemAt: ['$sender.avatarColor', 0] }, '#7861c5'],
                    },
                  },
                },
              ],
            },
          },
        ])
        .next();
      res
        .set('Cache-Control', 'no-store')
        .json({ invitations: result?.items ?? [], total: result?.total[0]?.count ?? 0 });
    }),
  );

  app.post(
    '/api/v1/boards/:id/invitations',
    route(async (req, res) => {
      const board = await owner(req);
      const input = inputSchema.parse(req.body);
      if (input.email === (await emailFor(req.user.id)))
        throw new HttpError(400, 'SELF_INVITE', 'You already own this canvas.');
      const recipient = await db.collection('users').findOne({ email: input.email });
      if (
        recipient &&
        (await db
          .collection('memberships')
          .findOne({ boardId: req.params.id, userId: recipient.id }))
      )
        throw new HttpError(409, 'ALREADY_MEMBER', 'This person already has access to the canvas.');
      const filter = { boardId: req.params.id, recipientEmail: input.email };
      const change = {
        $set: {
          role: input.role,
          invitedBy: req.user.id,
          status: 'pending',
          updatedAt: new Date(),
          expiresAt: new Date(Date.now() + 7 * 86400000),
        },
        $setOnInsert: { id: randomUUID(), createdAt: new Date() },
      };
      let invitation;
      try {
        invitation = await invitations.findOneAndUpdate(filter, change, {
          upsert: true,
          returnDocument: 'after',
        });
      } catch (error: any) {
        if (error.code !== 11000) throw error;
        invitation = await invitations.findOneAndUpdate(filter, change, {
          returnDocument: 'after',
        });
      }
      const emailDelivery = await deliver(
        input.email,
        board.title,
        req.user.displayName,
        input.role,
      );
      res.status(201).json({
        invitation: {
          id: invitation!.id,
          email: input.email,
          role: input.role,
          expiresAt: invitation!.expiresAt,
        },
        emailDelivery,
        message:
          emailDelivery === 'sent'
            ? 'Invitation saved and email accepted for delivery.'
            : emailDelivery === 'failed'
              ? 'Invitation saved in the app. Email delivery failed; invite the address again to retry.'
              : 'Invitation saved in the app. Email delivery is not configured.',
      });
    }),
  );

  app.get(
    '/api/v1/boards/:id/invitations',
    route(async (req, res) => {
      await owner(req);
      const items = await invitations
        .find({ boardId: req.params.id, status: 'pending', expiresAt: { $gt: new Date() } })
        .project({ _id: 0, id: 1, recipientEmail: 1, role: 1, expiresAt: 1 })
        .sort({ updatedAt: -1 })
        .limit(100)
        .toArray();
      res.json({ invitations: items });
    }),
  );

  app.delete(
    '/api/v1/boards/:id/invitations/:invitationId',
    route(async (req, res) => {
      await owner(req);
      const cancelled = await invitations.findOneAndUpdate(
        { boardId: req.params.id, id: req.params.invitationId, status: 'pending' },
        { $set: { status: 'revoked', respondedAt: new Date() } },
      );
      if (!cancelled)
        throw new HttpError(404, 'INVITATION_NOT_FOUND', 'This invitation is no longer pending.');
      res.status(204).end();
    }),
  );

  async function addressedInvitation(req: Authenticated) {
    const email = await emailFor(req.user.id);
    const item = await invitations.findOne({ id: req.params.invitationId, recipientEmail: email });
    if (!item)
      throw new HttpError(404, 'INVITATION_NOT_FOUND', 'This invitation is not available.');
    const board = await db
      .collection('boards')
      .findOne({ id: item.boardId, ownerId: item.invitedBy, deleted: { $ne: true } });
    if (!board || item.expiresAt <= new Date() || ['revoked', 'declined'].includes(item.status))
      throw new HttpError(
        410,
        'INVITATION_UNAVAILABLE',
        'This invitation has expired or is no longer available.',
      );
    return item;
  }
  app.post(
    '/api/v1/invitations/:invitationId/accept',
    route(async (req, res) => {
      const item = await addressedInvitation(req);
      const accepted =
        item.status === 'accepted'
          ? item
          : await invitations.findOneAndUpdate(
              {
                id: item.id,
                recipientEmail: item.recipientEmail,
                status: 'pending',
                expiresAt: { $gt: new Date() },
              },
              { $set: { status: 'accepted', acceptedBy: req.user.id, respondedAt: new Date() } },
              { returnDocument: 'after' },
            );
      // Concurrent/retried accepts are safe, and cannot change an existing member's role.
      const current =
        accepted ??
        (await invitations.findOne({ id: item.id, status: 'accepted', acceptedBy: req.user.id }));
      if (!current)
        throw new HttpError(
          409,
          'INVITATION_CHANGED',
          'This invitation changed. Refresh your invitations.',
        );
      await db.collection('memberships').updateOne(
        { boardId: current.boardId, userId: req.user.id },
        {
          $setOnInsert: {
            role: current.role,
            invitedBy: current.invitedBy,
            joinedAt: new Date(),
            invitationId: current.id,
          },
        },
        { upsert: true },
      );
      const stillValid = await invitations.findOne({ id: current.id, status: 'accepted' });
      const boardExists = await db
        .collection('boards')
        .findOne({ id: current.boardId, deleted: { $ne: true } });
      if (!stillValid || !boardExists) {
        await db
          .collection('memberships')
          .deleteOne({ boardId: current.boardId, userId: req.user.id, invitationId: current.id });
        throw new HttpError(
          410,
          'INVITATION_UNAVAILABLE',
          'This invitation is no longer available.',
        );
      }
      res.json({ boardId: current.boardId });
    }),
  );

  app.post(
    '/api/v1/invitations/:invitationId/decline',
    route(async (req, res) => {
      const email = await emailFor(req.user.id);
      const declined = await invitations.findOneAndUpdate(
        {
          id: req.params.invitationId,
          recipientEmail: email,
          status: 'pending',
          expiresAt: { $gt: new Date() },
        },
        { $set: { status: 'declined', respondedAt: new Date() } },
      );
      if (
        !declined &&
        !(await invitations.findOne({
          id: req.params.invitationId,
          recipientEmail: email,
          status: 'declined',
        }))
      )
        throw new HttpError(404, 'INVITATION_NOT_FOUND', 'This invitation is no longer pending.');
      res.status(204).end();
    }),
  );
}
