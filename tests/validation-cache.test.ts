import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  objectsMap,
  patchObject,
  readObjects,
  CONFLICT_FIELDS,
  validateDocument,
} from '@syncteam/shared';
import { ValidationCache, type ValidationKey } from '../apps/sync/src/validation-cache';
import { ValidationPool } from '../apps/sync/src/validation-pool';
import { prepareBatch } from '../apps/sync/src/validation';
import { BatchController } from '../apps/sync/src/batch-controller';
const original = { ...process.env };
afterEach(() => {
  for (const name of Object.keys(process.env)) if (!(name in original)) delete process.env[name];
  Object.assign(process.env, original);
});
const limits = { rooms: 4, bytes: 24 * 1024 * 1024, rss: 8 * 1024 ** 3, idleMs: 30000 };
const key = (sequence = 1, batchId = 'batch-1'): ValidationKey => ({
  boardId: 'board',
  ownerEpoch: 7,
  committedSequence: sequence,
  workerGeneration: 'generation-1',
  batchId,
});
function board() {
  const doc = new Y.Doc();
  addObject(doc, { id: 'shape', type: 'rectangle', x: 1, y: 2 });
  return doc;
}
function change(doc: Y.Doc, x: number) {
  let update!: Uint8Array;
  const capture = (value: Uint8Array) => {
    update = value;
  };
  doc.on('updateV2', capture);
  patchObject(doc, 'shape', { x });
  doc.off('updateV2', capture);
  return { payload: update, offline: false };
}
describe('versioned validation cache', () => {
  it('keeps an active revision warm without promoting it, while stale touches and idle rooms still expire', () => {
    const cache = new ValidationCache('generation-1', limits),
      doc = board();
    try {
      cache.load(key(), Y.encodeStateAsUpdateV2(doc));
      const now = performance.now();
      expect(cache.touch({ ...key(), ownerEpoch: 8 }, now + 20000).status).toBe('miss');
      cache.sweep(now + 31000, false);
      expect(cache.stats.entries).toBe(0);
      cache.load(key(), Y.encodeStateAsUpdateV2(doc));
      cache.touch(key(), now + 20000);
      cache.sweep(now + 40000, false);
      expect(cache.stats.entries).toBe(1);
      expect(cache.stats.prepared).toBe(0);
      cache.sweep(now + 50001, false);
      expect(cache.stats.entries).toBe(0);
    } finally {
      cache.close();
      doc.destroy();
    }
  });
  it('checks changed conflict choices even when no canvas object changes', () => {
    const source = board();
    const state = Y.encodeStateAsUpdateV2(source);
    let payload!: Uint8Array;
    source.on('updateV2', (value) => {
      payload = value;
    });
    source
      .getMap(CONFLICT_FIELDS)
      .set(JSON.stringify(['shape', 'fill', source.clientID]), '<invalid>');
    const result = prepareBatch({
      state,
      updates: [{ payload, offline: false }],
      incremental: true,
    });
    expect(result.rejected).toEqual([0]);
    source.destroy();
  });
  it('retains whole-document limits and checks every changed object in incremental mode', () => {
    const doc = board();
    objectsMap(doc).get('shape')!.set('opacity', 2);
    expect(() => validateDocument(doc, new Set(['shape']))).toThrow('Invalid drawing style');
    doc.getMap('unsupported').set('x', 1);
    expect(() => validateDocument(doc, new Set())).toThrow('Invalid document field');
    doc.destroy();
  });
  it('requires the exact durable commit before advancing and preserves the committed coordinator document', () => {
    const cache = new ValidationCache('generation-1', limits),
      committed = board(),
      writer = new Y.Doc();
    Y.applyUpdateV2(writer, Y.encodeStateAsUpdateV2(committed));
    try {
      cache.load(key(), Y.encodeStateAsUpdateV2(committed));
      const prepared = cache.prepare(key(), [change(writer, 12)], true);
      expect(prepared.status).toBe('prepared');
      expect(readObjects(committed)[0].x).toBe(1);
      expect(() => cache.prepare(key(), [], true)).toThrow('unresolved');
      expect(() => cache.commit({ ...key(), batchId: 'wrong' }, 2)).toThrow('Stale');
      expect(() => cache.commit(key(), 3)).toThrow('Stale');
      cache.sweep(Infinity, true);
      expect(cache.stats.entries).toBe(1);
      Y.applyUpdateV2(committed, prepared.result!.update);
      cache.commit(key(), 2);
      cache.discard(key());
      expect(cache.stats.entries).toBe(1);
      const next = cache.prepare(key(2, 'batch-2'), [change(writer, 13)], true);
      expect(next.status).toBe('prepared');
      cache.commit(key(2, 'batch-2'), 3);
      expect(cache.stats.hits).toBe(2);
    } finally {
      cache.close();
      committed.destroy();
      writer.destroy();
    }
  });
  it('rejects stale generations, revisions, owner epochs and commit responses', () => {
    const cache = new ValidationCache('generation-1', limits),
      doc = board();
    try {
      cache.load(key(), Y.encodeStateAsUpdateV2(doc));
      expect(() => cache.prepare({ ...key(), workerGeneration: 'old' }, [], true)).toThrow(
        'generation',
      );
      expect(cache.prepare({ ...key(), ownerEpoch: 8 }, [], true).status).toBe('miss');
      expect(cache.prepare(key(2), [], true).status).toBe('miss');
      cache.prepare(key(), [change(doc, 4)], true);
      cache.discard({ ...key(), batchId: 'wrong' });
      expect(cache.stats.prepared).toBe(1);
      cache.discard(key());
      expect(cache.stats.entries).toBe(0);
      expect(() => cache.commit(key(), 2)).toThrow('Stale');
    } finally {
      cache.close();
      doc.destroy();
    }
  });
  it('evicts idle committed entries and refuses to evict an unresolved candidate for another room', () => {
    const cache = new ValidationCache('generation-1', { ...limits, rooms: 1 }),
      doc = board();
    try {
      cache.load(key(), Y.encodeStateAsUpdateV2(doc));
      cache.prepare(key(), [change(doc, 4)], true);
      expect(cache.load({ ...key(), boardId: 'other' }, Y.encodeStateAsUpdateV2(doc)).status).toBe(
        'capacity',
      );
      cache.commit(key(), 2);
      cache.sweep(performance.now(), true);
      expect(cache.stats.entries).toBe(1);
      cache.sweep(Infinity, false);
      expect(cache.stats.entries).toBe(0);
      expect(cache.stats.evictions).toBe(1);
    } finally {
      cache.close();
      doc.destroy();
    }
  });
  it('uses RSS and decoded-state admission controls without altering the durable source', () => {
    const doc = board();
    const rss = new ValidationCache('generation-1', { ...limits, rss: 1024 });
    const decoded = new ValidationCache('generation-1', { ...limits, bytes: 1024 });
    try {
      for (let i = 0; i < 50; i++)
        addObject(doc, { id: `extra-${i}`, type: 'rectangle', x: i, y: 0 });
      expect(rss.load(key(), Y.encodeStateAsUpdateV2(doc)).status).toBe('capacity');
      expect(decoded.load(key(), Y.encodeStateAsUpdateV2(doc)).status).toBe('capacity');
      expect(readObjects(doc)).toHaveLength(51);
    } finally {
      rss.close();
      decoded.close();
      doc.destroy();
    }
  });
  it('matches stateless validation across valid batches, rejected contributors and repeated recovery', () => {
    const cache = new ValidationCache('generation-1', limits),
      committed = board(),
      writer = new Y.Doc();
    Y.applyUpdateV2(writer, Y.encodeStateAsUpdateV2(committed));
    let revision = 1;
    try {
      cache.load(key(revision), Y.encodeStateAsUpdateV2(committed));
      for (let i = 0; i < 80; i++) {
        const updates = [change(writer, i + 100)];
        if (i % 7 === 0) {
          const bad = new Y.Doc();
          Y.applyUpdateV2(bad, Y.encodeStateAsUpdateV2(committed));
          // Make the malformed edit causally later, so random Yjs client IDs
          // cannot let the valid concurrent value hide the invalid field.
          Y.applyUpdateV2(bad, updates[0].payload);
          let payload!: Uint8Array;
          bad.on('updateV2', (u) => {
            payload = u;
          });
          objectsMap(bad).get('shape')!.set('x', NaN);
          updates.push({ payload, offline: false });
          bad.destroy();
        }
        const expected = prepareBatch({
          state: Y.encodeStateAsUpdateV2(committed),
          updates,
          incremental: true,
        });
        const batch = key(revision, `batch-${i}`),
          prepared = cache.prepare(batch, updates, true);
        expect(prepared.status).toBe(i % 7 === 0 ? 'reload' : 'prepared');
        if (prepared.status === 'reload') {
          expect(expected.rejected.length).toBeGreaterThan(0);
          Y.applyUpdateV2(committed, expected.update);
          revision++;
          cache.load(key(revision), Y.encodeStateAsUpdateV2(committed));
        } else {
          expect(prepared.result!.accepted).toEqual(expected.accepted);
          expect(prepared.result!.rejected).toEqual(expected.rejected);
          expect(prepared.result!.update).toEqual(expected.update);
          Y.applyUpdateV2(committed, prepared.result!.update);
          cache.commit(batch, ++revision);
        }
        expect(readObjects(committed)[0].x).toBe(i + 100);
      }
      expect(cache.stats.reloads).toBe(Math.ceil(80 / 7));
    } finally {
      cache.close();
      committed.destroy();
      writer.destroy();
    }
  });
});
describe('versioned worker lifecycle', () => {
  it('preloads a committed board before its first edit and releases that cache on room cleanup', async () => {
    process.env.SYNC_VALIDATION_CACHE = '1';
    process.env.SYNC_RSS_SOFT_MB = '2048';
    const pool = new ValidationPool(1),
      doc = board();
    const revision = { boardId: 'preloaded', ownerEpoch: 4, committedSequence: 1 };
    try {
      await pool.prime(revision, () => Y.encodeStateAsUpdateV2(doc));
      expect(pool.stats.entries).toBe(1);
      expect(pool.stats.prepared).toBe(0);
      const pending = await pool.prepare(revision, [change(doc, 55)], true, () => {
        throw Error('First edit must use the preloaded revision');
      });
      expect(pool.stats.misses).toBe(0);
      await pool.commit(pending.key, 2);
      await pool.forget(revision.boardId);
      expect(pool.stats.entries).toBe(0);
    } finally {
      await pool.close();
      doc.destroy();
    }
  });
  it('ignores responses from an older worker generation or a different request', async () => {
    process.env.SYNC_VALIDATION_CACHE = '1';
    process.env.SYNC_RSS_SOFT_MB = '2048';
    const pool = new ValidationPool(1),
      doc = board();
    try {
      const pending = pool.prepare(
        { boardId: 'board', ownerEpoch: 1, committedSequence: 1 },
        [],
        true,
        () => Y.encodeStateAsUpdateV2(doc),
      );
      const slot = (
        pool as unknown as {
          slots: {
            worker: { emit: (event: string, data: unknown) => void };
            generation: string;
            job: { requestId: number };
          }[];
        }
      ).slots[0];
      slot.worker.emit('message', {
        requestId: slot.job.requestId,
        generation: 'retired-generation',
        error: 'stale response',
      });
      slot.worker.emit('message', {
        requestId: slot.job.requestId + 1,
        generation: slot.generation,
        error: 'unrelated response',
      });
      const result = await pending;
      expect(result.key?.workerGeneration).toBe(slot.generation);
      expect(result.result.rejected).toEqual([]);
      await pool.discard(result.key);
    } finally {
      await pool.close();
      doc.destroy();
    }
  });
  it('loads once across ordinary commits and reloads after discarded/unknown outcomes or worker replacement', async () => {
    process.env.SYNC_VALIDATION_CACHE = '1';
    process.env.SYNC_RSS_SOFT_MB = '2048';
    const pool = new ValidationPool(1),
      doc = board();
    let encodes = 0;
    const state = () => {
      encodes++;
      return Y.encodeStateAsUpdateV2(doc);
    };
    const first = await pool.prepare(
      { boardId: 'board', ownerEpoch: 1, committedSequence: 1 },
      [],
      true,
      state,
    );
    try {
      await pool.commit(first.key, 2);
      const second = await pool.prepare(
        { boardId: 'board', ownerEpoch: 1, committedSequence: 2 },
        [],
        true,
        state,
      );
      expect(encodes).toBe(1);
      await pool.discard(second.key);
      const third = await pool.prepare(
        { boardId: 'board', ownerEpoch: 1, committedSequence: 2 },
        [],
        true,
        state,
      );
      expect(encodes).toBe(2);
      await pool.restart();
      await pool.commit(third.key, 3);
      const recovered = await pool.prepare(
        { boardId: 'board', ownerEpoch: 1, committedSequence: 3 },
        [],
        true,
        state,
      );
      expect(recovered.key!.workerGeneration).not.toBe(third.key!.workerGeneration);
      expect(encodes).toBe(3);
      await pool.commit(recovered.key, 4);
    } finally {
      await pool.close();
      doc.destroy();
    }
  });
  it('rejects a worker crash during prepare and can recover on a new generation', async () => {
    process.env.SYNC_VALIDATION_CACHE = '1';
    process.env.SYNC_RSS_SOFT_MB = '2048';
    const pool = new ValidationPool(1),
      doc = board();
    try {
      const request = pool.prepare(
        { boardId: 'board', ownerEpoch: 1, committedSequence: 1 },
        [{ payload: new Uint8Array([0, 0]), offline: false }],
        true,
        () => Y.encodeStateAsUpdateV2(doc),
      );
      const retired = (
        pool as unknown as {
          slots: {
            worker: { emit: (event: string, data: unknown) => void };
            generation: string;
            job: { requestId: number; command: { key: unknown } };
          }[];
        }
      ).slots[0];
      const retiredRequest = retired.job.requestId,
        retiredKey = retired.job.command.key;
      const failure = expect(request).rejects.toMatchObject({ code: 'VALIDATION_BUSY' });
      await pool.restart();
      await failure;
      retired.worker.emit('message', {
        requestId: retiredRequest,
        generation: retired.generation,
        reply: { status: 'miss', key: retiredKey },
      });
      expect(pool.stats.queuedBytes).toBe(0);
      const recovered = await pool.prepare(
        { boardId: 'board', ownerEpoch: 1, committedSequence: 1 },
        [],
        true,
        () => Y.encodeStateAsUpdateV2(doc),
      );
      expect(recovered.result.rejected).toEqual([]);
      await pool.discard(recovered.key);
    } finally {
      await pool.close();
      doc.destroy();
    }
  });
});
describe('adaptive collection deadlines', () => {
  const healthy = {
    cpuCores: 0.04,
    databaseUnitsPerSecond: 30,
    eventLoopLagMs: 20,
    oldestQueueMs: 100,
  };
  it('counts time already spent behind a commit and cannot reset an old message deadline', () => {
    const controller = new BatchController(true, 250);
    expect(controller.deadline(100, 170)).toBe(30);
    expect(controller.deadline(100, 500)).toBe(0);
    expect(new BatchController(false, 250).deadline(100, 200)).toBe(150);
  });
  it('requires sustained pressure, backs off to 250 ms, and recovers with longer hysteresis', () => {
    const controller = new BatchController(true, 250);
    const pressure = { ...healthy, cpuCores: 0.09 };
    controller.sample(pressure);
    controller.sample(pressure);
    expect(controller.windowMs).toBe(100);
    controller.sample(pressure);
    expect(controller.windowMs).toBe(125);
    for (let i = 0; i < 99; i++) controller.sample(pressure);
    expect(controller.windowMs).toBe(250);
    for (let i = 0; i < 14; i++) controller.sample(healthy);
    expect(controller.windowMs).toBe(250);
    controller.sample(healthy);
    expect(controller.windowMs).toBe(225);
    for (let i = 0; i < 200; i++) controller.sample(healthy);
    expect(controller.windowMs).toBe(100);
  });
  it('reacts to database, loop and queue pressure without changing a fixed rollback profile', () => {
    for (const sample of [
      { ...healthy, databaseUnitsPerSecond: 66 },
      { ...healthy, eventLoopLagMs: 55 },
      { ...healthy, oldestQueueMs: 600 },
    ]) {
      const controller = new BatchController(true, 250);
      for (let i = 0; i < 3; i++) controller.sample(sample);
      expect(controller.windowMs).toBe(125);
      const fixed = new BatchController(false, 250);
      for (let i = 0; i < 20; i++) fixed.sample(sample);
      expect(fixed.windowMs).toBe(250);
    }
  });
});
