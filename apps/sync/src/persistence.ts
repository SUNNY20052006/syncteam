import * as Y from 'yjs';
import { Binary, type Db } from 'mongodb';
export async function loadDocument(db: Db, boardId: string) {
  const doc = new Y.Doc();
  const snapshot = await db
    .collection('board_snapshots')
    .findOne({ boardId }, { sort: { createdAt: -1 } });
  if (snapshot) Y.applyUpdateV2(doc, new Uint8Array((snapshot.state as Binary).buffer));
  // Replay the complete retained log. Sequence allocation and insert can race across nodes;
  // skipping by snapshot sequence would silently discard an earlier, late-arriving write.
  for await (const item of db.collection('board_updates').find({ boardId }).sort({ seq: 1 }))
    Y.applyUpdateV2(doc, new Uint8Array((item.update as Binary).buffer));
  return doc;
}
export async function persistUpdate(db: Db, boardId: string, update: Uint8Array, clientId: string) {
  const board = await db
    .collection('boards')
    .findOneAndUpdate(
      { id: boardId, deleted: { $ne: true } },
      { $inc: { seq: 1 }, $set: { updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
  if (!board) throw new Error('Board no longer exists');
  await db.collection('board_updates').insertOne(
    {
      boardId,
      seq: board.seq,
      update: new Binary(Buffer.from(update)),
      clientId,
      createdAt: new Date(),
    },
    { writeConcern: { w: 'majority', j: true } },
  );
}
export async function snapshotDocument(db: Db, boardId: string, doc: Y.Doc) {
  if (!(await db.collection('boards').findOne({ id: boardId, deleted: { $ne: true } }))) return;
  await db.collection('board_snapshots').insertOne({
    boardId,
    state: new Binary(Buffer.from(Y.encodeStateAsUpdateV2(doc))),
    createdAt: new Date(),
    label: 'Automatic checkpoint',
  });
  // Do not prune acknowledged updates without a transaction and a fenced compaction lease.
  // Keeping the log is deliberate: correctness takes priority over premature compaction.
}
