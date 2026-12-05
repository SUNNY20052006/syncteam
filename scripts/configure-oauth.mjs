import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { resolve, sep, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';

const root = resolve(import.meta.dirname, '..');
if (resolve('.') !== root) throw new Error('Run OAuth setup inside D:\\SyncTeam.');
const fileFlag = process.argv.indexOf('--file');
const file = resolve(root, fileFlag < 0 ? '.env' : (process.argv[fileFlag + 1] ?? ''));
if (!file.startsWith(root + sep) || !basename(file).startsWith('.env'))
  throw new Error('Choose an environment file inside the SyncTeam project.');
const original = await readFile(file, 'utf8');
const env = dotenv.parse(original);
const origin = new URL(env.WEB_ORIGIN ?? 'http://localhost:5173');
if (
  origin.origin !== (env.WEB_ORIGIN ?? origin.origin) ||
  (origin.protocol !== 'https:' &&
    !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))
)
  throw new Error(
    'WEB_ORIGIN must be an HTTPS origin, or an HTTP loopback origin for development.',
  );
if (process.argv.includes('--status')) {
  for (const provider of ['google', 'github']) {
    const prefix = provider.toUpperCase();
    console.log(
      `${prefix}: ${env[prefix + '_CLIENT_ID'] && env[prefix + '_CLIENT_SECRET'] ? 'configured' : 'not configured'}`,
    );
    console.log(`Callback: ${origin.origin}/api/v1/auth/oauth/${provider}/callback`);
  }
  console.log('Configured means keys are present; a real provider login must still be tested.');
} else {
  let input = '';
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 8192) throw new Error('OAuth setup input is too large.');
  }
  let parsed;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error('Invalid OAuth setup input. Use the hidden local prompt.');
  }
  const { provider, clientId, clientSecret } = parsed;
  if (
    !['google', 'github'].includes(provider) ||
    ![clientId, clientSecret].every(
      (v) => typeof v === 'string' && /^[A-Za-z0-9._-]{8,1024}$/.test(v),
    )
  )
    throw new Error('Enter a Google or GitHub client ID and secret from the registered app.');
  let content = original;
  for (const [suffix, value] of [
    ['CLIENT_ID', clientId],
    ['CLIENT_SECRET', clientSecret],
  ]) {
    const key = `${provider.toUpperCase()}_${suffix}`;
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    content = pattern.test(content)
      ? content.replace(pattern, () => `${key}=${value}`)
      : `${content.trimEnd()}\n${key}=${value}\n`;
  }
  const temporary = resolve(root, `.env.oauth-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, '', { flag: 'wx', mode: 0o600, flush: true });
    if (
      process.platform === 'win32' &&
      spawnSync(
        'icacls',
        [
          temporary,
          '/inheritance:r',
          '/grant:r',
          `${process.env.USERDOMAIN}\\${process.env.USERNAME}:(F)`,
        ],
        { windowsHide: true, stdio: 'ignore' },
      ).status !== 0
    )
      throw new Error('Unable to restrict the credentials file to your Windows account.');
    await writeFile(temporary, content, { flush: true });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => {});
  }
  console.log(
    `${provider} credentials saved privately in .env. Restart SyncTeam, then test sign-in.`,
  );
}
