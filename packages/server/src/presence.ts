import type { Db } from 'mongodb';

export const PRESENCE_LEASE_MS = 60_000;
export function presenceCollection(db: Db) {
  return db.collection<{ _id: string; userId: string; boardId?: string; expiresAt: Date }>(
    'online_presence',
  );
}

export async function presenceTotals(db: Db) {
  const online = new Set<string>();
  const onCanvas = new Set<string>();
  const together = new Set<string>();
  const boards = new Map<string, string>();
  const rows = presenceCollection(db).aggregate<{ _id: { userId: string; boardId?: string } }>([
    { $match: { expiresAt: { $gt: new Date() } } },
    { $group: { _id: { userId: '$userId', boardId: '$boardId' } } },
  ]);
  for await (const {
    _id: { userId, boardId },
  } of rows) {
    online.add(userId);
    if (!boardId) continue;
    onCanvas.add(userId);
    const first = boards.get(boardId);
    if (first) {
      together.add(first);
      together.add(userId);
    } else boards.set(boardId, userId);
  }
  return { online: online.size, onCanvas: onCanvas.size, together: together.size };
}
