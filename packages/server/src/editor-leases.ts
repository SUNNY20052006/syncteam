import type { ClientSession, Db } from 'mongodb';
import { transaction } from './transactions';

type Lease = { userId: string; clientId: string; expiresAt: Date };
export const EDITOR_LEASE_MS = 45000;
function leaseState(db: Db, boardId: string, session?: ClientSession) {
  return db
    .collection('boards')
    .aggregate(
      [
        { $match: { id: boardId, deleted: { $ne: true } } },
        { $project: { editorLeases: 1, serverNow: '$$NOW' } },
      ],
      { session },
    )
    .next();
}

export function currentEditorLease(userId: string, clientId: string) {
  return {
    $anyElementTrue: [
      {
        $map: {
          input: { $ifNull: ['$editorLeases', []] },
          as: 'lease',
          in: {
            $and: [
              { $eq: ['$$lease.userId', userId] },
              { $eq: ['$$lease.clientId', clientId] },
              { $gt: ['$$lease.expiresAt', '$$NOW'] },
            ],
          },
        },
      },
    ],
  };
}

export async function reserveEditor(db: Db, boardId: string, userId: string, clientId: string) {
  return transaction(db, async (session) => {
    const boards = db.collection('boards');
    const board = await leaseState(db, boardId, session);
    if (!board) return false;
    const now = (board.serverNow as Date).getTime();
    const leases = ((board.editorLeases ?? []) as Lease[]).filter(
      (lease) => lease.expiresAt.getTime() > now,
    );
    const users = new Set(leases.map((lease) => lease.userId));
    if (!users.has(userId) && users.size >= 4) return false;
    leases.push({ userId, clientId, expiresAt: new Date(now + EDITOR_LEASE_MS) });
    await boards.updateOne({ id: boardId }, { $set: { editorLeases: leases } }, { session });
    return true;
  });
}

export async function renewEditor(db: Db, boardId: string, userId: string, clientId: string) {
  return (await renewEditors(db, boardId, [{ userId, clientId }])).has(clientId);
}

export async function renewEditors(
  db: Db,
  boardId: string,
  clients: { userId: string; clientId: string }[],
) {
  if (!clients.length) return new Set<string>();
  const valid = {
    $and: [
      {
        $or: clients.map(({ userId, clientId }) => ({
          $and: [{ $eq: ['$$lease.userId', userId] }, { $eq: ['$$lease.clientId', clientId] }],
        })),
      },
      { $gt: ['$$lease.expiresAt', '$$NOW'] },
    ],
  };
  const board = await db.collection('boards').findOneAndUpdate(
    { id: boardId, deleted: { $ne: true } },
    [
      {
        $set: {
          editorLeases: {
            $map: {
              input: { $ifNull: ['$editorLeases', []] },
              as: 'lease',
              in: {
                $cond: [
                  valid,
                  {
                    $mergeObjects: ['$$lease', { expiresAt: { $add: ['$$NOW', EDITOR_LEASE_MS] } }],
                  },
                  '$$lease',
                ],
              },
            },
          },
        },
      },
    ],
    {
      returnDocument: 'after',
      projection: {
        _id: 0,
        activeClients: {
          $map: {
            input: {
              $filter: { input: { $ifNull: ['$editorLeases', []] }, as: 'lease', cond: valid },
            },
            as: 'lease',
            in: '$$lease.clientId',
          },
        },
      },
    },
  );
  return new Set<string>(board?.activeClients ?? []);
}

export async function releaseEditor(db: Db, boardId: string, clientId: string) {
  await db
    .collection('boards')
    .updateOne({ id: boardId }, { $pull: { editorLeases: { clientId } } } as never);
}
