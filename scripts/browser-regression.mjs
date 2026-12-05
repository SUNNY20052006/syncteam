import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const suites = [
  'p2',
  'smoke',
  'home-invites',
  'admin',
  'three-users',
  'p0',
  'p1-canvas',
  'canvas-tools',
  'canvas-fixes',
  'canvas-assets',
  'canvas-audit',
  'canvas-edge-audit',
];
const requested = process.argv.slice(2);
if (requested.some((suite) => !suites.includes(suite))) throw new Error('Unknown browser suite.');
const webPort = Number(process.env.BROWSER_TEST_PORT ?? 5183);
const origin = `http://localhost:${webPort}`;

function launch(args, env, cwd = process.cwd()) {
  const child = spawn(process.execPath, args, { env, cwd, stdio: 'inherit' });
  const exit = new Promise((done) => {
    child.once('error', (error) => {
      console.error(error);
      done(1);
    });
    child.once('exit', (code) => done(code ?? 1));
  });
  return { child, exit };
}

async function waitForServer(url) {
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {
      // The child is still starting.
    }
    await setTimeout(250);
  }
  throw new Error(`Server did not start at ${url}`);
}

async function run(suite) {
  console.log(`\nRunning browser suite ${suite}`);
  const mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1, dbName: 'syncteam-browser' },
  });
  const processes = [];
  try {
    const setupCode = randomBytes(32).toString('base64url');
    const apiPort = webPort + 100;
    const syncPort = webPort + 101;
    const env = {
      ...process.env,
      NODE_ENV: 'test',
      JWT_SECRET: randomBytes(48).toString('base64url'),
      SMTP_URL: '',
      INVITE_FROM: '',
      REDIS_URL: '',
      PORT: String(apiPort),
      SYNC_PORT: String(syncPort),
      API_PROXY_PORT: String(apiPort),
      SYNC_PROXY_PORT: String(syncPort),
      WEB_ORIGIN: origin,
      BASE_URL: origin,
      MONGODB_URI: mongo.getUri('syncteam-browser'),
      CANVAS_ASSET_DIR: await mkdtemp(resolve('.tmp/browser-regression-assets-')),
      ADMIN_SETUP_HASH: createHash('sha256').update(setupCode).digest('hex'),
      ADMIN_TEST_CODE: setupCode,
      TEST_OFFLINE_RELOAD: '1',
    };
    processes.push(
      launch(['apps/api/dist/index.js'], env),
      launch(['apps/sync/dist/index.js'], env),
      launch(
        [
          resolve('node_modules/vite/bin/vite.js'),
          'preview',
          '--port',
          String(webPort),
          '--strictPort',
        ],
        env,
        resolve('apps/web'),
      ),
    );
    await Promise.all([
      waitForServer(`${origin}/`),
      waitForServer(`http://127.0.0.1:${apiPort}/healthz`),
      waitForServer(`http://127.0.0.1:${syncPort}/healthz`),
    ]);
    const browser = launch([`scripts/browser-${suite}.mjs`], env);
    processes.push(browser);
    return (await browser.exit) === 0;
  } finally {
    for (const { child } of processes) child.kill();
    await Promise.all(processes.map(({ exit }) => exit));
    await mongo.stop();
  }
}

const failures = [];
for (const suite of requested.length ? requested : suites) {
  try {
    if (!(await run(suite))) failures.push(suite);
  } catch (error) {
    console.error(error);
    failures.push(suite);
  }
}
console.log(
  failures.length
    ? `Failed browser suites: ${failures.join(', ')}`
    : 'All requested browser suites passed.',
);
process.exitCode = failures.length ? 1 : 0;
