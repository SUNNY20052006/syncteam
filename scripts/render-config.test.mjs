import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  prepareRenderEnvironment,
  checkRenderEnvironment,
  senderAddress,
  inspectBrevo,
} from './render-config.mjs';

const input = {
  mongoUri:
    'mongodb+srv://app:isolated-password@cluster.mongodb.net/syncteam?retryWrites=true&w=majority',
  brevoKey: 'isolated-brevo-test-key-only',
  sender: 'verified@example.com',
};
const valid = () => ({
  ...prepareRenderEnvironment(input).env,
  RENDER_EXTERNAL_URL: 'https://syncteam-demo.onrender.com',
});
test('Render URL supplies the same-origin website without distributed infrastructure secrets', () => {
  const result = checkRenderEnvironment(valid());
  assert.deepEqual(result.errors, []);
  assert.equal(result.origin, 'https://syncteam-demo.onrender.com');
});
test('Render Free rejects a development CPU budget and invalid resource limits', () => {
  for (const budget of ['0.25', 'NaN', '0', '-1'])
    assert.ok(checkRenderEnvironment({ ...valid(), SYNC_CPU_BUDGET: budget }).errors.length);
  assert.deepEqual(checkRenderEnvironment({ ...valid(), SYNC_CPU_BUDGET: '0.08' }).errors, []);
});
test('a configured custom HTTPS origin takes precedence over the default Render URL', () => {
  assert.equal(
    checkRenderEnvironment({ ...valid(), WEB_ORIGIN: 'https://canvas.example.org' }).origin,
    'https://canvas.example.org',
  );
});
test('missing, local, insecure, credential-bearing and path-bearing origins stop startup', () => {
  for (const origin of [
    '',
    'http://demo.onrender.com',
    'https://localhost',
    'https://user:password@demo.onrender.com',
    'https://demo.onrender.com/dashboard',
  ])
    assert.ok(
      checkRenderEnvironment({ ...valid(), RENDER_EXTERNAL_URL: origin }).errors.length,
      origin,
    );
  assert.equal(
    checkRenderEnvironment(prepareRenderEnvironment(input).env, { pendingOrigin: true }).errors
      .length,
    0,
  );
});
test('a copied local/placeholder database or weakened Atlas connection is rejected without exposing its URI', () => {
  for (const uri of [
    'mongodb://127.0.0.1/syncteam',
    input.mongoUri.replace('/syncteam?', '/admin?'),
    input.mongoUri.replace('isolated-password', '<password>'),
    input.mongoUri + '&tls=false',
    input.mongoUri + '&tlsInsecure=true',
    input.mongoUri + '&j=false',
    input.mongoUri.replace('w=majority', 'w=0'),
  ]) {
    const errors = checkRenderEnvironment({ ...valid(), MONGODB_URI: uri }).errors;
    assert.ok(errors.length);
    assert.ok(
      errors.every((error) => !error.includes(uri) && !error.includes('isolated-password')),
    );
  }
});
test('SMTP-only email, disabled verification and ephemeral image storage cannot pass the Render profile', () => {
  for (const patch of [
    { BREVO_API_KEY: '', SMTP_HOST: 'smtp.gmail.com', SMTP_PASSWORD: 'private' },
    { REQUIRE_EMAIL_VERIFICATION: '0' },
    { CANVAS_ASSET_STORE: 'filesystem' },
    { REDIS_URL: 'redis://localhost' },
    { TRUST_PROXY: '*' },
  ])
    assert.ok(checkRenderEnvironment({ ...valid(), ...patch }).errors.length);
});
test('owner credentials stay separate and every setup generates independent secrets', () => {
  const first = prepareRenderEnvironment(input),
    second = prepareRenderEnvironment(input);
  assert.equal(first.env.ADMIN_SETUP_HASH, createHash('sha256').update(first.code).digest('hex'));
  assert.ok(!Object.values(first.env).includes(first.code));
  assert.notEqual(first.code, second.code);
  assert.notEqual(first.env.JWT_SECRET, second.env.JWT_SECRET);
  assert.notEqual(first.env.HOST_METRICS_TOKEN, first.env.JWT_SECRET);
  for (const patch of [
    { JWT_SECRET: 'short' },
    { ADMIN_SETUP_HASH: '' },
    { ADMIN_SETUP_HASH: 'A'.repeat(64) },
    { ADMIN_SETUP_CODE: first.code },
    { HOST_METRICS_TOKEN: first.env.JWT_SECRET },
  ])
    assert.ok(
      checkRenderEnvironment({
        ...first.env,
        RENDER_EXTERNAL_URL: 'https://demo.onrender.com',
        ...patch,
      }).errors.length,
    );
});
test('sender accepts one mailbox and rejects header injection or multiple recipients', () => {
  assert.equal(senderAddress('SyncTeam <verified@example.com>'), 'verified@example.com');
  for (const value of [
    'a@example.com, b@example.com',
    'sender@example.com\r\nBcc: other@example.com',
    'not-an-email',
  ])
    assert.equal(senderAddress(value), undefined);
});
test('Render start rejects incomplete configuration before opening the app or a database', () => {
  const env = { ...process.env, ...valid(), BREVO_API_KEY: '' };
  const child = spawnSync(process.execPath, ['scripts/render-start.mjs'], {
    env,
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /BREVO_API_KEY/);
  assert.ok(!child.stderr.includes(input.mongoUri) && !child.stdout.includes('listening'));
});
test('the documented environment template fails closed before real credentials are supplied', () => {
  const template = readFileSync('.env.render.example', 'utf8');
  assert.ok(template.includes('REPLACE_WITH_BREVO_API_KEY'));
  assert.ok(checkRenderEnvironment({}).errors.length >= 8);
});
test('Brevo setup checks only account activation and the verified sender, with no outbound email', async () => {
  const calls = [];
  const result = await inspectBrevo(valid(), async (url, options) => {
    calls.push({ url, options });
    return Response.json(
      url.endsWith('/account')
        ? { relay: { enabled: true } }
        : { senders: [{ email: input.sender.toUpperCase(), active: true }] },
    );
  });
  assert.equal(result.emailSent, false);
  assert.equal(calls.length, 2);
  assert.ok(
    calls.every(
      ({ options }) =>
        options.method === undefined &&
        options.redirect === 'error' &&
        options.headers['api-key'] === input.brevoKey,
    ),
  );
});
test('Brevo inactive transactional accounts and unverified senders block setup', async () => {
  await assert.rejects(
    inspectBrevo(valid(), async () => Response.json({ relay: { enabled: false } })),
    /Activate transactional/,
  );
  await assert.rejects(
    inspectBrevo(valid(), async (url) =>
      Response.json(
        url.endsWith('/account')
          ? { relay: { enabled: true } }
          : { senders: [{ email: input.sender, active: false }] },
      ),
    ),
    /Verify and activate/,
  );
});
test('Brevo authorization, quota and network failures are sanitized', async () => {
  for (const status of [401, 403, 429, 500])
    await assert.rejects(
      inspectBrevo(valid(), async () => new Response(input.brevoKey, { status })),
      (error) => !error.message.includes(input.brevoKey) && /check failed/.test(error.message),
    );
  await assert.rejects(
    inspectBrevo(valid(), async () => {
      throw new Error(input.brevoKey);
    }),
    (error) => !error.message.includes(input.brevoKey),
  );
});
