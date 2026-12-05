import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const code = randomBytes(32).toString('base64url');
const mongoPassword = randomBytes(32).toString('hex');
const values = {
  JWT_SECRET: randomBytes(48).toString('base64url'),
  MONGO_ROOT_PASSWORD: randomBytes(32).toString('hex'),
  MONGO_APP_PASSWORD: mongoPassword,
  MONGODB_URI: `mongodb://syncteam:${mongoPassword}@mongo1:27017,mongo2:27017,mongo3:27017/syncteam?replicaSet=rs0&authSource=syncteam`,
  MONGO_REPLICA_KEY: randomBytes(64).toString('base64'),
  REDIS_PASSWORD: randomBytes(32).toString('hex'),
  ADMIN_SETUP_CODE: code,
  ADMIN_SETUP_HASH: createHash('sha256').update(code).digest('hex'),
  BACKUP_KEY: randomBytes(32).toString('hex'),
  GRAFANA_ADMIN_PASSWORD: randomBytes(32).toString('base64url'),
};
let content = await readFile('.env.production.example', 'utf8');
for (const [key, value] of Object.entries(values))
  content = content.replace(`${key}=GENERATE`, `${key}=${value}`);
await writeFile('.env.production', content, { flag: 'wx', mode: 0o600 });
if (process.platform === 'win32') {
  const account = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
  const restricted = spawnSync(
    'icacls',
    ['.env.production', '/inheritance:r', '/grant:r', `${account}:(F)`],
    { windowsHide: true, stdio: 'ignore' },
  );
  if (restricted.status !== 0)
    throw new Error('Restrict .env.production permissions to your Windows account before using it');
}
console.log(
  'Created .env.production with generated secrets. Set the domain, origin, and certificate contact before deploying.',
);
