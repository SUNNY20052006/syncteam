import type { Db } from 'mongodb';
import { loadBoardRevision, supportsTransactions, transaction } from '@syncteam/server';
import { readObjects, readSnapshotObjects } from '@syncteam/shared';

// Published assets are recovery data: local undo and offline documents have no
// expiry. Only abandoned uploads and permanently deleted boards are collectible.
export async function collectUnusedImages(
  db: Db,
  options: { now?: Date; graceDays?: number; limit?: number; dryRun?: boolean } = {},
) {
  if (!(await supportsTransactions(db)))
    throw new Error('Image cleanup requires a MongoDB replica set');
  const grace = options.graceDays ?? Number(process.env.CANVAS_ASSET_GC_GRACE_DAYS ?? 30);
  const limit = options.limit ?? 20;
  if (
    !Number.isFinite(grace) ||
    grace < 1 ||
    grace > 3650 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 200
  )
    throw new Error('Invalid image cleanup retention or batch limit');
  const cutoff = new Date((options.now ?? new Date()).getTime() - grace * 86400000);
  const images = db.collection<any>('canvas_images');
  const pins = db.collection('canvas_image_pins');
  const boards = db.collection('boards');
  const result = {
    scanned: 0,
    deleted: 0,
    reclaimedBytes: 0,
    retained: 0,
    dryRun: !!options.dryRun,
  };
  const deletedBoards = await boards
    .aggregate([
      { $match: { deleted: true, deletedAt: { $lt: cutoff } } },
      {
        $lookup: {
          from: 'canvas_images',
          localField: 'id',
          foreignField: 'boardId',
          pipeline: [{ $limit: 1 }, { $project: { _id: 1 } }],
          as: 'images',
        },
      },
      { $match: { 'images.0': { $exists: true } } },
      { $project: { id: 1 } },
      { $limit: limit },
    ])
    .toArray();
  const candidates = await images
    .find({ boardId: { $in: deletedBoards.map((b) => b.id) } })
    .project({ data: 0 })
    .limit(limit)
    .toArray();
  if (candidates.length < limit)
    candidates.push(
      ...(await images
        .aggregate([
          { $match: { gcVersion: 1, touchedAt: { $lt: cutoff }, readAt: { $exists: false } } },
          {
            $lookup: {
              from: 'canvas_image_pins',
              let: { b: '$boardId', i: '$imageId' },
              pipeline: [
                {
                  $match: {
                    $expr: { $and: [{ $eq: ['$boardId', '$$b'] }, { $eq: ['$imageId', '$$i'] }] },
                  },
                },
                { $limit: 1 },
                { $project: { _id: 1 } },
              ],
              as: 'pins',
            },
          },
          { $match: { pins: { $size: 0 } } },
          { $project: { data: 0, pins: 0 } },
          { $limit: limit - candidates.length },
        ])
        .toArray()),
    );
  const unique = new Map(candidates.map((image) => [image._id, image]));
  const protection = new Map<string, { seq: number; ids: Set<string> }>();
  for (const image of unique.values()) {
    result.scanned++;
    if (
      await db
        .collection('game_round_results')
        .findOne(
          { resultBoardId: image.boardId, imageIds: image.imageId },
          { projection: { _id: 1 } },
        )
    ) {
      result.retained++;
      continue;
    }
    const board = await boards.findOne({ id: image.boardId });
    const permanentlyDeleted =
      board?.deleted && board.deletedAt instanceof Date && board.deletedAt < cutoff;
    if (
      !board ||
      (board.deleted && !permanentlyDeleted) ||
      board.editorLeases?.some((lease: any) => lease.expiresAt > new Date())
    ) {
      result.retained++;
      continue;
    }
    let protectedBoard = protection.get(image.boardId);
    if (!permanentlyDeleted && !protectedBoard) {
      const { doc, seq } = await loadBoardRevision(db, image.boardId);
      const ids = new Set<string>();
      const retain = (objects: ReturnType<typeof readObjects>) => {
        for (const o of objects) if (o.type === 'image' && o.imageId) ids.add(o.imageId);
      };
      try {
        retain(readObjects(doc));
      } finally {
        doc.destroy();
      }
      for await (const snapshot of db
        .collection('board_snapshots')
        .find({ boardId: image.boardId })
        .project({ state: 1 }))
        retain(readSnapshotObjects(new Uint8Array(snapshot.state.buffer)));
      protectedBoard = { seq, ids };
      protection.set(image.boardId, protectedBoard);
    }
    if (protectedBoard?.ids.has(image.imageId)) {
      result.retained++;
      continue;
    }
    if (options.dryRun) {
      result.deleted++;
      result.reclaimedBytes += image.bytes;
      continue;
    }
    const removed = await transaction(db, async (session) => {
      // This write conflicts with journal commits and their image pins.
      const fenced = await boards.updateOne(
        permanentlyDeleted
          ? { id: image.boardId, deleted: true, deletedAt: { $lt: cutoff } }
          : { id: image.boardId, deleted: { $ne: true }, seq: protectedBoard!.seq },
        { $inc: { assetGcFence: 1 } },
        { session },
      );
      if (!fenced.matchedCount) return false;
      if (
        !permanentlyDeleted &&
        (await pins.findOne({ boardId: image.boardId, imageId: image.imageId }, { session }))
      )
        return false;
      const deleted = await images.findOneAndDelete(
        {
          _id: image._id,
          ...(!permanentlyDeleted
            ? { gcVersion: 1, touchedAt: { $lt: cutoff }, readAt: { $exists: false } }
            : {}),
        },
        { session },
      );
      if (!deleted) return false;
      const usage = await db
        .collection<any>('storage_usage')
        .updateOne(
          { _id: 'canvas-images', bytes: { $gte: deleted.bytes } },
          { $inc: { bytes: -deleted.bytes } },
          { session },
        );
      if (!usage.modifiedCount)
        throw new Error('Image usage accounting is inconsistent; retaining the image');
      if (permanentlyDeleted) {
        await pins.deleteOne({ boardId: image.boardId, imageId: image.imageId }, { session });
        const removedIdentity = await db
          .collection<any>('canvas_image_identities')
          .deleteOne({ _id: image._id }, { session });
        if (removedIdentity.deletedCount)
          await db
            .collection<any>('storage_usage')
            .updateOne(
              { _id: `canvas-image-identities:${image.boardId}`, count: { $gt: 0 } },
              { $inc: { count: -1 } },
              { session },
            );
      }
      return true;
    });
    if (removed) {
      result.deleted++;
      result.reclaimedBytes += image.bytes;
    } else result.retained++;
  }
  return result;
}
