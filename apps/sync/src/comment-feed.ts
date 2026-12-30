import type { ChangeStream, Db } from 'mongodb';
import { setTimeout as delay } from 'node:timers/promises';
import { logger, supportsTransactions } from '@syncteam/server';

// Watch the board counter rather than client messages: notifications describe
// committed REST changes, including offline outbox replay on another API node.
export function commentFeed(
  db: Db,
  boards: () => string[],
  changed: (boardId: string, kind: 'comments' | 'playful') => Promise<void>,
) {
  const revisions = new Map<string, number>();
  const abort = new AbortController();
  let stream: ChangeStream | undefined;
  let healthy = false,
    polling = false,
    lastPoll = 0;
  async function deliver(id: string, revision: number, kind: 'comments' | 'playful' = 'comments') {
    const key = `${kind}:${id}`;
    if (!boards().includes(id) || revision <= (revisions.get(key) ?? (kind === 'playful' ? 0 : -1)))
      return;
    await changed(id, kind);
    revisions.set(key, revision);
  }
  const watching = (async () => {
    if (!(await supportsTransactions(db))) return;
    while (!abort.signal.aborted) {
      try {
        stream = db.collection('boards').watch(
          [
            {
              $match: {
                operationType: 'update',
                $or: [
                  { 'updateDescription.updatedFields.commentFence': { $exists: true } },
                  { 'updateDescription.updatedFields.playfulFence': { $exists: true } },
                ],
              },
            },
          ],
          { fullDocument: 'updateLookup', batchSize: 32, maxAwaitTimeMS: 1000 },
        );
        healthy = true;
        // Reopening without a resume token requires an authoritative catch-up.
        lastPoll = 0;
        for await (const event of stream) {
          if (abort.signal.aborted) break;
          if ('fullDocument' in event && event.fullDocument) {
            await deliver(event.fullDocument.id, Number(event.fullDocument.commentFence ?? 0));
            await deliver(
              event.fullDocument.id,
              Number(event.fullDocument.playfulFence ?? 0),
              'playful',
            );
          }
        }
      } catch {
        if (!abort.signal.aborted)
          logger.warn('Comment stream interrupted; recovery polling is active');
      } finally {
        healthy = false;
        await stream?.close().catch(() => {});
        stream = undefined;
      }
      if (!abort.signal.aborted)
        await delay(1000, undefined, { signal: abort.signal, ref: false }).catch(() => {});
    }
  })().catch((error) => logger.warn({ error }, 'Comment stream unavailable'));
  async function poll() {
    if (polling || abort.signal.aborted || (healthy && Date.now() - lastPoll < 30000)) return;
    const ids = boards();
    const active = new Set(ids);
    for (const id of revisions.keys())
      if (!active.has(id.slice(id.indexOf(':') + 1))) revisions.delete(id);
    if (!ids.length) return;
    polling = true;
    try {
      for await (const board of db
        .collection('boards')
        .find(
          { id: { $in: ids }, deleted: { $ne: true } },
          { projection: { id: 1, commentFence: 1, playfulFence: 1 } },
        )) {
        await deliver(board.id, Number(board.commentFence ?? 0));
        await deliver(board.id, Number(board.playfulFence ?? 0), 'playful');
      }
      lastPoll = Date.now();
    } finally {
      polling = false;
    }
  }
  const recoveryMs = Number(process.env.COMMENT_RECOVERY_POLL_MS ?? 2000);
  if (!Number.isInteger(recoveryMs) || recoveryMs < 1000 || recoveryMs > 60000)
    throw new Error('COMMENT_RECOVERY_POLL_MS must be between one and sixty seconds');
  const timer = setInterval(
    () => void poll().catch((error) => logger.warn({ error }, 'Comment catch-up deferred')),
    recoveryMs,
  );
  timer.unref();
  return {
    async close() {
      abort.abort();
      clearInterval(timer);
      await stream?.close().catch(() => {});
      await watching;
      while (polling) await delay(10);
    },
  };
}
