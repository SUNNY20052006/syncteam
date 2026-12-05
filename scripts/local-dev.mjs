import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { startLocalMongo } from './local-mongo.mjs';
import 'dotenv/config';
let adminSetupHash = process.env.ADMIN_SETUP_HASH;
if (!adminSetupHash) {
  try {
    const { setupCode } = JSON.parse(await readFile('.data/admin-owner-credentials.json', 'utf8'));
    adminSetupHash = createHash('sha256').update(setupCode).digest('hex');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
// MongoDB's executable, journal, and persistent data all live in this workspace.
const mongo =
  process.env.MONGODB_EXTERNAL === '1'
    ? null
    : await startLocalMongo().catch((error) => {
        console.error(`SyncTeam could not start: ${error.message}`);
        process.exitCode = 1;
      });
if (process.exitCode) process.exit(process.exitCode);
if (mongo) console.log('Local MongoDB replica set ready (127.0.0.1:27017).');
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
    env: {
      ...process.env,
      ADMIN_SETUP_HASH: adminSetupHash,
      MONGODB_URI: mongo?.getUri('syncteam') ?? process.env.MONGODB_URI,
    },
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
