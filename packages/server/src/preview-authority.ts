import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import type { Db, MongoClient, Collection } from 'mongodb';

const controls = new WeakMap<MongoClient, Map<string, PreviewAuthority>>();
type ServingGeneration = {
  _id: string;
  blocks: string[];
  epoch: number;
  until: Date;
  owner?: string;
  blockedAt?: Date;
  disabled?: boolean;
};
// Disposable serving authority, never a permission cache or a durable-edit lock.
// Permission writers on any process block renewal, then drain the old lease.
export class PreviewAuthority {
  private readonly leaseMs = process.env.SYNC_INK_PREVIEWS === '1' ? 6000 : 3000;
  private owner = '';
  private deadline = 0;
  generation = 0;
  private renewing = false;
  private revision = 0;
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setInterval>;
  private collection: Collection<ServingGeneration>;
  constructor(db: Db) {
    this.collection = db.collection<ServingGeneration>('preview_authority');
  }
  get active() {
    return !!this.owner && performance.now() < this.deadline;
  }
  get permissionRevision() {
    return this.revision;
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  invalidate() {
    this.revision++;
    this.deadline = 0;
    for (const fn of this.listeners) fn();
  }
  async start(owner: string) {
    if (this.owner) return false;
    this.owner = owner;
    await this.renew();
    this.timer = setInterval(
      () => void this.renew().catch(() => this.invalidate()),
      this.leaseMs / 4,
    );
    this.timer.unref();
    return true;
  }
  private async renew() {
    if (this.renewing || !this.owner) return;
    this.renewing = true;
    const started = performance.now(),
      revision = this.revision;
    try {
      const renewed =
        this.active &&
        (await this.collection.findOneAndUpdate(
          {
            _id: 'serving',
            owner: this.owner,
            epoch: this.generation,
            blocks: { $size: 0 },
            disabled: { $ne: true },
            $expr: { $gt: ['$until', '$$NOW'] },
          },
          [{ $set: { until: { $add: ['$$NOW', this.leaseMs] } } }],
          { returnDocument: 'after', writeConcern: { w: 'majority', j: true } },
        ));
      // Only bootstrap on acquisition. The normal fenced renewal already
      // proves the record exists and needs no preceding no-op upsert.
      if (!renewed)
        await this.collection.updateOne(
          { _id: 'serving' },
          { $setOnInsert: { blocks: [], epoch: 0, until: new Date(0) } },
          { upsert: true },
        );
      const claimed =
        renewed ||
        (await this.collection.findOneAndUpdate(
          {
            _id: 'serving',
            blocks: { $size: 0 },
            disabled: { $ne: true },
            $or: [{ owner: this.owner }, { $expr: { $lte: ['$until', '$$NOW'] } }],
          },
          [
            {
              $set: {
                owner: this.owner,
                epoch: { $add: ['$epoch', 1] },
                until: { $add: ['$$NOW', this.leaseMs] },
              },
            },
          ],
          { returnDocument: 'after', writeConcern: { w: 'majority', j: true } },
        ));
      if (!claimed) {
        this.invalidate();
        return;
      }
      if (revision !== this.revision) return;
      if (this.generation !== claimed.epoch) this.invalidate();
      this.generation = claimed.epoch;
      this.deadline = started + this.leaseMs - 500;
    } finally {
      this.renewing = false;
    }
  }
  async block() {
    this.invalidate();
    const token = randomUUID();
    await this.collection.updateOne(
      { _id: 'serving' },
      { $setOnInsert: { blocks: [], epoch: 0, until: new Date(0) } },
      { upsert: true },
    );
    let tracked = true;
    let state = await this.collection.findOneAndUpdate(
      { _id: 'serving', disabled: { $ne: true }, 'blocks.127': { $exists: false } },
      [{ $set: { blocks: { $concatArrays: ['$blocks', [token]] }, blockedAt: '$$NOW' } }],
      { returnDocument: 'after', writeConcern: { w: 'majority', j: true } },
    );
    if (!state) {
      tracked = false;
      state = await this.collection.findOneAndUpdate(
        { _id: 'serving' },
        [{ $set: { disabled: true, blockedAt: '$$NOW' } }],
        { returnDocument: 'after', writeConcern: { w: 'majority', j: true } },
      );
    }
    // Waiting is required even if another process is the current preview server.
    if (!state) throw new Error('Preview mutation barrier unavailable');
    await pause(
      state.owner === this.owner && this.owner
        ? 0
        : Math.max(0, state.until.getTime() - state.blockedAt!.getTime()) + 25,
    );
    let released = false;
    return async () => {
      if (released) return;
      released = true;
      if (!tracked) return;
      await this.collection.updateOne(
        { _id: 'serving' },
        { $pull: { blocks: token } },
        { writeConcern: { w: 'majority', j: true } },
      );
      if (this.owner) await this.renew();
    };
  }
  async close(owner: string) {
    if (owner !== this.owner) return;
    clearInterval(this.timer);
    this.invalidate();
    this.owner = '';
    await this.collection.updateOne({ _id: 'serving', owner }, [{ $set: { until: '$$NOW' } }], {
      writeConcern: { w: 'majority', j: true },
    });
  }
}
export function previewAuthority(db: Db) {
  let databases = controls.get(db.client);
  if (!databases) controls.set(db.client, (databases = new Map()));
  let control = databases.get(db.databaseName);
  if (!control) databases.set(db.databaseName, (control = new PreviewAuthority(db)));
  return control;
}
