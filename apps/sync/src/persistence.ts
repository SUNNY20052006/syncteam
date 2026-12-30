import * as Y from 'yjs';
import { MAX_BOARD_IMAGE_IDENTITIES, imageIdSchema } from '@syncteam/shared';
import { Binary, type Db } from 'mongodb';
import { randomUUID } from 'node:crypto';
import {
  HttpError,
  loadBoardRevision,
  supportsTransactions,
  transaction,
  currentEditorLease,
} from '@syncteam/server';
import { OWNER_LEASE_MS, ownerPredicate, type OwnerFence } from './ownership';
export { loadBoardDocument as loadDocument } from '@syncteam/server';
export async function persistUpdate(
  db: Db,
  boardId: string,
  update: Uint8Array,
  clientId: string,
  options: {
    userId?: string;
    expectedSeq?: number;
    owner?: OwnerFence;
    sources?: { clientId: string; userId: string; messageId: number }[];
    imageIds?: string[];
    deletedIds?: string[];
    game?: { revision?: number; id?: string; endAt?: number };
  } = {},
) {
  if (
    options.imageIds &&
    (options.imageIds.length > MAX_BOARD_IMAGE_IDENTITIES ||
      options.imageIds.some((id) => !imageIdSchema.safeParse(id).success))
  )
    throw new HttpError(400, 'IMAGE_REFERENCE_LIMIT', 'Invalid image recovery references.');
  return transaction(db, async (session) => {
    const board = await db.collection('boards').findOneAndUpdate(
      {
        id: boardId,
        deleted: { $ne: true },
        ...(options.userId || options.sources?.length ? { archived: { $ne: true } } : {}),
        ...(options.owner
          ? { ownerNodeId: options.owner.nodeId, ownerEpoch: options.owner.epoch }
          : { syncMode: { $ne: 'coordinator-v1' } }),
        ...(options.expectedSeq === undefined ? {} : { seq: options.expectedSeq }),
        ...(options.game
          ? options.game.id
            ? { 'gamePolicy.id': options.game.id, 'gamePolicy.revision': options.game.revision }
            : { gamePolicy: { $exists: false } }
          : {}),
        $expr: {
          $and: [
            ...(options.game?.endAt ? [{ $lt: ['$$NOW', new Date(options.game.endAt)] }] : []),
            ...(options.owner ? [ownerPredicate(options.owner).$expr] : []),
            ...(
              options.sources ?? (options.userId ? [{ userId: options.userId, clientId }] : [])
            ).map((source) => currentEditorLease(source.userId, source.clientId)),
          ],
        },
      },
      // The owner predicate above checks the live epoch and database clock.
      // Renew it in the same transaction as the sequence and journal row.
      options.owner && options.sources?.length
        ? [
            {
              $set: {
                seq: { $add: [{ $ifNull: ['$seq', 0] }, 1] },
                updatedAt: '$$NOW',
                ownerLeaseUntil: { $add: ['$$NOW', OWNER_LEASE_MS] },
              },
            },
          ]
        : { $inc: { seq: 1 }, $set: { updatedAt: new Date() } },
      { returnDocument: 'after', projection: { _id: 0, seq: 1 }, session },
    );
    if (!board) {
      const actual = await db
        .collection('boards')
        .aggregate([{ $match: { id: boardId } }, { $set: { serverNow: '$$NOW' } }], { session })
        .next();
      const code =
        options.game &&
        (actual?.gamePolicy?.id !== options.game.id ||
          actual?.gamePolicy?.revision !== options.game.revision ||
          (options.game.endAt && options.game.endAt <= actual?.serverNow?.getTime()))
          ? 'GAME_CHANGED'
          : actual?.syncMode === 'coordinator-v1' &&
              (!options.owner ||
                actual.ownerNodeId !== options.owner.nodeId ||
                actual.ownerEpoch !== options.owner.epoch ||
                actual.ownerLeaseUntil <= actual.serverNow)
            ? 'OWNER_FENCED'
            : actual?.archived && (options.userId || options.sources?.length)
              ? 'ACCESS_CHANGED'
              : options.expectedSeq !== undefined && actual?.seq !== options.expectedSeq
                ? 'REVISION_CONFLICT'
                : options.userId || options.sources?.length
                  ? 'EDITOR_LEASE_EXPIRED'
                  : 'OWNER_FENCED';
      throw new HttpError(
        409,
        code,
        'Canvas revision, ownership or editor authority changed. Reconnect to recover.',
      );
    }
    if (options.imageIds?.length) {
      const pins = db.collection('canvas_image_pins');
      const ids = [...new Set(options.imageIds)];
      const existing = new Set(
        await pins.distinct('imageId', { boardId, imageId: { $in: ids } }, { session }),
      );
      const fresh = ids.filter((id) => !existing.has(id));
      if (
        fresh.length &&
        (await pins.countDocuments({ boardId }, { session, limit: MAX_BOARD_IMAGE_IDENTITIES })) +
          fresh.length >
          MAX_BOARD_IMAGE_IDENTITIES
      )
        throw new HttpError(
          409,
          'IMAGE_RECOVERY_LIMIT',
          'This canvas has reached its image recovery limit. Export a copy or create a new canvas.',
        );
      if (fresh.length)
        await pins.bulkWrite(
          fresh.map((imageId) => ({
            updateOne: {
              filter: { boardId, imageId },
              update: { $setOnInsert: { boardId, imageId, createdAt: new Date() } },
              upsert: true,
            },
          })),
          { session },
        );
    }
    await db.collection('board_updates').insertOne(
      {
        boardId,
        seq: board.seq,
        update: new Binary(Buffer.from(update)),
        clientId,
        ...(options.sources ? { sources: options.sources } : {}),
        createdAt: new Date(),
      },
      session ? { session } : { writeConcern: { w: 'majority', j: true } },
    );
    // Deleted-target reaction cleanup participates in this journal transaction.
    if (options.deletedIds?.length) {
      if (
        options.deletedIds.length > 10000 ||
        options.deletedIds.some((id) => !id.length || id.length > 64)
      )
        throw new HttpError(400, 'INVALID_DELETION', 'Invalid deleted object references.');
      const removed = await db
        .collection('board_reactions')
        .deleteMany({ boardId, objectId: { $in: options.deletedIds } }, { session });
      if (removed.deletedCount)
        await db
          .collection('boards')
          .updateOne({ id: boardId }, { $inc: { playfulFence: 1 } }, { session });
    }
    return board.seq as number;
  });
}

export async function compactBoard(db: Db, boardId: string, owner?: OwnerFence) {
  if (!(await supportsTransactions(db))) return false;
  const token = randomUUID();
  const boards = db.collection('boards');
  const claim = await boards.updateOne(
    {
      id: boardId,
      deleted: { $ne: true },
      $or: [{ compactionUntil: { $exists: false } }, { compactionUntil: { $lt: new Date() } }],
    },
    { $set: { compactionToken: token, compactionUntil: new Date(Date.now() + 60000) } },
  );
  if (!claim.modifiedCount) return false;
  try {
    const { doc, seq } = await loadBoardRevision(db, boardId);
    let state: Binary;
    try {
      state = new Binary(Buffer.from(Y.encodeStateAsUpdateV2(doc)));
    } finally {
      doc.destroy();
    }
    return await transaction(db, async (session) => {
      const fenced = await boards.updateOne(
        {
          id: boardId,
          deleted: { $ne: true },
          ...(owner ? ownerPredicate(owner) : { syncMode: { $ne: 'coordinator-v1' } }),
          compactionToken: token,
          compactionUntil: { $gt: new Date() },
        },
        { $max: { compactedThrough: seq }, $inc: { compactionFence: 1 } },
        { session },
      );
      if (!fenced.modifiedCount) throw new Error('Compaction lease expired');
      await db.collection('board_snapshots').insertOne(
        {
          boardId,
          upToSeq: seq,
          state,
          createdAt: new Date(),
          label: 'Automatic checkpoint',
        },
        { session },
      );
      await db.collection('board_updates').deleteMany({ boardId, seq: { $lte: seq } }, { session });
      const keep = Math.max(2, Number(process.env.SNAPSHOT_RETENTION ?? 100));
      const older = await db
        .collection('board_snapshots')
        .find({ boardId }, { session })
        .sort({ upToSeq: -1, createdAt: -1 })
        .skip(keep)
        .project({ _id: 1 })
        .toArray();
      if (older.length)
        await db
          .collection('board_snapshots')
          .deleteMany({ _id: { $in: older.map((s) => s._id) } }, { session });
      return true;
    });
  } finally {
    await boards.updateOne(
      { id: boardId, compactionToken: token },
      { $unset: { compactionToken: '', compactionUntil: '' } },
    );
  }
}
export async function snapshotDocument(db: Db, boardId: string, doc: Y.Doc) {
  // Owned boards checkpoint only through the fenced compactor.
  if ((await db.collection('boards').findOne({ id: boardId }))?.syncMode === 'coordinator-v1')
    return;
  await transaction(db, async (session) => {
    const fenced = await db
      .collection('boards')
      .updateOne(
        { id: boardId, deleted: { $ne: true }, syncMode: { $ne: 'coordinator-v1' } },
        { $inc: { compactionFence: 1 } },
        { session },
      );
    if (!fenced.matchedCount) return;
    await db.collection('board_snapshots').insertOne(
      {
        boardId,
        state: new Binary(Buffer.from(Y.encodeStateAsUpdateV2(doc))),
        createdAt: new Date(),
        label: 'Automatic checkpoint',
      },
      { session },
    );
  });
  // Do not prune acknowledged updates without a transaction and a fenced compaction lease.
  // Keeping the log is deliberate: correctness takes priority over premature compaction.
}
