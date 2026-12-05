import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db, ClientSession } from 'mongodb';
import { logger } from '@syncteam/server';
type Message = { email: string; subject: string; text: string };
export class AccountMailRelay {
  private key: Buffer;
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Promise<void>;
  private closing = false;
  constructor(
    private db: Db,
    private deliver: (email: string, subject: string, text: string) => Promise<string>,
    secret: string,
    private enabled: boolean,
  ) {
    this.key = createHash('sha256').update(secret).digest();
    if (enabled) {
      this.wake();
      db.client.once('topologyClosed', () => {
        this.closing = true;
        clearTimeout(this.timer);
      });
    }
  }
  async enqueue(proof: Record<string, unknown>, message: Message, session?: ClientSession) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.key, iv),
      data = Buffer.concat([cipher.update(JSON.stringify(message)), cipher.final()]);
    const document = {
      ...proof,
      deliveryCipher: Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url'),
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      deliveryNext: new Date(),
    };
    if (typeof proof._id === 'string')
      await this.db
        .collection<any>('account_tokens')
        .replaceOne({ _id: proof._id }, document, { upsert: true, session });
    else await this.db.collection('account_tokens').insertOne(document, { session });
    this.wake();
  }
  private wake() {
    if (!this.enabled || this.closing || this.active) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.active = this.drain()
        .catch(() => logger.warn('Account email relay is waiting for its dependencies'))
        .finally(() => {
          this.active = undefined;
          if (!this.closing) {
            this.timer = setTimeout(() => this.wake(), 2000);
            this.timer.unref();
          }
        });
    }, 50);
    this.timer.unref();
  }
  private async drain() {
    for (let i = 0; i < 5 && !this.closing; i++) {
      const lease = randomUUID();
      const job = await this.db.collection('account_tokens').findOneAndUpdate(
        {
          deliveryStatus: { $in: ['pending', 'retry', 'sending'] },
          $expr: {
            $and: [
              { $gt: ['$expiresAt', '$$NOW'] },
              { $lte: ['$deliveryNext', '$$NOW'] },
              { $lte: [{ $ifNull: ['$deliveryLeaseUntil', new Date(0)] }, '$$NOW'] },
            ],
          },
        },
        [
          {
            $set: {
              deliveryLease: lease,
              deliveryLeaseUntil: { $add: ['$$NOW', 30000] },
              deliveryStatus: 'sending',
              deliveryAttempts: { $add: [{ $ifNull: ['$deliveryAttempts', 0] }, 1] },
            },
          },
        ],
        { returnDocument: 'after' },
      );
      if (!job) return;
      const renew = setInterval(() => {
        void this.db
          .collection('account_tokens')
          .updateOne({ _id: job._id, deliveryLease: lease }, [
            { $set: { deliveryLeaseUntil: { $add: ['$$NOW', 30000] } } },
          ])
          .catch(() => logger.warn('Account email delivery lease could not be renewed'));
      }, 10000);
      renew.unref();
      let sent = false;
      try {
        const bytes = Buffer.from(job.deliveryCipher, 'base64url'),
          decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
        decipher.setAuthTag(bytes.subarray(12, 28));
        const message = JSON.parse(
          Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'),
        ) as Message;
        sent = (await this.deliver(message.email, message.subject, message.text)) === 'sent';
      } catch {
        /* Keep secrets and message content out of logs. */
      } finally {
        clearInterval(renew);
      }
      await this.db.collection('account_tokens').updateOne(
        { _id: job._id, deliveryLease: lease },
        {
          $set: {
            deliveryStatus: sent ? 'sent' : job.deliveryAttempts >= 6 ? 'failed' : 'retry',
            deliveryNext: new Date(Date.now() + Math.min(300000, 1000 * 2 ** job.deliveryAttempts)),
          },
          $unset: {
            deliveryLease: '',
            deliveryLeaseUntil: '',
            ...(sent ? { deliveryCipher: '' } : {}),
          },
        },
      );
    }
  }
  async close() {
    this.closing = true;
    clearTimeout(this.timer);
    await this.active;
  }
}
