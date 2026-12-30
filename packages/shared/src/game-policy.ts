import * as Y from 'yjs';
import { readObjects, objectBounds, type CanvasObject } from './index';
import type { GamePolicy, GameArea } from './playful';
export function overlapsGame(a: GameArea, b: GameArea) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}
export function gameAreaWritable(policy: GamePolicy, userId: string, now = Date.now()) {
  return (
    policy.phase === 'revealed' ||
    policy.phase === 'ended' ||
    (policy.phase === 'running' &&
      policy.mode !== 'secret-reveal' &&
      policy.participants.includes(userId) &&
      !!policy.endAt &&
      policy.endAt > now &&
      (policy.mode !== 'pass-the-doodle' || policy.activeUserId === userId))
  );
}
export function gameCanvasLocked(policy: GamePolicy, userId: string, now = Date.now()) {
  return (
    policy.mode === 'pass-the-doodle' &&
    (policy.phase === 'running' || policy.phase === 'paused') &&
    !gameAreaWritable(policy, userId, now)
  );
}
// Check actual changed geometry, including dependencies; client tags are not authority.
export function assertGameChanges(
  before: Y.Doc,
  after: Y.Doc,
  policy: GamePolicy,
  userId: string,
  now = Date.now(),
) {
  if (gameAreaWritable(policy, userId, now)) return;
  const previous = readObjects(before),
    next = readObjects(after),
    old = new Map(previous.map((o) => [o.id, o])),
    fresh = new Map(next.map((o) => [o.id, o]));
  if (gameCanvasLocked(policy, userId, now)) {
    if (JSON.stringify(previous) !== JSON.stringify(next))
      throw new Error('It is another player’s turn. Only the current player can edit this canvas.');
    return;
  }
  const changed = new Set(
    [...old.keys(), ...fresh.keys()].filter(
      (id) => JSON.stringify(old.get(id)) !== JSON.stringify(fresh.get(id)),
    ),
  );
  for (const o of [...previous, ...next])
    if ((o.fromId && changed.has(o.fromId)) || (o.toId && changed.has(o.toId))) changed.add(o.id);
  function protectedObject(o: CanvasObject | undefined, all: CanvasObject[]) {
    return !!o && overlapsGame(objectBounds(o, all), policy.area);
  }
  for (const id of changed)
    if (protectedObject(old.get(id), previous) || protectedObject(fresh.get(id), next))
      throw new Error(
        'This round area is reserved for the current player. You can keep editing outside it.',
      );
  const oldOrder = previous.filter((o) => protectedObject(o, previous)).map((o) => o.id),
    newOrder = next.filter((o) => protectedObject(o, next)).map((o) => o.id);
  if (JSON.stringify(oldOrder) !== JSON.stringify(newOrder))
    throw new Error('Only the current player can rearrange the round artwork.');
}
