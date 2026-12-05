import { mkdir, writeFile, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve, sep } from 'node:path';
const root = resolve('.'),
  folder = resolve(process.env.OBSERVABILITY_CONFIG_DIR ?? '.data/observability');
if (!folder.startsWith(root + sep))
  throw new Error('Observability files must stay inside the workspace');
await mkdir(folder, { recursive: true, mode: 0o700 });
if ((process.env.GRAFANA_ADMIN_PASSWORD?.length ?? 0) < 20)
  throw new Error('Set GRAFANA_ADMIN_PASSWORD to at least 20 random characters');
async function privateFile(name, content) {
  const temp = resolve(folder, `.${name}-${randomUUID()}.tmp`);
  await writeFile(temp, content, { mode: 0o600, flag: 'wx' });
  await rename(temp, resolve(folder, name));
}
const receiver = { name: 'operator' };
if (process.env.ALERT_WEBHOOK_URL) {
  const url = new URL(process.env.ALERT_WEBHOOK_URL);
  if (url.protocol !== 'https:') throw new Error('External alert webhooks must use HTTPS');
  receiver.webhook_configs = [
    { url: url.href, send_resolved: true, http_config: { tls_config: { min_version: 'TLS12' } } },
  ];
}
const global = { resolve_timeout: '5m' };
if (process.env.ALERT_SMTP_URL) {
  const smtp = new URL(process.env.ALERT_SMTP_URL);
  if (
    !['smtp:', 'smtps:'].includes(smtp.protocol) ||
    !process.env.ALERT_TO ||
    !process.env.ALERT_FROM
  )
    throw new Error('Configure ALERT_SMTP_URL, ALERT_FROM and ALERT_TO together');
  Object.assign(global, {
    smtp_smarthost: `${smtp.hostname}:${smtp.port || (smtp.protocol === 'smtps:' ? '465' : '587')}`,
    smtp_auth_username: decodeURIComponent(smtp.username),
    smtp_auth_password: decodeURIComponent(smtp.password),
    smtp_from: process.env.ALERT_FROM,
    smtp_require_tls: true,
    smtp_force_implicit_tls: smtp.protocol === 'smtps:',
    smtp_tls_config: { min_version: 'TLS12' },
  });
  receiver.email_configs = [{ to: process.env.ALERT_TO, send_resolved: true }];
}
const config = {
  global,
  route: {
    receiver: receiver.name,
    group_by: ['alertname', 'job'],
    group_wait: '30s',
    group_interval: '5m',
    repeat_interval: '4h',
  },
  receivers: [receiver],
};
await privateFile('alertmanager.yml', JSON.stringify(config, null, 2));
await privateFile('grafana-password', process.env.GRAFANA_ADMIN_PASSWORD);
console.log(
  `Wrote private Alertmanager configuration; external delivery ${receiver.webhook_configs || receiver.email_configs ? 'configured' : 'not configured'}.`,
);
