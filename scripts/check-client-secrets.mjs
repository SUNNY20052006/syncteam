import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parse } from 'dotenv';
const root = resolve(import.meta.dirname, '..');
const values = { ...process.env };
for (const name of ['.env', '.env.production', '.data/render/render.env']) {
  const content = await readFile(resolve(root, name), 'utf8').catch(() => '');
  Object.assign(values, parse(content));
}
values.RENDER_OWNER_ENROLLMENT_CODE = (
  await readFile(resolve(root, '.data/render/admin-setup-code.txt'), 'utf8').catch(() => '')
).trim();
const secrets = Object.entries(values).filter(
  ([key, value]) =>
    /SECRET|PASSWORD|TOKEN|BACKUP_KEY|MONGO_REPLICA_KEY|AWS_ACCESS_KEY|BREVO_API_KEY|MONGODB_URI|REDIS_URL|SMTP_URL|ADMIN_SETUP|OWNER_ENROLLMENT_CODE/.test(
      key,
    ) && value?.length >= 12,
);
const dist = resolve(root, 'apps/web/dist');
const files = [
  'index.html',
  ...(await readdir(resolve(dist, 'assets')))
    .filter((name) => /\.(js|css)$/.test(name))
    .map((name) => `assets/${name}`),
];
for (const file of files) {
  const content = await readFile(resolve(dist, file), 'utf8');
  for (const [key, value] of secrets)
    if (content.includes(value)) throw new Error(`Client build contains the server secret ${key}`);
}
console.log('Client build contains none of the configured server secret values.');
