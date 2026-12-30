import { randomUUID } from 'node:crypto';
import { Binary, type ClientSession, type Db } from 'mongodb';
import * as Y from 'yjs';
import { z } from 'zod';
import {
  addObject,
  readObjects,
  validateDocument,
  boardBounds,
  connectionPathPoints,
  erasureFrame,
  rotateObjectPoint,
  isEdge,
  type CanvasObject,
  type CreationCredit,
} from '@syncteam/shared';
import { HttpError, loadBoardDocument, membership, type Identity } from '@syncteam/server';
import type { canvasAssets } from './canvas-assets';

export type Assets = ReturnType<typeof canvasAssets>;
export const selectionSchema = z
  .array(z.string().min(1).max(64))
  .min(1)
  .max(1000)
  .refine((v) => new Set(v).size === v.length);

export async function sourceArtwork(db: Db, boardId: string, user: Identity, ids?: string[]) {
  const access = await membership(db, boardId, user.id);
  if (access.role !== 'owner' && !access.board.allowRemix)
    throw new HttpError(
      403,
      'REMIX_NOT_ALLOWED',
      'The creator needs to allow sticker copying before this artwork can be copied.',
    );
  const doc = await loadBoardDocument(db, boardId);
  try {
    const all = readObjects(doc),
      selected = ids ? all.filter((o) => ids.includes(o.id)) : all;
    if (!selected.length || (ids && selected.length !== ids.length))
      throw new HttpError(
        404,
        'ARTWORK_NOT_FOUND',
        'Choose artwork that is still on the source canvas.',
      );
    return { all, selected, board: access.board };
  } finally {
    doc.destroy();
  }
}

export async function copyArtwork(
  assets: Assets,
  sourceBoardId: string,
  destination: string,
  selected: CanvasObject[],
  all: CanvasObject[],
  at = { x: 100, y: 100 },
  session?: ClientSession,
  maxSize?: number,
) {
  const ids = new Map(selected.map((o) => [o.id, randomUUID()])),
    groups = new Map<string, string>(),
    images = new Map<string, string>();
  const bounds = boardBounds(selected),
    scale = maxSize ? Math.min(1, maxSize / Math.max(bounds.w, bounds.h, 1)) : 1;
  for (const o of selected)
    if (o.imageId && !images.has(o.imageId)) {
      const bytes = await assets.get(sourceBoardId, o.imageId);
      images.set(o.imageId, (await assets.put(destination, bytes, undefined, session)).imageId);
    }
  const objects = selected.map((original) => {
    let o = { ...original };
    if (isEdge(o.type)) {
      const p = connectionPathPoints(o, all);
      o = { ...o, x: p[0], y: p[1], w: p.at(-2)! - p[0], h: p.at(-1)! - p[1], rotation: 0 };
    }
    if (
      isEdge(original.type) &&
      !original.fromId &&
      !original.toId &&
      original.rotation &&
      original.erasures
    ) {
      const before = erasureFrame(original, all),
        after = erasureFrame(o, all);
      o.erasures = Object.fromEntries(
        Object.entries(original.erasures).map(([id, p]) => [
          id,
          p.map((_, j) => {
            const at = j - (j % 2),
              world = rotateObjectPoint(original, p[at] * before.w, p[at + 1] * before.h);
            return j % 2
              ? (world.y - after.y) / (after.h || 1)
              : (world.x - after.x) / (after.w || 1);
          }),
        ]),
      );
    }
    if (o.groupId && !groups.has(o.groupId)) groups.set(o.groupId, randomUUID());
    return {
      ...o,
      id: ids.get(o.id)!,
      x: at.x + (o.x - bounds.x) * scale,
      y: at.y + (o.y - bounds.y) * scale,
      w: o.w * scale,
      h: o.h * scale,
      points: o.points.map((p) => p * scale),
      strokeWidth: o.strokeWidth * scale,
      fontSize: Math.max(1, o.fontSize * scale),
      textRuns: o.textRuns?.map((r) => ({
        ...r,
        ...(r.fontSize ? { fontSize: Math.max(1, r.fontSize * scale) } : {}),
      })),
      fromId: ids.get(o.fromId ?? ''),
      toId: ids.get(o.toId ?? ''),
      groupId: groups.get(o.groupId ?? ''),
      imageId: o.imageId ? images.get(o.imageId) : undefined,
    };
  });
  // MongoDB materializes undefined optional fields as null on a retry.
  // Keep the wire payload canonical and identical for the first response.
  return objects.map(
    (o) =>
      Object.fromEntries(
        Object.entries(o).filter(([, value]) => value !== undefined),
      ) as unknown as CanvasObject,
  );
}

export async function insertNewCanvas(
  db: Db,
  user: Identity,
  title: string,
  objects: CanvasObject[],
  session?: ClientSession,
  options: {
    id?: string;
    libraryStickerId?: string;
    gameResultId?: string;
    credits?: CreationCredit[];
    memberCopies?: { userId: string; role: string }[];
  } = {},
) {
  const id = options.id ?? randomUUID(),
    now = new Date(),
    doc = new Y.Doc();
  try {
    for (const o of objects) addObject(doc, o);
    validateDocument(doc);
    const board = {
      id,
      title,
      ownerId: user.id,
      createdAt: now,
      updatedAt: now,
      archived: false,
      maxEditors: 4,
      seq: 1,
      syncMode: 0,
      ownerNodeId: 0,
      ownerEpoch: 0,
      ownerEndpoint: 0,
      ownerLeaseUntil: 0,
      ...(options.libraryStickerId ? { libraryStickerId: options.libraryStickerId } : {}),
      ...(options.gameResultId ? { gameResultId: options.gameResultId } : {}),
      ...(options.credits ? { credits: options.credits } : {}),
    };
    await db.collection('boards').insertOne(board, { session });
    const members = [
      { userId: user.id, role: 'owner' },
      ...(options.memberCopies ?? []).filter((m) => m.userId !== user.id),
    ];
    await db.collection('memberships').insertMany(
      members.map((m) => ({ boardId: id, ...m, invitedBy: user.id, joinedAt: now })),
      { session },
    );
    await db.collection('board_updates').insertOne(
      {
        boardId: id,
        seq: 1,
        update: new Binary(Buffer.from(Y.encodeStateAsUpdateV2(doc))),
        clientId: 'creation',
        createdAt: now,
      },
      { session },
    );
    const images = [...new Set(objects.flatMap((o) => (o.imageId ? [o.imageId] : [])))];
    if (images.length)
      await db.collection('canvas_image_pins').insertMany(
        images.map((imageId) => ({ boardId: id, imageId, createdAt: now })),
        { session },
      );
    return { ...board, role: 'owner' as const };
  } finally {
    doc.destroy();
  }
}

export async function consentFence(
  db: Db,
  boardId: string,
  user: Identity,
  session?: ClientSession,
) {
  const board = await db
    .collection('boards')
    .findOne({ id: boardId, deleted: { $ne: true } }, { session });
  const member = await db
    .collection('memberships')
    .findOne({ boardId, userId: user.id }, { session });
  if (!board || !member || (member.role !== 'owner' && !board.allowRemix))
    throw new HttpError(
      403,
      'REMIX_NOT_ALLOWED',
      'The creator no longer allows this artwork to be copied.',
    );
  await db
    .collection('memberships')
    .updateOne(
      { boardId, userId: user.id, role: member.role },
      { $inc: { creationFence: 1 } },
      { session },
    );
  await db
    .collection('boards')
    .updateOne({ id: boardId }, { $inc: { creationFence: 1 } }, { session });
  return board;
}
