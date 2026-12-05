import type { ClientSession, Db, MongoClient } from 'mongodb';

const capabilities = new WeakMap<MongoClient, Promise<boolean>>();
export function supportsTransactions(db: Db) {
  let pending = capabilities.get(db.client);
  if (!pending) {
    pending = db
      .command({ hello: 1 })
      .then((hello) => !!hello.setName || hello.msg === 'isdbgrid')
      .catch((error) => {
        capabilities.delete(db.client);
        throw error;
      });
    capabilities.set(db.client, pending);
  }
  return pending;
}

export async function transaction<T>(db: Db, work: (session?: ClientSession) => Promise<T>) {
  if (!(await supportsTransactions(db))) {
    if (process.env.NODE_ENV === 'production') throw new Error('MongoDB replica set required');
    return work();
  }
  const session = db.client.startSession();
  try {
    let result!: T;
    await session.withTransaction(
      async () => {
        result = await work(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority', j: true },
        maxCommitTimeMS: 10000,
      },
    );
    return result;
  } finally {
    await session.endSession();
  }
}

export async function snapshotRead<T>(db: Db, work: (session?: ClientSession) => Promise<T>) {
  if (!(await supportsTransactions(db))) return work();
  const session = db.client.startSession({ snapshot: true });
  try {
    return await work(session);
  } finally {
    await session.endSession();
  }
}
