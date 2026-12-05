import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { startLocalMongo, waitForLocalReplica } from './local-mongo.mjs';

const name = 'syncteam-local';
const config = { _id: name, members: [{ _id: 0, host: '127.0.0.1:27017' }] };
const mongoError = (code) =>
  Object.assign(new Error('Simulated MongoDB startup response'), { code });
async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const port = server.address().port;
  await new Promise((done) => server.close(done));
  return port;
}

test('persistent local startup supports transactions and restarts without reconfiguring or losing records', async () => {
  const dbPath = await mkdtemp(resolve('.tmp/local-startup-'));
  const port = await freePort();
  let mongo, client;
  try {
    mongo = await startLocalMongo({ dbPath, port });
    client = await MongoClient.connect(mongo.getUri());
    const before = await client.db('admin').command({ replSetGetConfig: 1 });
    const session = client.startSession();
    try {
      await session.withTransaction(
        async () => {
          await client
            .db()
            .collection('startup_probe')
            .insertOne({ _id: 'durable', value: 42 }, { session });
        },
        { writeConcern: { w: 'majority', j: true } },
      );
    } finally {
      await session.endSession();
    }
    await client.close();
    await mongo.stop();
    mongo = await startLocalMongo({ dbPath, port });
    client = await MongoClient.connect(mongo.getUri());
    assert.equal(
      (await client.db().collection('startup_probe').findOne({ _id: 'durable' })).value,
      42,
    );
    const after = await client.db('admin').command({ replSetGetConfig: 1 });
    assert.equal(after.config.version, before.config.version);
    assert.equal((await client.db('admin').command({ hello: 1 })).isWritablePrimary, true);
  } finally {
    await client?.close();
    await mongo?.stop();
  }
});

test('an occupied standalone port is rejected without adopting or stopping that server', async () => {
  const existing = await MongoMemoryServer.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
  });
  const client = await MongoClient.connect(existing.getUri());
  try {
    await client.db().collection('sentinel').insertOne({ _id: 'leave-alone' });
    const dbPath = await mkdtemp(resolve('.tmp/local-collision-'));
    await assert.rejects(
      startLocalMongo({ dbPath, port: existing.instanceInfo.port }),
      /already occupied/,
    );
    assert.equal(await client.db().collection('sentinel').countDocuments(), 1);
    assert.equal((await client.db('admin').command({ hello: 1 })).setName, undefined);
  } finally {
    await client.close();
    await existing.stop();
  }
});

test('transient NoReplicationEnabled during replica initialization is retried before accepting a primary', async () => {
  let checks = 0,
    initiations = 0;
  await waitForLocalReplica(
    {
      command: async (command) => {
        if (command.replSetGetConfig) {
          checks++;
          if (checks === 1) throw mongoError(76);
          if (checks <= 3) throw mongoError(94);
          return { config };
        }
        if (command.replSetInitiate) {
          initiations++;
          if (initiations === 1) throw mongoError(76);
          return { ok: 1 };
        }
        return { setName: name, isWritablePrimary: true };
      },
    },
    { name, port: 27017 },
  );
  assert.equal(checks, 4);
  assert.equal(initiations, 2);
});

test('saved replica configuration mismatches fail without forced reconfiguration', async () => {
  const commands = [];
  await assert.rejects(
    waitForLocalReplica(
      {
        command: async (command) => {
          commands.push(command);
          return { config: { ...config, members: [{ _id: 0, host: '127.0.0.1:12345' }] } };
        },
      },
      { name, port: 27017 },
    ),
    /Data was retained/,
  );
  assert.deepEqual(commands, [{ replSetGetConfig: 1 }]);
});

test('a server that never enables replication fails within a bounded startup deadline', async () => {
  const start = Date.now();
  await assert.rejects(
    waitForLocalReplica(
      {
        command: async () => {
          throw mongoError(76);
        },
      },
      { name, port: 27017, timeoutMs: 50 },
    ),
    /startup deadline/,
  );
  assert.ok(Date.now() - start < 1000);
});
