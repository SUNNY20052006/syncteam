import { stat } from 'node:fs/promises';
const required = [
  'MONGODB_URI',
  'PUBLIC_DOMAIN',
  'WEB_ORIGIN',
  'ACME_EMAIL',
  'JWT_SECRET',
  'MONGO_ROOT_PASSWORD',
  'MONGO_APP_PASSWORD',
  'MONGO_REPLICA_KEY',
  'REDIS_PASSWORD',
  'ADMIN_SETUP_HASH',
  'BACKUP_KEY',
];
const failures = [];
for (const key of ['SERVICE_IMAGE', 'WEB_IMAGE'])
  if (process.env[key] && !/^[a-z0-9._/:\-]+@sha256:[a-f0-9]{64}$/.test(process.env[key]))
    failures.push(`${key} must use a registry image digest rather than a floating tag`);
for (const key of required)
  if (!process.env[key] || /GENERATE|replace-with|replace-this/.test(process.env[key]))
    failures.push(`${key} needs a deployment value`);
try {
  const origin = new URL(process.env.WEB_ORIGIN);
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== process.env.WEB_ORIGIN ||
    origin.host !== process.env.PUBLIC_DOMAIN ||
    /localhost|127\.0\.0\.1|\.example$|\.invalid$/.test(origin.hostname)
  )
    failures.push('Configure the matching public HTTPS domain and origin');
} catch {
  failures.push('WEB_ORIGIN is invalid');
}
for (const key of ['JWT_SECRET', 'MONGO_ROOT_PASSWORD', 'MONGO_APP_PASSWORD', 'REDIS_PASSWORD'])
  if ((process.env[key]?.length ?? 0) < 32)
    failures.push(`${key} must contain at least 32 random characters`);
for (const key of ['ADMIN_SETUP_HASH', 'BACKUP_KEY'])
  if (!/^[a-f0-9]{64}$/i.test(process.env[key] ?? ''))
    failures.push(`${key} must contain 64 hexadecimal characters`);
const smtpConfigured = !!(
  process.env.BREVO_API_KEY ||
  process.env.SMTP_URL ||
  (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD)
);
if (smtpConfigured !== Boolean(process.env.INVITE_FROM))
  failures.push('Configure an SMTP or HTTPS email sender and INVITE_FROM to enable mail');
if (process.env.REQUIRE_EMAIL_VERIFICATION !== '1')
  failures.push('Enable REQUIRE_EMAIL_VERIFICATION=1 for public signup');
if (!smtpConfigured || !process.env.INVITE_FROM)
  failures.push('Configure email delivery for account verification and password recovery');
for (const provider of ['GOOGLE', 'GITHUB'])
  if (
    Boolean(process.env[`${provider}_CLIENT_ID`]) !==
    Boolean(process.env[`${provider}_CLIENT_SECRET`])
  )
    failures.push(`Configure both ${provider}_CLIENT_ID and ${provider}_CLIENT_SECRET`);
if (process.env.ASSET_ENDPOINT && !process.env.ASSET_ENDPOINT.startsWith('https://'))
  failures.push('Production object storage endpoints must use HTTPS');
const file = await stat('.env.production').catch(() => null);
if (file && process.platform !== 'win32' && file.mode & 0o077)
  failures.push('Restrict .env.production permissions to its owner');
if (failures.length) {
  for (const failure of [...new Set(failures)]) console.error(failure);
  process.exitCode = 1;
} else
  console.log(
    'Production environment checks passed. Domain, DNS, certificates, email provider, storage permissions, and backup delivery still require deployment verification.',
  );
