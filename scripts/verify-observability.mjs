import { mkdir, mkdtemp, readFile, writeFile, open } from 'node:fs/promises';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';
import yaml from 'js-yaml';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import {
  addObject,
  patchObject,
  frame,
  frames,
  Frame,
  FrameAssembler,
  REMOTE_ORIGIN,
} from '@syncteam/shared';
import { ensureIndexes } from '@syncteam/server';
import { createApp } from '../apps/api/src/app.ts';
import { createSyncServer } from '../apps/sync/src/server.ts';
const out = resolve(process.env.MONITORING_TEST_ARTIFACTS ?? '.cache/observability-verification');
const execute = promisify(execFile);
await mkdir(out, { recursive: true });
const grafanaData = await mkdtemp(resolve('.tmp/grafana-monitoring-'));
const record = { checks: [], passed: false },
  children = [];
let mongo, client, sync, apiServer, hook, ws;
const doc = new Y.Doc();
const port = async (server) => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return server.address().port;
};
async function until(work, timeout = 120000) {
  const start = Date.now();
  while (true) {
    try {
      const result = await work();
      if (result) return result;
    } catch {}
    if (Date.now() - start > timeout) throw new Error('Observability fixture timed out');
    await pause(100);
  }
}
async function launch(name, executable, args, env = {}) {
  const log = await open(resolve(out, `${name}.log`), 'w');
  const child = spawn(executable, args, {
    cwd: resolve('.'),
    env: { ...process.env, ...env },
    windowsHide: true,
    stdio: ['ignore', log.fd, log.fd],
  });
  const exit = new Promise((done) => {
    child.once('exit', done);
    child.once('error', done);
  });
  children.push({ child, exit, log });
  return child;
}
function check(name) {
  record.checks.push(name);
  console.log(`PASS ${name}`);
}
try {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'monitoring-test-only-secret-over-thirty-two-characters',
    WEB_ORIGIN: 'http://localhost:5173',
    REQUIRE_EMAIL_VERIFICATION: '0',
    AUTH_RATE_LIMIT: '500',
  });
  delete process.env.REDIS_URL;
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
    replSet: { count: 1 },
  });
  client = await new MongoClient(mongo.getUri('monitoring')).connect();
  await ensureIndexes(client.db());
  apiServer = createServer(createApp(client.db()));
  const apiPort = await port(apiServer);
  sync = await createSyncServer(client.db());
  const syncPort = await port(sync.http);
  const call = async (path, body, token) => {
    const r = await fetch(`http://127.0.0.1:${apiPort}/api/v1${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    assert.ok(r.ok, `API ${path}: ${r.status}`);
    return r.json();
  };
  const registered = await call('/auth/register', {
      email: 'monitoring@example.com',
      password: 'isolated monitoring fixture password',
      displayName: 'Monitor',
    }),
    token = registered.accessToken;
  const board = (await call('/boards', { title: 'Monitoring verification' }, token)).board.id,
    ticket = (await call(`/boards/${board}/ticket`, {}, token)).ticket;
  ws = new WebSocket(`ws://127.0.0.1:${syncPort}/ws?boardId=${board}&ticket=${ticket}`, {
    origin: process.env.WEB_ORIGIN,
  });
  const assembler = new FrameAssembler(),
    acks = new Set();
  let serial = 1;
  const send = (bytes) => {
    const id = serial++;
    for (const part of frames(Frame.Update, bytes, id)) ws.send(part);
    return id;
  };
  ws.on('open', () => ws.send(frame(Frame.Vector, Y.encodeStateVector(doc))));
  ws.on('message', (raw, binary) => {
    if (!binary) return;
    const m = assembler.accept(new Uint8Array(raw));
    if (!m) return;
    if (m.kind === Frame.Vector) send(Y.encodeStateAsUpdateV2(doc, m.payload));
    if (m.kind === Frame.Update) Y.applyUpdateV2(doc, m.payload, REMOTE_ORIGIN);
    if (m.kind === Frame.Ack) acks.add(m.id);
  });
  await until(() => acks.size);
  let update;
  const capture = (u) => {
    update = u;
  };
  doc.on('updateV2', capture);
  addObject(doc, { id: 'monitored', type: 'rectangle', x: 1, y: 2 });
  doc.off('updateV2', capture);
  const id = send(update);
  await until(() => acks.has(id));
  const received = [];
  hook = createServer(async (req, res) => {
    let body = '';
    for await (const data of req) body += data;
    received.push(JSON.parse(body));
    res.writeHead(200).end('ok');
  });
  const hookPort = await port(hook);
  const amPort = 39093,
    promPort = 39090,
    grafanaPort = 39001;
  const amConfig = {
    global: { resolve_timeout: '1m' },
    route: {
      receiver: 'loopback-fixture',
      group_wait: '1s',
      group_interval: '1s',
      repeat_interval: '1m',
    },
    receivers: [
      {
        name: 'loopback-fixture',
        webhook_configs: [{ url: `http://127.0.0.1:${hookPort}/alerts`, send_resolved: true }],
      },
    ],
  };
  await writeFile(resolve(out, 'alertmanager.yml'), JSON.stringify(amConfig));
  const prom = yaml.load(await readFile('infra/prometheus.yml', 'utf8'));
  prom.global.scrape_interval = '1s';
  prom.global.evaluation_interval = '1s';
  await writeFile(
    resolve(out, 'fixture-rule.yml'),
    JSON.stringify({
      groups: [
        {
          name: 'isolated-delivery-test',
          rules: [
            {
              alert: 'SyncTeamFixturePipeline',
              expr: 'vector(1)',
              labels: { severity: 'info' },
              annotations: { summary: 'Isolated end-to-end alert pipeline test' },
            },
          ],
        },
      ],
    }),
  );
  prom.rule_files = [
    resolve('infra/alerts.yml').replaceAll('\\', '/'),
    resolve(out, 'fixture-rule.yml').replaceAll('\\', '/'),
  ];
  prom.scrape_configs = [
    { job_name: 'syncteam-sync', static_configs: [{ targets: [`127.0.0.1:${syncPort}`] }] },
  ];
  prom.alerting = { alertmanagers: [{ static_configs: [{ targets: [`127.0.0.1:${amPort}`] }] }] };
  await writeFile(resolve(out, 'prometheus.yml'), JSON.stringify(prom));
  await execute(
    resolve('.tools/observability/prometheus/promtool.exe'),
    ['check', 'config', resolve(out, 'prometheus.yml')],
    { cwd: resolve('.'), windowsHide: true, stdio: 'pipe' },
  );
  await execute(
    resolve('.tools/observability/alertmanager/amtool.exe'),
    ['check-config', resolve(out, 'alertmanager.yml')],
    { cwd: resolve('.'), windowsHide: true, env: { ...process.env, APPDATA: out }, stdio: 'pipe' },
  );
  check('Prometheus rules and Alertmanager configuration pass their native validators');
  await launch(
    'alertmanager',
    resolve('.tools/observability/alertmanager/alertmanager.exe'),
    [
      `--config.file=${resolve(out, 'alertmanager.yml')}`,
      `--storage.path=${resolve(out, 'alert-data')}`,
      `--web.listen-address=127.0.0.1:${amPort}`,
      '--cluster.listen-address=',
    ],
    { APPDATA: out },
  );
  await launch(
    'prometheus',
    resolve('.tools/observability/prometheus/prometheus.exe'),
    [
      `--config.file=${resolve(out, 'prometheus.yml')}`,
      `--storage.tsdb.path=${resolve(out, 'prom-data')}`,
      `--web.listen-address=127.0.0.1:${promPort}`,
    ],
    { APPDATA: out },
  );
  await until(async () => (await fetch(`http://127.0.0.1:${promPort}/-/ready`)).ok);
  const query = async (expr) =>
    await (
      await fetch(`http://127.0.0.1:${promPort}/api/v1/query?query=${encodeURIComponent(expr)}`)
    ).json();
  await until(
    async () => Number((await query('sum(syncteam_updates_total)')).data?.result[0]?.value[1]) >= 2,
  );
  check('Prometheus scrapes real durable-edit metrics from the SyncTeam coordinator');
  const folders = [
    'provisioning/datasources',
    'provisioning/dashboards',
    'dashboards',
    'grafana-data',
    'grafana-logs',
    'grafana-plugins',
  ];
  for (const folder of folders) await mkdir(resolve(out, folder), { recursive: true });
  const source = yaml.load(
    await readFile('infra/grafana/provisioning/datasources/prometheus.yml', 'utf8'),
  );
  source.datasources[0].url = `http://127.0.0.1:${promPort}`;
  await writeFile(resolve(out, 'provisioning/datasources/prometheus.yml'), JSON.stringify(source));
  const providers = yaml.load(
    await readFile('infra/grafana/provisioning/dashboards/syncteam.yml', 'utf8'),
  );
  providers.providers[0].options.path = resolve(out, 'dashboards').replaceAll('\\', '/');
  await writeFile(resolve(out, 'provisioning/dashboards/syncteam.yml'), JSON.stringify(providers));
  const dashboard = JSON.parse(await readFile('infra/grafana/dashboards/syncteam.json', 'utf8'));
  await writeFile(resolve(out, 'dashboards/syncteam.json'), JSON.stringify(dashboard));
  const password = randomBytes(32).toString('base64url');
  await launch(
    'grafana',
    resolve('.tools/observability/grafana/bin/grafana.exe'),
    ['server', '--homepath', resolve('.tools/observability/grafana')],
    {
      APPDATA: out,
      GF_PATHS_DATA: grafanaData,
      GF_PATHS_LOGS: resolve(out, 'grafana-logs'),
      GF_PATHS_PLUGINS: resolve(out, 'grafana-plugins'),
      GF_PATHS_PROVISIONING: resolve(out, 'provisioning'),
      GF_SERVER_HTTP_ADDR: '127.0.0.1',
      GF_SERVER_HTTP_PORT: String(grafanaPort),
      GF_SECURITY_ADMIN_USER: 'owner',
      GF_SECURITY_ADMIN_PASSWORD: password,
      GF_USERS_ALLOW_SIGN_UP: 'false',
      GF_AUTH_ANONYMOUS_ENABLED: 'false',
      GF_ANALYTICS_REPORTING_ENABLED: 'false',
      GF_ANALYTICS_CHECK_FOR_UPDATES: 'false',
      GF_PLUGINS_PREINSTALL_DISABLED: 'true',
      GF_UNIFIED_ALERTING_ENABLED: 'false',
    },
  );
  const headers = { Authorization: `Basic ${Buffer.from(`owner:${password}`).toString('base64')}` };
  await until(async () => (await fetch(`http://127.0.0.1:${grafanaPort}/api/health`)).ok);
  const loaded = await until(async () => {
    const r = await fetch(`http://127.0.0.1:${grafanaPort}/api/dashboards/uid/syncteam-overview`, {
      headers,
    });
    return r.ok ? await r.json() : false;
  });
  assert.equal(loaded.dashboard.panels.length, 12);
  const anonymous = await fetch(
    `http://127.0.0.1:${grafanaPort}/api/dashboards/uid/syncteam-overview`,
  );
  assert.equal(anonymous.status, 401);
  check('Grafana provisions the 12-panel dashboard and rejects unauthenticated dashboard access');
  const health = await (
    await fetch(`http://127.0.0.1:${grafanaPort}/api/datasources/uid/syncteam-prometheus/health`, {
      headers,
    })
  ).json();
  assert.equal(health.status, 'OK');
  for (const panel of dashboard.panels) {
    const data = await query(panel.targets[0].expr);
    assert.equal(data.status, 'success', panel.title);
  }
  check('The provisioned data source connects and every dashboard query executes');
  const response = await fetch(`http://127.0.0.1:${amPort}/api/v2/alerts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([
      {
        labels: { alertname: 'SyncTeamFixtureTest', severity: 'info' },
        annotations: { summary: 'Local monitoring delivery test' },
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 60000).toISOString(),
      },
    ]),
  });
  assert.ok(response.ok);
  await until(
    () =>
      received.some((body) =>
        body.alerts?.some((a) => a.labels.alertname === 'SyncTeamFixtureTest'),
      ),
    30000,
  );
  check('Alertmanager delivers a real notification to the loopback test receiver');
  await until(
    () =>
      received.some((body) =>
        body.alerts?.some((a) => a.labels.alertname === 'SyncTeamFixturePipeline'),
      ),
    60000,
  );
  check('A firing Prometheus rule reaches Alertmanager and the loopback webhook');
  record.passed = true;
  record.panelCount = 12;
  record.alertReceiver = 'loopback fixture; no external message sent';
} catch (error) {
  record.failure = error.message;
  process.exitCode = 1;
  console.error(error.message);
} finally {
  for (const service of children) {
    service.child.kill();
    await service.exit;
    await service.log.close();
  }
  ws?.terminate();
  await sync?.close();
  if (apiServer) await new Promise((done) => apiServer.close(done));
  if (hook) await new Promise((done) => hook.close(done));
  await client?.close();
  await mongo?.stop();
  doc.destroy();
  await writeFile(resolve(out, 'results.json'), JSON.stringify(record, null, 2));
}
