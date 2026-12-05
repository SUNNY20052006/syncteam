import type { Db } from 'mongodb';
import type { Options, Store } from 'express-rate-limit';
import { hash } from '@syncteam/server';

export class MongoRateLimitStore implements Store {
  localKeys = false;
  private windowMs = 60000;
  constructor(
    private db: Db,
    private scope: string,
  ) {}
  init(options: Options) {
    this.windowMs = options.windowMs;
  }
  async increment(key: string) {
    const expired = { $lte: [{ $ifNull: ['$expiresAt', new Date(0)] }, '$$NOW'] };
    const record = await this.db
      .collection<{ _id: string; count: number; expiresAt: Date }>('rate_limits')
      .findOneAndUpdate(
        { _id: `${this.scope}:${hash(key)}` },
        [
          {
            $set: {
              count: { $cond: [expired, 1, { $add: ['$count', 1] }] },
              expiresAt: { $cond: [expired, { $add: ['$$NOW', this.windowMs] }, '$expiresAt'] },
            },
          },
        ],
        { upsert: true, returnDocument: 'after' },
      );
    return { totalHits: record!.count, resetTime: record!.expiresAt };
  }
  async decrement(key: string) {
    await this.db
      .collection('rate_limits')
      .updateOne({ _id: `${this.scope}:${hash(key)}` } as never, { $inc: { count: -1 } });
  }
  async resetKey(key: string) {
    await this.db
      .collection('rate_limits')
      .deleteOne({ _id: `${this.scope}:${hash(key)}` } as never);
  }
}
