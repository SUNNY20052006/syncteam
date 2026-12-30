import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Db } from 'mongodb';
import { z } from 'zod';
import {
  GAME_FEATURES,
  REACTION_KINDS,
  readObjects,
  type CanvasObject,
  type CreationCredit,
} from '@syncteam/shared';
import {
  HttpError,
  loadBoardDocument,
  loadBoardRevision,
  membership,
  transaction,
} from '@syncteam/server';
import { asyncRoute as route } from './http';
import {
  consentFence,
  copyArtwork,
  insertNewCanvas,
  selectionSchema,
  sourceArtwork,
  type Assets,
} from './creations';

type Sticker = {
  _id: string;
  name: string;
  ownerId?: string;
  sourceStickerId?: string;
  libraryActive?: boolean;
  libraryFence?: number;
  creatorId: string;
  creatorName: string;
  assetBoardId: string;
  sourceBoardId: string;
  shared: boolean;
  deleted?: boolean;
  createdAt: Date;
};
type Transfer = {
  _id: string;
  userId: string;
  boardId: string;
  stickerId: string;
  objects: CanvasObject[];
  x: number;
  y: number;
  expiresAt: Date;
};
type Reaction = {
  _id: string;
  boardId: string;
  objectId: string;
  emoji: string;
  userId: string;
  name: string;
  x: number;
  y: number;
  createdAt: Date;
};
export type CommittedObjectLookup = (
  boardId: string,
  objectId: string,
) => { seq: number; exists: boolean } | undefined;
export function playfulRoutes(db: Db, assets: Assets, committedObject?: CommittedObjectLookup) {
  const router = Router(),
    stickers = db.collection<Sticker>('stickers'),
    transfers = db.collection<Transfer>('creation_transfers'),
    reactions = db.collection<Reaction>('board_reactions');
  async function remember(
    sticker: Sticker,
    user: { id: string; displayName: string; avatarColor: string },
    session?: import('mongodb').ClientSession,
  ) {
    if ((sticker.ownerId ?? sticker.creatorId) === user.id) return sticker;
    const existing = await stickers.findOne(
      { ownerId: user.id, sourceStickerId: sticker._id, deleted: { $ne: true } },
      { session },
    );
    if (existing) return existing;
    // Independent library assets survive the source being deleted or made private.
    const id = randomUUID(),
      doc = await loadBoardDocument(db, sticker.assetBoardId);
    try {
      const all = readObjects(doc),
        objects = await copyArtwork(
          assets,
          sticker.assetBoardId,
          id,
          all,
          all,
          { x: 20, y: 20 },
          session,
        );
      await insertNewCanvas(db, user, sticker.name, objects, session, { id, libraryStickerId: id });
      const saved = {
        ...sticker,
        _id: id,
        ownerId: user.id,
        sourceStickerId: sticker._id,
        libraryActive: true,
        assetBoardId: id,
        shared: false,
        createdAt: new Date(),
      };
      await stickers.insertOne(saved, { session });
      return saved;
    } finally {
      doc.destroy();
    }
  }
  router.post(
    '/stickers/import',
    route(async (req, res) => {
      const id = z.object({ stickerId: z.uuid() }).strict().parse(req.body).stickerId;
      await transaction(db, async (session) => {
        const sticker = await stickers.findOne(
          {
            _id: id,
            deleted: { $ne: true },
            $or: [
              { creatorId: req.user.id, ownerId: { $exists: false } },
              { ownerId: req.user.id },
              { shared: true },
            ],
          },
          { session },
        );
        if (!sticker)
          throw new HttpError(
            404,
            'STICKER_NOT_FOUND',
            'This sticker is private or no longer available.',
          );
        // The write fences import against a concurrent sharing-permission change.
        await stickers.updateOne({ _id: id }, { $inc: { libraryFence: 1 } }, { session });
        await remember(sticker, req.user, session);
      });
      res.status(201).json({ saved: true });
    }),
  );
  router.get(
    '/game-types',
    route(async (_req, res) => {
      res.json({ features: GAME_FEATURES });
    }),
  );
  router.get(
    '/stickers',
    route(async (req, res) => {
      const records = await stickers
        .find({
          $or: [{ ownerId: req.user.id }, { creatorId: req.user.id, ownerId: { $exists: false } }],
          deleted: { $ne: true },
        })
        .sort({ createdAt: -1 })
        .limit(100)
        .toArray();
      const results = [];
      for (const record of records) {
        const doc = await loadBoardDocument(db, record.assetBoardId);
        try {
          results.push({ ...record, id: record._id, objects: readObjects(doc) });
        } finally {
          doc.destroy();
        }
      }
      res.json({ stickers: results });
    }),
  );
  router.post(
    '/stickers',
    route(async (req, res) => {
      const body = z
        .object({
          boardId: z.uuid(),
          ids: selectionSchema,
          name: z.string().trim().min(1).max(70),
          shared: z.boolean().default(false),
        })
        .strict()
        .parse(req.body);
      const source = await sourceArtwork(db, body.boardId, req.user, body.ids);
      if (source.selected.length > 200)
        throw new HttpError(400, 'STICKER_SIZE', 'Choose up to 200 objects for one sticker.');
      const record = await transaction(db, async (session) => {
        await consentFence(db, body.boardId, req.user, session);
        const id = randomUUID(),
          objects = await copyArtwork(
            assets,
            body.boardId,
            id,
            source.selected,
            source.all,
            { x: 20, y: 20 },
            session,
            320,
          );
        await insertNewCanvas(db, req.user, body.name, objects, session, {
          id,
          libraryStickerId: id,
        });
        const sticker = {
          _id: id,
          ownerId: req.user.id,
          name: body.name,
          creatorId: req.user.id,
          creatorName: req.user.displayName,
          assetBoardId: id,
          sourceBoardId: body.boardId,
          shared: body.shared,
          createdAt: new Date(),
        };
        await stickers.insertOne(sticker, { session });
        return { ...sticker, id, objects };
      });
      res.status(201).json({ sticker: record });
    }),
  );
  router.get(
    '/stickers/:id',
    route(async (req, res) => {
      const sticker = await stickers.findOne({
        _id: z.uuid().parse(req.params.id),
        deleted: { $ne: true },
        $or: [
          { creatorId: req.user.id, ownerId: { $exists: false } },
          { ownerId: req.user.id },
          { shared: true },
        ],
      });
      if (!sticker)
        throw new HttpError(
          404,
          'STICKER_NOT_FOUND',
          'This sticker is private or no longer available.',
        );
      const doc = await loadBoardDocument(db, sticker.assetBoardId);
      try {
        res.json({ sticker: { ...sticker, id: sticker._id, objects: readObjects(doc) } });
      } finally {
        doc.destroy();
      }
    }),
  );
  router.patch(
    '/stickers/:id',
    route(async (req, res) => {
      const body = z.object({ shared: z.boolean() }).strict().parse(req.body);
      const updated = await stickers.updateOne(
        {
          _id: z.uuid().parse(req.params.id),
          $or: [{ ownerId: req.user.id }, { creatorId: req.user.id, ownerId: { $exists: false } }],
          deleted: { $ne: true },
        },
        { $set: body },
      );
      if (!updated.matchedCount)
        throw new HttpError(
          404,
          'STICKER_NOT_FOUND',
          'Only the library owner can share this sticker.',
        );
      res.json({ ok: true, ...body });
    }),
  );
  router.post(
    '/stickers/:id/edit',
    route(async (req, res) => {
      const sticker = await stickers.findOne({
        _id: z.uuid().parse(req.params.id),
        deleted: { $ne: true },
        $or: [{ ownerId: req.user.id }, { creatorId: req.user.id, ownerId: { $exists: false } }],
      });
      if (!sticker)
        throw new HttpError(
          404,
          'STICKER_NOT_FOUND',
          'Only the library owner can edit this sticker.',
        );
      await membership(db, sticker.assetBoardId, req.user.id, true);
      res.json({ boardId: sticker.assetBoardId, stickerId: sticker._id });
    }),
  );
  router.delete(
    '/stickers/:id',
    route(async (req, res) => {
      await transaction(db, async (session) => {
        const sticker = await stickers.findOne(
          {
            _id: z.uuid().parse(req.params.id),
            $or: [
              { ownerId: req.user.id },
              { creatorId: req.user.id, ownerId: { $exists: false } },
            ],
          },
          { session },
        );
        if (!sticker) throw new HttpError(404, 'STICKER_NOT_FOUND', 'Sticker not found.');
        await stickers.updateOne(
          { _id: sticker._id },
          { $set: { deleted: true, shared: false, libraryActive: false } },
          { session },
        );
        await db
          .collection('boards')
          .updateOne(
            { id: sticker.assetBoardId },
            { $set: { deleted: true, deletedAt: new Date() } },
            { session },
          );
      });
      // Existing instances retain independent objects, asset copies and credit.
      res.status(204).end();
    }),
  );
  router.get(
    '/stickers/:id/images/:imageId',
    route(async (req, res) => {
      const sticker = await stickers.findOne({
        _id: z.uuid().parse(req.params.id),
        deleted: { $ne: true },
        $or: [
          { creatorId: req.user.id, ownerId: { $exists: false } },
          { ownerId: req.user.id },
          { shared: true },
        ],
      });
      if (!sticker) throw new HttpError(404, 'STICKER_NOT_FOUND', 'Sticker not available.');
      const doc = await loadBoardDocument(db, sticker.assetBoardId);
      try {
        if (!readObjects(doc).some((o) => o.imageId === req.params.imageId))
          throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not part of this sticker.');
      } finally {
        doc.destroy();
      }
      res
        .type('png')
        .set('Cache-Control', 'private, no-store')
        .send(await assets.get(sticker.assetBoardId, req.params.imageId));
    }),
  );
  router.post(
    '/boards/:id/sticker-instances',
    route(async (req, res) => {
      const body = z
        .object({
          stickerId: z.uuid(),
          requestId: z.uuid(),
          x: z.number().min(-1e7).max(1e7),
          y: z.number().min(-1e7).max(1e7),
        })
        .strict()
        .parse(req.body);
      await membership(db, req.params.id, req.user.id, true);
      const prepared = await transaction(db, async (session) => {
        const previous = await transfers.findOne({ _id: body.requestId }, { session });
        if (previous) {
          if (
            previous.userId !== req.user.id ||
            previous.boardId !== req.params.id ||
            previous.stickerId !== body.stickerId ||
            previous.x !== body.x ||
            previous.y !== body.y
          )
            throw new HttpError(
              409,
              'TRANSFER_CONFLICT',
              'This request belongs to a different insertion.',
            );
          return previous;
        }
        const member = await db
          .collection('memberships')
          .findOne(
            { boardId: req.params.id, userId: req.user.id, role: { $in: ['owner', 'editor'] } },
            { session },
          );
        if (!member)
          throw new HttpError(403, 'READ_ONLY', 'Editing access is required to insert a sticker.');
        await db
          .collection('memberships')
          .updateOne({ _id: member._id }, { $inc: { creationFence: 1 } }, { session });
        const sticker = await stickers.findOne(
          {
            _id: body.stickerId,
            deleted: { $ne: true },
            $or: [
              { creatorId: req.user.id, ownerId: { $exists: false } },
              { ownerId: req.user.id },
              { shared: true },
            ],
          },
          { session },
        );
        if (!sticker)
          throw new HttpError(404, 'STICKER_NOT_FOUND', 'The creator has not shared this sticker.');
        await stickers.updateOne({ _id: sticker._id }, { $inc: { libraryFence: 1 } }, { session });
        const doc = await loadBoardDocument(db, sticker.assetBoardId);
        let objects: CanvasObject[];
        try {
          const all = readObjects(doc);
          objects = await copyArtwork(
            assets,
            sticker.assetBoardId,
            req.params.id,
            all,
            all,
            { x: body.x, y: body.y },
            session,
          );
        } finally {
          doc.destroy();
        }
        await remember(sticker, req.user, session);
        const groupId = randomUUID();
        objects = objects.map((o) => ({ ...o, groupId }));
        const credit: CreationCredit = {
          id: groupId,
          kind: 'sticker',
          creatorId: sticker.creatorId,
          creatorName: sticker.creatorName,
          name: sticker.name,
          objectIds: objects.map((o) => o.id),
        };
        const board = await db
          .collection<{
            id: string;
            credits: CreationCredit[];
            deleted?: boolean;
            archived?: boolean;
            playfulFence?: number;
          }>('boards')
          .updateOne(
            {
              id: req.params.id,
              deleted: { $ne: true },
              archived: { $ne: true },
              'credits.199': { $exists: false },
            },
            { $push: { credits: credit }, $inc: { playfulFence: 1 } },
            { session },
          );
        if (!board.matchedCount)
          throw new HttpError(
            409,
            'CREATION_LIMIT',
            'This canvas is read-only or its creation library is full.',
          );
        const transfer = {
          _id: body.requestId,
          userId: req.user.id,
          boardId: req.params.id,
          stickerId: body.stickerId,
          objects,
          x: body.x,
          y: body.y,
          expiresAt: new Date(Date.now() + 86_400_000),
        };
        await transfers.insertOne(transfer, { session });
        return transfer;
      });
      // The browser applies these objects as one locally undoable Yjs edit.
      // Only the ordinary journal ACK can mark the inserted artwork saved.
      res.status(202).json({ objects: prepared.objects, status: 'prepared' });
    }),
  );
  router.get(
    '/boards/:id/playful',
    route(async (req, res) => {
      const access = await membership(db, req.params.id, req.user.id);
      const rows = await reactions
        .find({ boardId: req.params.id })
        .sort({ createdAt: 1 })
        .limit(2000)
        .toArray();
      res.json({
        reactions: rows.map(({ _id, ...r }) => ({ ...r, id: _id })),
        allowRemix: !!access.board.allowRemix,
        allowViewerReactions: !!access.board.allowViewerReactions,
        credits: access.board.credits ?? [],
        sessionId: access.board.gamePolicy?.id,
      });
    }),
  );
  router.put(
    '/boards/:id/objects/:objectId/reactions/:emoji',
    route(async (req, res) => {
      const emoji = z.enum(REACTION_KINDS).parse(req.params.emoji),
        objectId = z.string().min(1).max(64).parse(req.params.objectId);
      const point = z
        .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
        .strict()
        .parse(req.body);
      const access = await membership(db, req.params.id, req.user.id);
      if (access.board.archived || (access.role === 'viewer' && !access.board.allowViewerReactions))
        throw new HttpError(
          403,
          'REACTIONS_DISABLED',
          'The owner has not enabled viewer reactions.',
        );
      async function saveReaction() {
        // The compact host already holds a durably committed room revision.
        // Use that small read-only answer instead of replaying the full journal
        // for every reaction. The transaction below still fences this exact seq.
        let current = committedObject?.(req.params.id, objectId);
        if (!current) {
          const { doc, seq } = await loadBoardRevision(db, req.params.id);
          try {
            current = { seq, exists: doc.getMap('objects').has(objectId) };
          } finally {
            doc.destroy();
          }
        }
        const { seq, exists } = current;
        if (!exists) throw new HttpError(404, 'OBJECT_NOT_FOUND', 'This drawing has been removed.');
        await transaction(db, async (session) => {
          const board = await db
            .collection('boards')
            .findOneAndUpdate(
              { id: req.params.id, deleted: { $ne: true }, archived: { $ne: true } },
              { $inc: { playfulFence: 1 } },
              { session, projection: { seq: 1, allowViewerReactions: 1 } },
            );
          const member = await db
            .collection(req.user.guestBoardId ? 'guest_sessions' : 'memberships')
            .findOneAndUpdate(
              {
                boardId: req.params.id,
                userId: req.user.id,
                ...(req.user.guestBoardId ? { expiresAt: { $gt: new Date() } } : {}),
              },
              { $inc: { reactionFence: 1 } },
              { session, projection: { role: 1 } },
            );
          const role = member?.role ?? 'viewer';
          if (!board || !member || (role === 'viewer' && !board.allowViewerReactions))
            throw new HttpError(403, 'REACTIONS_DISABLED', 'Reaction access changed.');
          if ((board.seq ?? 0) !== seq)
            throw new HttpError(
              409,
              'REACTION_CHANGED',
              'The canvas changed while adding your reaction. Try again.',
            );
          const id = `${req.params.id}:${objectId}:${emoji}:${req.user.id}`;
          const previous = await reactions.findOne({ _id: id }, { session });
          if (
            !previous &&
            (await reactions.countDocuments(
              { boardId: req.params.id },
              { session, limit: 2000 },
            )) >= 2000
          )
            throw new HttpError(
              409,
              'REACTION_LIMIT',
              'This canvas has reached its reaction limit.',
            );
          await reactions.updateOne(
            { _id: id },
            {
              $setOnInsert: {
                boardId: req.params.id,
                objectId,
                emoji,
                userId: req.user.id,
                name: req.user.displayName,
                ...point,
                createdAt: new Date(),
              },
            },
            { upsert: true, session },
          );
        });
      }
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          await saveReaction();
          break;
        } catch (error) {
          if (attempt === 4 || !(error instanceof HttpError) || error.code !== 'REACTION_CHANGED')
            throw error;
        }
      }
      res.json({ ok: true });
    }),
  );
  router.delete(
    '/boards/:id/objects/:objectId/reactions/:emoji',
    route(async (req, res) => {
      await membership(db, req.params.id, req.user.id);
      const emoji = z.enum(REACTION_KINDS).parse(req.params.emoji);
      await transaction(db, async (session) => {
        await reactions.deleteOne(
          { _id: `${req.params.id}:${req.params.objectId}:${emoji}:${req.user.id}` },
          { session },
        );
        await db
          .collection('boards')
          .updateOne({ id: req.params.id }, { $inc: { playfulFence: 1 } }, { session });
      });
      res.status(204).end();
    }),
  );
  return router;
}
