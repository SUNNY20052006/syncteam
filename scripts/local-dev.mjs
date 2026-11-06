import { MongoMemoryServer } from 'mongodb-memory-server';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import 'dotenv/config';
// MongoDB's executable, journal, and persistent data all live in this workspace.
const mongo =
  process.env.MONGODB_EXTERNAL === '1'
    ? null
    : await MongoMemoryServer.create({
        instance: {
          dbPath: resolve('.data/mongo'),
          port: 27017,
          dbName: 'syncteam',
          storageEngine: 'wiredTiger',
          ip: '127.0.0.1',
        },
        binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
      });
const child = spawn(
  process.execPath,
  [
    'node_modules/concurrently/dist/bin/concurrently.js',
    '-k',
    '-n',
    'api,sync,web',
    '-c',
    'blue,magenta,green',
    process.env.PREVIEW === '1'
      ? 'node --env-file=.env apps/api/dist/index.js'
      : 'npm run dev -w @syncteam/api',
    process.env.PREVIEW === '1'
      ? 'node --env-file=.env apps/sync/dist/index.js'
      : 'npm run dev -w @syncteam/sync',
    process.env.PREVIEW === '1'
      ? 'npm run preview -w @syncteam/web -- --port 5173'
      : 'npm run dev -w @syncteam/web',
  ],
  {
    stdio: 'inherit',
    env: { ...process.env, MONGODB_URI: mongo?.getUri('syncteam') ?? process.env.MONGODB_URI },
  },
);
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  child.kill('SIGTERM');
  await mongo?.stop({ doCleanup: false });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
child.on('exit', async (code) => {
  await shutdown();
  process.exitCode = code ?? 0;
});
