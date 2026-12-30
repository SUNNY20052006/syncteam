import type { Db } from 'mongodb';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { HttpError } from '@syncteam/server';

export type OwnerFence = { nodeId: string; epoch: number };
export type ServingOwner = OwnerFence & { deadline: number; endpoint: string };
export const OWNER_LEASE_MS = Number(process.env.SYNC_OWNER_LEASE_MS ?? 5000);
export const ownerDeadline = (started: number) => started + OWNER_LEASE_MS - 500;
if (!Number.isInteger(OWNER_LEASE_MS) || OWNER_LEASE_MS < 3000 || OWNER_LEASE_MS > 30000)
  throw new Error('SYNC_OWNER_LEASE_MS must be between 3000 and 30000');
export async function registerWorker(db: Db, nodeId: string, endpoint: string) {
  await db
    .collection<any>('sync_nodes')
    .updateOne(
      { _id: nodeId },
      [{ $set: { endpoint, expiresAt: { $add: ['$$NOW', OWNER_LEASE_MS] } } }],
      { upsert: true },
    );
}
export async function routeOwner(db: Db, boardId: string, nodeId: string, endpoint: string) {
  const control = await db
    .collection('boards')
    .aggregate([
      { $match: { id: boardId, deleted: { $ne: true } } },
      {
        $project: {
          ownerNodeId: 1,
          live: { $gt: [{ $ifNull: ['$ownerLeaseUntil', new Date(0)] }, '$$NOW'] },
        },
      },
    ])
    .next();
  if (!control) throw new HttpError(403, 'ACCESS_DENIED', 'Board access ended.');
  if (!control.live) {
    let nodes = await db
      .collection<any>('sync_nodes')
      .find({ $expr: { $gt: ['$expiresAt', '$$NOW'] } })
      .toArray();
    if (nodes.length > 1 && control.ownerNodeId)
      nodes = nodes.filter((n) => n._id !== control.ownerNodeId);
    const score = (id: string) => createHash('sha256').update(`${boardId}:${id}`).digest('hex');
    nodes.sort((a, b) => score(b._id).localeCompare(score(a._id)));
    if (nodes[0] && nodes[0]._id !== nodeId)
      return {
        nodeId: nodes[0]._id as string,
        endpoint: nodes[0].endpoint as string,
        epoch: 0,
        deadline: 0,
      };
  }
  return resolveOwner(db, boardId, nodeId, endpoint);
}
export function ownerPredicate(owner: OwnerFence) {
  return {
    ownerNodeId: owner.nodeId,
    ownerEpoch: owner.epoch,
    $expr: { $gt: ['$ownerLeaseUntil', '$$NOW'] },
  };
}
export function canServe(owner?: ServingOwner) {
  return !owner || performance.now() < owner.deadline;
}
export async function resolveOwner(db: Db, boardId: string, nodeId: string, endpoint: string) {
  const started = performance.now();
  const current = await db.collection('boards').findOneAndUpdate(
    {
      id: boardId,
      deleted: { $ne: true },
      $expr: { $lte: [{ $ifNull: ['$ownerLeaseUntil', new Date(0)] }, '$$NOW'] },
    },
    [
      {
        $set: {
          syncMode: 'coordinator-v1',
          ownerNodeId: nodeId,
          ownerEndpoint: endpoint,
          ownerEpoch: { $add: [{ $ifNull: ['$ownerEpoch', 0] }, 1] },
          ownerLeaseUntil: { $add: ['$$NOW', OWNER_LEASE_MS] },
        },
      },
    ],
    { returnDocument: 'after', writeConcern: { w: 'majority', j: true } },
  );
  const board =
    current ?? (await db.collection('boards').findOne({ id: boardId, deleted: { $ne: true } }));
  if (!board?.ownerNodeId || !board.ownerEndpoint)
    throw new HttpError(503, 'OWNER_UNAVAILABLE', 'Canvas coordinator is unavailable.');
  return {
    nodeId: board.ownerNodeId as string,
    epoch: board.ownerEpoch as number,
    endpoint: board.ownerEndpoint as string,
    // Only a successful claim/renewal establishes local serving authority.
    deadline: current ? ownerDeadline(started) : 0,
  };
}
export async function renewOwner(db: Db, boardId: string, owner: ServingOwner) {
  const started = performance.now();
  if (!canServe(owner)) throw new HttpError(409, 'OWNER_FENCED', 'Canvas ownership expired.');
  const updated = await db
    .collection('boards')
    .updateOne({ id: boardId, ...ownerPredicate(owner) }, [
      { $set: { ownerLeaseUntil: { $add: ['$$NOW', OWNER_LEASE_MS] } } },
    ]);
  if (!updated.matchedCount) throw new HttpError(409, 'OWNER_FENCED', 'Canvas ownership changed.');
  owner.deadline = ownerDeadline(started);
}
export async function releaseOwner(db: Db, boardId: string, owner: OwnerFence) {
  await db
    .collection('boards')
    .updateOne({ id: boardId, ownerNodeId: owner.nodeId, ownerEpoch: owner.epoch }, [
      { $set: { ownerLeaseUntil: '$$NOW' } },
    ]);
}
export async function renewOwners(db: Db, targets: { id: string; owner: ServingOwner }[]) {
  const started = performance.now();
  const active = targets.filter(({ owner }) => canServe(owner));
  if (!active.length) return new Set<string>();
  const result = await db.collection('boards').bulkWrite(
    active.map(({ id, owner }) => ({
      updateOne: {
        filter: { id, ...ownerPredicate(owner) },
        update: [{ $set: { ownerLeaseUntil: { $add: ['$$NOW', OWNER_LEASE_MS] } } }],
      },
    })),
    { ordered: false, writeConcern: { w: 'majority', j: true } },
  );
  let valid = new Set(active.map(({ id }) => id));
  if (result.matchedCount !== active.length) {
    const boards = await db
      .collection('boards')
      .find({ id: { $in: active.map((t) => t.id) }, $expr: { $gt: ['$ownerLeaseUntil', '$$NOW'] } })
      .project({ id: 1, ownerNodeId: 1, ownerEpoch: 1 })
      .toArray();
    valid = new Set(
      active
        .filter(({ id, owner }) =>
          boards.some(
            (b) => b.id === id && b.ownerNodeId === owner.nodeId && b.ownerEpoch === owner.epoch,
          ),
        )
        .map((t) => t.id),
    );
  }
  for (const target of active)
    if (valid.has(target.id)) target.owner.deadline = ownerDeadline(started);
  return valid;
}
