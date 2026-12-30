import type { Binary, ClientSession, Db } from 'mongodb';
import { replayDocument } from '@syncteam/shared';
import { snapshotRead } from './transactions';

async function revision(db: Db, boardId: string, after: number, session?: ClientSession) {
  const board = await db
    .collection('boards')
    .findOne({ id: boardId, deleted: { $ne: true } }, { session });
  if (!board) throw new Error('Board no longer exists');
  const reset = after < 0 || after < (board.compactedThrough ?? 0);
  const snapshot = reset
    ? await db
        .collection('board_snapshots')
        .findOne({ boardId }, { sort: { upToSeq: -1, createdAt: -1 }, session })
    : null;
  const from = reset ? (snapshot?.upToSeq ?? 0) : after;
  const updates = await db
    .collection('board_updates')
    .find({ boardId, seq: { $gt: from } }, { session })
    .sort({ seq: 1 })
    .toArray();
  return {
    updates: [
      ...(snapshot ? [new Uint8Array((snapshot.state as Binary).buffer)] : []),
      ...updates.map((item) => new Uint8Array((item.update as Binary).buffer)),
    ],
    seq: board.seq ?? 0,
  };
}
export function readBoardUpdates(db: Db, boardId: string, after: number) {
  return snapshotRead(db, (session) => revision(db, boardId, after, session));
}
export async function loadBoardRevision(db: Db, boardId: string, session?: ClientSession) {
  const state = session
    ? await revision(db, boardId, -1, session)
    : await readBoardUpdates(db, boardId, -1);
  async function* updates() {
    yield* state.updates;
  }
  return { doc: await replayDocument(updates()), seq: state.seq };
}
export async function loadBoardDocument(db: Db, boardId: string) {
  return (await loadBoardRevision(db, boardId)).doc;
}
