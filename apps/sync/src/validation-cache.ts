import * as Y from 'yjs';
import { validateDocument } from '@syncteam/shared';
import { prepareRetained, type ValidationInput, type ValidationResult } from './validation';

export type ValidationKey = {
  boardId: string;
  ownerEpoch: number;
  committedSequence: number;
  workerGeneration: string;
  batchId: string;
};
type Entry = { key: ValidationKey; doc: Y.Doc; prepared?: string; bytes: number; touched: number };
export type CacheReply = {
  status:
    'loaded' | 'prepared' | 'miss' | 'reload' | 'capacity' | 'committed' | 'discarded' | 'touched';
  key: ValidationKey;
  result?: ValidationResult;
};
export type CacheStats = {
  hits: number;
  misses: number;
  reloads: number;
  evictions: number;
  entries: number;
  prepared: number;
  decodedBytes: number;
};
const revisionMatches = (a: ValidationKey, b: ValidationKey) =>
  a.boardId === b.boardId &&
  a.ownerEpoch === b.ownerEpoch &&
  a.committedSequence === b.committedSequence &&
  a.workerGeneration === b.workerGeneration;
// A prepared document is disposable staging state. Only the coordinator's durable
// outcome can promote it; there is no Yjs/UndoManager rollback on received data.
export class ValidationCache {
  private entries = new Map<string, Entry>();
  private totals = { hits: 0, misses: 0, reloads: 0, evictions: 0 };
  constructor(
    readonly generation: string,
    private limits = {
      rooms: Number(process.env.SYNC_VALIDATION_CACHE_ROOMS ?? 4),
      bytes: Number(process.env.SYNC_VALIDATION_CACHE_BYTES ?? 24 * 1024 * 1024),
      rss: Number(process.env.SYNC_RSS_SOFT_MB ?? 300) * 1024 * 1024,
      idleMs: Number(process.env.SYNC_VALIDATION_CACHE_IDLE_MS ?? 30000),
    },
  ) {
    if (
      ![limits.rooms, limits.bytes, limits.rss, limits.idleMs].every(Number.isSafeInteger) ||
      !Number.isInteger(limits.rooms) ||
      limits.rooms < 1 ||
      limits.bytes < 1024 ||
      limits.rss < 1024 ||
      limits.idleMs < 0
    )
      throw new Error('Invalid validation cache limits');
  }
  get stats(): CacheStats {
    return {
      ...this.totals,
      entries: this.entries.size,
      prepared: [...this.entries.values()].filter((e) => e.prepared).length,
      decodedBytes: [...this.entries.values()].reduce((n, e) => n + e.bytes, 0),
    };
  }
  private assertGeneration(key: ValidationKey) {
    if (key.workerGeneration !== this.generation) throw new Error('Stale worker generation');
  }
  private drop(boardId: string) {
    this.entries.get(boardId)?.doc.destroy();
    this.entries.delete(boardId);
  }
  sweep(now = performance.now(), pressure = process.memoryUsage.rss() >= this.limits.rss) {
    for (const [id, entry] of this.entries) {
      if (
        !entry.prepared &&
        (now - entry.touched > this.limits.idleMs ||
          (pressure && now - entry.touched > Math.min(5000, this.limits.idleMs)))
      ) {
        this.drop(id);
        this.totals.evictions++;
      }
    }
  }
  load(key: ValidationKey, state: Uint8Array): CacheReply {
    this.assertGeneration(key);
    this.sweep();
    if (this.entries.get(key.boardId)?.prepared) throw new Error('Prepared outcome unresolved');
    this.drop(key.boardId);
    if (process.memoryUsage.rss() >= this.limits.rss) return { status: 'capacity', key };
    const doc = new Y.Doc();
    try {
      Y.applyUpdateV2(doc, state);
      validateDocument(doc);
      const structs = [...doc.store.clients.values()].reduce((n, values) => n + values.length, 0);
      const bytes = Math.max(state.byteLength * 4, structs * 128);
      while (
        this.entries.size >= this.limits.rooms ||
        this.stats.decodedBytes + bytes > this.limits.bytes
      ) {
        const idle = [...this.entries.values()]
          .filter(
            (e) =>
              !e.prepared && performance.now() - e.touched > Math.min(5000, this.limits.idleMs),
          )
          .sort((a, b) => a.touched - b.touched)[0];
        if (!idle) {
          doc.destroy();
          return { status: 'capacity', key };
        }
        this.drop(idle.key.boardId);
        this.totals.evictions++;
      }
      this.entries.set(key.boardId, { key, doc, bytes, touched: performance.now() });
      return { status: 'loaded', key };
    } catch (error) {
      doc.destroy();
      throw error;
    }
  }
  prepare(
    key: ValidationKey,
    updates: ValidationInput['updates'],
    incremental: boolean,
  ): CacheReply {
    this.assertGeneration(key);
    const entry = this.entries.get(key.boardId);
    if (entry?.prepared) throw new Error('Prepared outcome unresolved');
    if (!entry || !revisionMatches(entry.key, key)) {
      this.totals.misses++;
      return { status: 'miss', key };
    }
    try {
      const result = prepareRetained(entry.doc, updates, incremental);
      entry.prepared = key.batchId;
      entry.key = key;
      entry.touched = performance.now();
      entry.bytes += updates.reduce((n, u) => n + u.payload.byteLength * 2, 0);
      this.totals.hits++;
      return { status: 'prepared', key, result };
    } catch {
      this.drop(key.boardId);
      this.totals.reloads++;
      return { status: 'reload', key };
    }
  }
  commit(key: ValidationKey, sequence: number): CacheReply {
    this.assertGeneration(key);
    const entry = this.entries.get(key.boardId);
    if (
      !entry ||
      !revisionMatches(entry.key, key) ||
      entry.prepared !== key.batchId ||
      sequence !== key.committedSequence + 1
    )
      throw new Error('Stale commit confirmation');
    entry.prepared = undefined;
    entry.key = { ...key, committedSequence: sequence };
    entry.touched = performance.now();
    if (this.stats.decodedBytes > this.limits.bytes) {
      this.drop(key.boardId);
      this.totals.evictions++;
    }
    return { status: 'committed', key };
  }
  touch(key: ValidationKey, now = performance.now()): CacheReply {
    this.assertGeneration(key);
    const entry = this.entries.get(key.boardId);
    if (!entry || !revisionMatches(entry.key, key)) return { status: 'miss', key };
    entry.touched = now;
    return { status: 'touched', key };
  }
  discard(key: ValidationKey): CacheReply {
    this.assertGeneration(key);
    const entry = this.entries.get(key.boardId);
    if (
      entry &&
      revisionMatches(entry.key, key) &&
      (!entry.prepared || entry.prepared === key.batchId)
    )
      this.drop(key.boardId);
    return { status: 'discarded', key };
  }
  close() {
    for (const id of this.entries.keys()) this.drop(id);
  }
}
