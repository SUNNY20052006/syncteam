import { randomBytes, createHash } from 'node:crypto';

const placeholder = /replace[-_ ]|<[^>]+>|GENERATE|your[-_]api[-_]key/i;
const secret = (value, minimum = 32) =>
  typeof value === 'string' &&
  value.length >= minimum &&
  !/\s/.test(value) &&
  !placeholder.test(value);

export function senderAddress(value = '') {
  if (/[\r\n]/.test(value)) return undefined;
  const named = /^\s*([^<>]+)\s*<([^<>]+)>\s*$/.exec(value);
  const email = (named?.[2] ?? value).trim();
  return /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(email) && !placeholder.test(email)
    ? email
    : undefined;
}

export function checkRenderEnvironment(env, { pendingOrigin = false } = {}) {
  const errors = [];
  const origin = env.WEB_ORIGIN || env.RENDER_EXTERNAL_URL;
  if (!origin && !pendingOrigin)
    errors.push('Set WEB_ORIGIN or use the Render-provided RENDER_EXTERNAL_URL.');
  if (origin) {
    try {
      const url = new URL(origin);
      if (
        url.protocol !== 'https:' ||
        url.origin !== origin ||
        url.username ||
        url.password ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        /\.(example|invalid|test)$/.test(url.hostname) ||
        placeholder.test(origin)
      )
        throw new Error();
    } catch {
      errors.push('The public origin must be a real HTTPS origin without a path or credentials.');
    }
  }
  if (env.NODE_ENV !== 'production') errors.push('Set NODE_ENV=production.');
  if (env.HOST !== '0.0.0.0') errors.push('Set HOST=0.0.0.0 for Render port binding.');
  if (env.TRUST_PROXY !== 'loopback, uniquelocal')
    errors.push('Use the Render proxy setting: TRUST_PROXY=loopback, uniquelocal.');
  if (!secret(env.JWT_SECRET))
    errors.push('JWT_SECRET must be a generated server secret of at least 32 characters.');
  if (!secret(env.HOST_METRICS_TOKEN) || env.HOST_METRICS_TOKEN === env.JWT_SECRET)
    errors.push(
      'HOST_METRICS_TOKEN must be a separate generated secret of at least 32 characters.',
    );
  if (!/^[a-f\d]{64}$/.test(env.ADMIN_SETUP_HASH ?? ''))
    errors.push('Set ADMIN_SETUP_HASH to the SHA-256 hash of the private owner enrollment code.');
  if (env.ADMIN_SETUP_CODE)
    errors.push('Keep ADMIN_SETUP_CODE in its private local file; upload only its hash to Render.');
  try {
    const uri = new URL(env.MONGODB_URI);
    if (
      uri.protocol !== 'mongodb+srv:' ||
      !uri.hostname.endsWith('.mongodb.net') ||
      !uri.username ||
      !uri.password ||
      placeholder.test(decodeURIComponent(uri.username)) ||
      placeholder.test(decodeURIComponent(uri.password)) ||
      !/^\/[A-Za-z\d_-]{1,38}$/.test(uri.pathname) ||
      /^\/(admin|local|config|test)$/i.test(uri.pathname)
    )
      throw new Error();
    for (const [key, value] of uri.searchParams) {
      if (
        (/^(tls|ssl|journal|j)$/i.test(key) && value === 'false') ||
        (/^(tlsAllowInvalidCertificates|tlsAllowInvalidHostnames|tlsInsecure)$/i.test(key) &&
          value !== 'false') ||
        (key === 'w' && value !== 'majority')
      )
        throw new Error();
    }
  } catch {
    errors.push(
      'MONGODB_URI must be an authenticated Atlas SRV URI with a named application database and TLS/durable writes enabled.',
    );
  }
  if (!secret(env.BREVO_API_KEY, 20))
    errors.push('Set a Brevo API key, rather than an SMTP password, in BREVO_API_KEY.');
  if (!senderAddress(env.INVITE_FROM))
    errors.push(
      'Set INVITE_FROM to the sender approved in Brevo, e.g. SyncTeam <sender@your-domain.com>.',
    );
  if (env.REQUIRE_EMAIL_VERIFICATION !== '1')
    errors.push('Keep REQUIRE_EMAIL_VERIFICATION=1 for public signup.');
  if (['SMTP_URL', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'].some((key) => env[key]))
    errors.push('Remove SMTP settings from the Render environment; use the Brevo HTTPS API.');
  if (env.CANVAS_ASSET_STORE !== 'mongodb' || env.ASSET_BUCKET)
    errors.push('Use CANVAS_ASSET_STORE=mongodb with no ASSET_BUCKET on this free deployment.');
  if (env.REDIS_URL) errors.push('Leave REDIS_URL empty for the single Render host.');
  const cpuBudget = Number(env.SYNC_CPU_BUDGET ?? 0.08);
  if (!Number.isFinite(cpuBudget) || cpuBudget <= 0 || cpuBudget > 0.08)
    errors.push('Keep SYNC_CPU_BUDGET at or below 0.08 cores for Render Free.');
  for (const provider of ['GOOGLE', 'GITHUB'])
    if (Boolean(env[`${provider}_CLIENT_ID`]) !== Boolean(env[`${provider}_CLIENT_SECRET`]))
      errors.push(`Configure both ${provider} client values, or leave both empty.`);
  return { errors, origin };
}

export function prepareRenderEnvironment({ mongoUri, brevoKey, sender }) {
  const code = randomBytes(32).toString('base64url');
  const env = {
    NODE_ENV: 'production',
    HOST: '0.0.0.0',
    TRUST_PROXY: 'loopback, uniquelocal',
    JWT_SECRET: randomBytes(48).toString('base64url'),
    HOST_METRICS_TOKEN: randomBytes(32).toString('base64url'),
    ADMIN_SETUP_HASH: createHash('sha256').update(code).digest('hex'),
    MONGODB_URI: String(mongoUri ?? '').trim(),
    BREVO_API_KEY: String(brevoKey ?? '').trim(),
    INVITE_FROM: `SyncTeam <${String(sender ?? '').trim()}>`,
    REQUIRE_EMAIL_VERIFICATION: '1',
    CANVAS_ASSET_STORE: 'mongodb',
    CANVAS_ASSET_GC_ENABLED: '1',
    REDIS_URL: '',
    SMTP_URL: '',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASSWORD: '',
  };
  const { errors } = checkRenderEnvironment(env, { pendingOrigin: true });
  if (errors.length) throw new Error(errors.join('\n'));
  return { env, code };
}

export async function inspectBrevo(env, fetcher = fetch) {
  const email = senderAddress(env.INVITE_FROM);
  if (!email || !secret(env.BREVO_API_KEY, 20))
    throw new Error('Configure the Brevo API key and sender first.');
  async function get(path) {
    try {
      const result = await fetcher(`https://api.brevo.com/v3/${path}`, {
        headers: { 'api-key': env.BREVO_API_KEY, Accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      });
      if (!result.ok) {
        await result.body?.cancel();
        throw new Error();
      }
      return await result.json();
    } catch {
      throw new Error(
        `Brevo ${path} check failed. Check API authorization, account activation and connectivity.`,
      );
    }
  }
  const account = await get('account');
  if ((account.relay ?? account.smtpRelay)?.enabled !== true)
    throw new Error('Activate transactional email in Brevo before deploying signup.');
  const senders = await get('senders');
  if (
    !senders.senders?.some(
      (sender) => sender.email?.toLowerCase() === email.toLowerCase() && sender.active === true,
    )
  )
    throw new Error('Verify and activate the configured sender in Brevo first.');
  return {
    apiAuthorized: true,
    transactionalEmailEnabled: true,
    senderActive: true,
    emailSent: false,
  };
}
