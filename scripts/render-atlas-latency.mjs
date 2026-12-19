import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cpus, totalmem } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { addObject, readObjects, Frame } from '@syncteam/shared';
import { loadBoardDocument } from '@syncteam/server';
import { persistUpdate } from '../apps/sync/src/persistence.ts';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';

const label = process.env.RENDER_BENCH_LABEL ?? 'pilot';
assert.match(label, /^[a-z0-9-]+$/);
const out = resolve('.cache', `render-atlas-${label}`);
assert.ok(out.startsWith(resolve('.') + sep));
await mkdir(out, { recursive: true });
const duration = Number(process.env.RENDER_BENCH_SECONDS ?? 900),
  rate = 6;
const sampleMs = Number(process.env.RENDER_BENCH_SAMPLE_MS ?? 5000);
assert.ok(Number.isInteger(sampleMs) && sampleMs >= 1000 && sampleMs <= 10000);
const planned = Math.floor(duration * rate);
const configuration = JSON.parse(process.env.RENDER_BENCH_ENV_JSON ?? '{}');
const record = {
  startedAt: new Date().toISOString(),
  label,
  durationSeconds: duration,
  editors: 3,
  objects: 200,
  rate,
  planned,
  metricsSampleIntervalMs: sampleMs,
  timeoutMs: 20000,
  timeoutPolicy:
    'Missing receiving draws retain a 20-second failed-observation penalty; drain is outside steady resource accounting.',
  metric:
    'Native pointerdown to receiving Konva scene draw at the unique expected position, including browser flow-control wait',
  scope:
    'One local compact production HTTPS host and authenticated MongoDB 7.0.24 replica set. No public deployment, Atlas, Internet delay, physical display scanout or CPU cgroup. Host CPU/RSS include all its worker threads and exclude databases, browsers, proxy and generator.',
  machine: { cpu: cpus()[0].model, memory: totalmem(), node: process.version },
  configuration,
  resources: [],
  observations: [],
  errors: [],
  offered: 0,
  passed: false,
};
let fixture,
  browser,
  sampleTimer,
  sampling = false;
let operationalTimer, operationalActive;
let inspector,
  inspectorSequence = 0;
const inspectorPending = new Map();
function inspect(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++inspectorSequence;
    inspectorPending.set(id, { resolve, reject });
    inspector.send(JSON.stringify({ id, method, params }));
  });
}
const users = [];
const scalar = (text, name) =>
  Number(
    text
      .split('\n')
      .find((line) => line.startsWith(name + ' '))
      ?.slice(name.length + 1) ?? 0,
  );
async function sample() {
  if (sampling || !fixture) return;
  sampling = true;
  try {
    const response = await fetch(`http://127.0.0.1:${fixture.port + 10}/metrics`, {
      headers: { Authorization: `Bearer ${fixture.env.HOST_METRICS_TOKEN}` },
    });
    assert.equal(response.status, 200);
    const text = await response.text();
    record.resources.push({
      at: performance.now(),
      rss: scalar(text, 'process_resident_memory_bytes'),
      cpu: scalar(text, 'process_cpu_seconds_total'),
      userCpu: scalar(text, 'process_cpu_user_seconds_total'),
      systemCpu: scalar(text, 'process_cpu_system_seconds_total'),
      operations: scalar(text, 'syncteam_database_operations_total'),
      queued: scalar(text, 'syncteam_pending_messages'),
      windowMs: scalar(text, 'syncteam_batch_window_ms'),
      diagnostics: Object.fromEntries(
        text
          .split('\n')
          .filter((line) =>
            /^syncteam_(stage_seconds_(sum|count)|validation_cache_state|batch_messages_(sum|count)|application_cpu_cores|oldest_queue_ms)/.test(
              line,
            ),
          )
          .map((line) => {
            const at = line.lastIndexOf(' ');
            return [line.slice(0, at), Number(line.slice(at + 1))];
          }),
      ),
    });
  } finally {
    sampling = false;
  }
}
async function save() {
  await writeFile(resolve(out, 'results.json'), JSON.stringify(record, null, 2));
}
function percentiles(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b),
    p = (v) => sorted[Math.ceil(v * sorted.length) - 1];
  return {
    samples: sorted.length,
    meanMs: sorted.reduce((n, v) => n + v, 0) / sorted.length,
    p50Ms: p(0.5),
    p95Ms: p(0.95),
    p99Ms: p(0.99),
    maxMs: sorted.at(-1),
  };
}
async function calibrate(page) {
  let best;
  for (let i = 0; i < 10; i++) {
    const before = performance.timeOrigin + performance.now();
    const value = await page.evaluate(() => performance.timeOrigin + performance.now());
    const after = performance.timeOrigin + performance.now();
    if (!best || after - before < best.roundTripMs)
      best = { offsetMs: (before + after) / 2 - value, roundTripMs: after - before };
  }
  return best;
}
function installProbe({ index, planned }) {
  const stage = window.Konva.stages.find((s) => s.container()?.isConnected),
    layer = stage.getLayers()[0];
  const state = (window.renderLatency = {
    started: {},
    drawn: {},
    inputCount: 0,
    trustedCount: 0,
    running: false,
  });
  const targets = new Map();
  for (let source = 0; source < 3; source++) {
    let x = 140 + source * 300,
      y = 130;
    for (let local = 0; source + 3 * local < planned; local++) {
      if (local % 21 === 20) y += 4;
      else x += Math.floor(local / 21) % 2 ? -4 : 4;
      targets.set(`${source}:${x}:${y}`, source + 3 * local);
    }
  }
  const stamp = () => performance.timeOrigin + performance.now();
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (!state.running || !event.target.closest?.('.konvajs-content')) return;
      const ordinal = index + 3 * state.inputCount++;
      if (event.isTrusted) state.trustedCount++;
      state.started[ordinal] = stamp();
    },
    true,
  );
  const groups = [0, 1, 2].map((i) => layer.findOne(`#probe-${i}`));
  layer.on('draw.renderLatency', () => {
    if (!state.running) return;
    for (let i = 0; i < 3; i++) {
      const group = groups[i];
      const ordinal = targets.get(
        `${i}:${Math.round((group.x() - group.offsetX()) * 1000) / 1000}:${Math.round((group.y() - group.offsetY()) * 1000) / 1000}`,
      );
      if (ordinal !== undefined && state.drawn[ordinal] === undefined) {
        const center = group.getAbsoluteTransform().point({ x: 40, y: 25 });
        const canvas = layer.getCanvas()._canvas;
        if (center.x >= 0 && center.y >= 0 && center.x < canvas.width && center.y < canvas.height)
          state.drawn[ordinal] = stamp();
      }
    }
  });
  const bounds = stage.container().getBoundingClientRect(),
    transform = stage.getAbsoluteTransform();
  const a = transform.point({ x: 0, y: 0 }),
    b = transform.point({ x: 1, y: 1 });
  return {
    offsetX: bounds.x + a.x,
    offsetY: bounds.y + a.y,
    scaleX: b.x - a.x,
    scaleY: b.y - a.y,
    visibility: document.visibilityState,
  };
}
try {
  const operational = process.env.RENDER_BENCH_OPERATIONAL === '1';
  const mailStub = resolve(out, 'mail-fixture.mjs');
  if (operational)
    await writeFile(
      mailStub,
      `const nativeFetch=globalThis.fetch; globalThis.fetch=async(input,options)=>{if(String(input)==='https://api.brevo.com/v3/smtp/email'){if(options?.headers?.['api-key']!=='fixture-brevo-key') throw new Error('Unexpected test email credentials');return new Response(JSON.stringify({messageId:'isolated-fixture'}),{status:201});}return nativeFetch(input,options);};`,
    );
  fixture = await productionFixture({
    port: 6243,
    replicas: 3,
    deployment: 'compact',
    hostEntry: process.env.RENDER_BENCH_HOST_ENTRY,
    environment: {
      DB_COMMAND_METRICS: '1',
      LOG_LEVEL: 'warn',
      ...configuration,
      ...(operational
        ? {
            NODE_OPTIONS: `--import=${pathToFileURL(mailStub).href}`,
            BREVO_API_KEY: 'fixture-brevo-key',
            INVITE_FROM: 'SyncTeam <fixture@example.invalid>',
          }
        : {}),
    },
  });
  record.fixture = fixture.dir;
  process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
  process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
  browser = await chromium.launch({
    headless: true,
    downloadsPath: resolve('.tmp'),
    args: [
      ...browserArgs(),
      ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []),
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  const cdp = await browser.newBrowserCDPSession();
  const system = await cdp.send('SystemInfo.getInfo');
  record.graphics = {
    renderer: system.gpu.auxAttributes.glRenderer,
    featureStatus: system.gpu.featureStatus,
  };
  if (process.platform === 'win32')
    assert.equal(record.graphics.featureStatus['2d_canvas'], 'enabled');
  await cdp.detach();
  for (let index = 0; index < 3; index++) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
    });
    await context.addInitScript(
      ({ update, offline, ack }) => {
        const NativeSocket = window.WebSocket;
        const state = (window.renderTransport = {
          inflight: new Set(),
          maximum: 0,
          sent: 0,
          acknowledged: 0,
          errors: [],
          ready: 0,
          socketSerial: 0,
          closes: [],
          renewals: 0,
        });
        const bytes = (data) =>
          data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : ArrayBuffer.isView(data)
              ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
              : null;
        window.WebSocket = class extends NativeSocket {
          constructor(...args) {
            super(...args);
            this.traceId = ++state.socketSerial;
            this.traceInflight = new Set();
            this.addEventListener('close', (event) => {
              state.closes.push({
                at: performance.now(),
                code: event.code,
                reason: event.reason,
                unacknowledged: this.traceInflight.size,
              });
              for (const id of this.traceInflight) state.inflight.delete(`${this.traceId}:${id}`);
            });
            this.addEventListener('message', (event) => {
              if (typeof event.data === 'string') {
                const m = JSON.parse(event.data);
                if (m.type === 'error') state.errors.push(m.code);
                if (m.type === 'ready') state.ready++;
                if (m.type === 'session-renewed') state.renewals++;
                return;
              }
              const data = bytes(event.data);
              if (data?.[0] === ack) {
                const id = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1);
                state.inflight.delete(`${this.traceId}:${id}`);
                if (this.traceInflight.delete(id)) state.acknowledged++;
              }
            });
          }
          send(value) {
            const data = bytes(value);
            if (data && (data[0] === update || data[0] === offline)) {
              const id = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1);
              if (id) {
                this.traceInflight.add(id);
                state.inflight.add(`${this.traceId}:${id}`);
                state.maximum = Math.max(state.maximum, this.traceInflight.size);
                state.sent++;
              }
            }
            return super.send(value);
          }
        };
      },
      { update: Frame.Update, offline: Frame.OfflineUpdate, ack: Frame.Ack },
    );
    const page = await context.newPage(),
      email = `render-${label}-${index}-${Date.now()}@example.com`;
    page.on('pageerror', (e) => record.errors.push(e.message));
    await page.goto(fixture.origin + '/signup');
    await page.getByLabel('Your name').fill(`Render editor ${index}`);
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('render architecture test password');
    await page.getByRole('button', { name: 'Create your account', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Create a new canvas', exact: true })).toBeVisible();
    users.push({ page, context, email, index, x: 140 + index * 300, y: 130 });
  }
  const login = await fixture.https('/api/v1/auth/login', {
    method: 'POST',
    body: { email: users[0].email, password: 'render architecture test password' },
  });
  assert.equal(login.status, 200);
  const token = login.json().accessToken;
  const created = await fixture.https('/api/v1/boards', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: { title: 'Render Atlas sustained native-input trial' },
  });
  assert.equal(created.status, 201);
  const boardId = created.json().board.id;
  record.boardId = boardId;
  const seed = new Y.Doc();
  for (let i = 0; i < 3; i++)
    addObject(seed, {
      id: `probe-${i}`,
      type: 'rectangle',
      x: 140 + i * 300,
      y: 130,
      w: 80,
      h: 50,
      fill: '#c3d2ee',
    });
  for (let i = 0; i < 197; i++)
    addObject(seed, {
      id: `filler-${i}`,
      type: 'rectangle',
      x: 20 + (i % 20) * 60,
      y: 600 + Math.floor(i / 20) * 26,
      w: 32,
      h: 18,
    });
  await persistUpdate(fixture.db, boardId, Y.encodeStateAsUpdateV2(seed), 'benchmark-seed');
  seed.destroy();
  for (const user of users.slice(1))
    assert.equal(
      (
        await fixture.https(`/api/v1/boards/${boardId}/members`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: { email: user.email, role: 'editor' },
        })
      ).status,
      201,
    );
  for (const user of users) {
    await user.page.goto(`${fixture.origin}/board/${boardId}`);
    await expect(user.page.locator('.sync-status')).toContainText('All changes synced');
    await expect(user.page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '200');
    user.geometry = await user.page.evaluate(installProbe, { index: user.index, planned });
    const p = user.geometry;
    await user.page.mouse.click(
      p.offsetX + (user.x + 40) * p.scaleX,
      p.offsetY + (user.y + 25) * p.scaleY,
    );
    user.clock = await calibrate(user.page);
  }
  for (const user of users)
    await expect(user.page.locator('.presence-avatars .avatar')).toHaveCount(3);
  record.clocksBefore = users.map((u) => u.clock);
  record.geometry = users.map((u) => u.geometry);
  await pause(15000); // Warm the worker and exclude startup/authentication from steady latency.
  if (process.env.PROFILE_PRODUCTION_LOAD === '1') {
    const targets = await (await fetch(`http://127.0.0.1:${fixture.port + 30}/json/list`)).json();
    inspector = new WebSocket(targets[0].webSocketDebuggerUrl);
    inspector.on('message', (raw) => {
      const message = JSON.parse(raw);
      const pending = inspectorPending.get(message.id);
      if (pending) {
        inspectorPending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      }
    });
    await new Promise((resolve, reject) => {
      inspector.once('open', resolve);
      inspector.once('error', reject);
    });
    await inspect('Profiler.enable');
    await inspect('Profiler.start');
  }
  for (const user of users)
    await user.page.evaluate(() => {
      window.renderLatency.running = true;
      window.renderTransport.maximum = 0;
      window.renderTransport.sent = 0;
      window.renderTransport.acknowledged = 0;
      window.renderTransport.ready = 0;
    });
  await sample();
  const first = record.resources.at(-1);
  sampleTimer = setInterval(
    () => void sample().catch((e) => record.errors.push(e.message)),
    sampleMs,
  );
  const started = performance.now();
  record.operational = {
    enabled: operational,
    attempted: 0,
    completed: 0,
    scope:
      'Password login and encrypted password-reset email outbox; HTTPS provider response mocked in the isolated child host. No external email is sent.',
  };
  let nextOperational = started + 10000;
  if (operational)
    operationalTimer = setInterval(() => {
      if (operationalActive || performance.now() < nextOperational) return;
      nextOperational += 75000;
      record.operational.attempted++;
      operationalActive = (async () => {
        const requestedAt = new Date();
        const login = await fixture.https('/api/v1/auth/login', {
          method: 'POST',
          body: { email: users[0].email, password: 'render architecture test password' },
        });
        assert.equal(login.status, 200);
        const request = await fixture.https('/api/v1/auth/password/forgot', {
          method: 'POST',
          body: { email: users[0].email },
        });
        assert.equal(request.status, 200);
        for (let i = 0; i < 150; i++) {
          const sent = await fixture.db.collection('account_tokens').findOne({
            email: users[0].email,
            kind: 'reset',
            createdAt: { $gte: requestedAt },
            deliveryStatus: 'sent',
          });
          if (sent) {
            record.operational.completed++;
            return;
          }
          await pause(100);
        }
        throw new Error('Operational email did not reach mocked HTTPS acceptance');
      })()
        .catch((error) => record.errors.push(error.message))
        .finally(() => {
          operationalActive = undefined;
        });
    }, 1000);
  record.steadyStartedAt = new Date().toISOString();
  record.maximumGeneratorLatenessMs = 0;
  for (let ordinal = 0; ordinal < planned; ordinal++) {
    const due = started + (ordinal * 1000) / rate;
    await pause(Math.max(0, due - performance.now()));
    record.maximumGeneratorLatenessMs = Math.max(
      record.maximumGeneratorLatenessMs,
      performance.now() - due,
    );
    const user = users[ordinal % 3],
      local = Math.floor(ordinal / 3),
      p = user.geometry;
    const nextX = user.x + (local % 21 === 20 ? 0 : Math.floor(local / 21) % 2 ? -4 : 4),
      nextY = user.y + (local % 21 === 20 ? 4 : 0);
    await user.page.mouse.move(
      p.offsetX + (user.x + 40) * p.scaleX,
      p.offsetY + (user.y + 25) * p.scaleY,
    );
    await user.page.mouse.down();
    await user.page.mouse.move(
      p.offsetX + (nextX + 40) * p.scaleX,
      p.offsetY + (nextY + 25) * p.scaleY,
    );
    await user.page.mouse.up();
    user.x = nextX;
    user.y = nextY;
    record.offered++;
    if (ordinal % 360 === 359) {
      console.log(
        `${label}: ${record.offered}/${planned} native edits; elapsed ${Math.round((performance.now() - started) / 1000)}s`,
      );
      await save();
    }
  }
  record.offeringElapsedMs = performance.now() - started;
  clearInterval(operationalTimer);
  await operationalActive;
  for (const user of users)
    await expect(user.page.locator('.sync-status')).toContainText('All changes synced', {
      timeout: 30000,
    });
  await pause(1000);
  await sample();
  clearInterval(sampleTimer);
  while (sampling) await pause(10);
  const last = record.resources.at(-1);
  // Allow the full timeout even for the last scheduled input. This drain is
  // deliberately excluded from steady CPU/database accounting above.
  await pause(20000);
  if (inspector) {
    const { profile } = await inspect('Profiler.stop');
    await writeFile(resolve(out, 'host.cpuprofile'), JSON.stringify(profile));
    inspector.close();
    inspector = undefined;
  }
  record.clocksAfter = await Promise.all(users.map((u) => calibrate(u.page)));
  const data = await Promise.all(
    users.map((u) =>
      u.page.evaluate(() => ({
        probe: window.renderLatency,
        transport: { ...window.renderTransport, inflight: window.renderTransport.inflight.size },
      })),
    ),
  );
  record.transports = data.map((d) => d.transport);
  record.inputCounts = data.map((d) => ({
    actual: d.probe.inputCount,
    trusted: d.probe.trustedCount,
  }));
  for (let ordinal = 0; ordinal < record.offered; ordinal++) {
    const source = ordinal % 3,
      rawStart = data[source].probe.started[ordinal];
    for (let receiver = 0; receiver < 3; receiver++)
      if (receiver !== source) {
        const draw = data[receiver].probe.drawn[ordinal];
        record.observations.push({
          ordinal,
          source,
          receiver,
          status:
            rawStart === undefined ? 'missing-source' : draw === undefined ? 'timeout' : 'rendered',
          inputAt: rawStart,
          drawAt: draw,
          latencyMs:
            draw === undefined || rawStart === undefined
              ? 20000
              : draw + users[receiver].clock.offsetMs - rawStart - users[source].clock.offsetMs,
        });
      }
  }
  record.latency = percentiles(record.observations.map((o) => o.latencyMs));
  record.missing = record.observations.filter((o) => o.status !== 'rendered').length;
  record.maximumClockDriftMs = Math.max(
    ...record.clocksAfter.map((c, i) => Math.abs(c.offsetMs - users[i].clock.offsetMs)),
  );
  record.clockUncertaintyMs = Math.max(
    ...record.clocksBefore.map((c) => c.roundTripMs / 2),
    ...record.clocksAfter.map((c) => c.roundTripMs / 2),
  );
  record.averageCpuCores = (last.cpu - first.cpu) / ((last.at - first.at) / 1000);
  record.databaseUnitsPerSecond =
    (last.operations - first.operations) / ((last.at - first.at) / 1000);
  record.peakApplicationRssMiB = Math.max(...record.resources.map((s) => s.rss)) / 1024 ** 2;
  record.stageTotals = Object.fromEntries(
    Object.entries(last.diagnostics)
      .filter(([k]) => /_(sum|count)/.test(k))
      .map(([k, v]) => [k, v - (first.diagnostics[k] ?? 0)]),
  );
  const saved = await loadBoardDocument(fixture.db, boardId);
  const objects = readObjects(saved);
  record.encodedDocumentBytes = Y.encodeStateAsUpdateV2(saved).byteLength;
  saved.destroy();
  assert.equal(objects.length, 200);
  for (const user of users) {
    const object = objects.find((o) => o.id === `probe-${user.index}`);
    assert.equal(object.x, user.x);
    assert.equal(object.y, user.y);
  }
  await browser.close();
  browser = undefined;
  await fixture.restartHost();
  const recoveryLogin = await fixture.https('/api/v1/auth/login', {
    method: 'POST',
    body: { email: users[0].email, password: 'render architecture test password' },
  });
  assert.equal(recoveryLogin.status, 200);
  const restored = await fixture.https(`/api/v1/boards/${boardId}/preview`, {
    headers: { Authorization: `Bearer ${recoveryLogin.json().accessToken}` },
  });
  assert.equal(restored.status, 200);
  const after = restored.json().objects;
  for (const user of users) {
    const object = after.find((o) => o.id === `probe-${user.index}`);
    assert.equal(object.x, user.x);
    assert.equal(object.y, user.y);
  }
  record.durableReplayAndRestart = true;
  assert.equal(record.offered, planned);
  assert.deepEqual(record.errors, []);
  assert.equal(record.operational.completed, record.operational.attempted);
  assert.equal(record.missing, 0, 'A scheduled input was not drawn in a receiving browser');
  for (let i = 0; i < 3; i++) {
    assert.equal(data[i].probe.inputCount, Math.ceil((planned - i) / 3));
    assert.equal(data[i].probe.trustedCount, data[i].probe.inputCount);
    assert.equal(data[i].transport.maximum, 1);
    assert.equal(data[i].transport.sent, data[i].transport.acknowledged);
    assert.deepEqual(data[i].transport.errors, []);
    assert.equal(data[i].transport.ready, 0, 'A client reconnected during the measured workload');
    if (duration >= 900)
      assert.ok(
        data[i].transport.renewals >= 1,
        'The sustained trial must exercise authenticated in-place session renewal',
      );
  }
  record.gates = {
    subsecond: record.latency.p95Ms < 1000,
    engineeringTarget: record.latency.p95Ms < 900,
    cpu: record.averageCpuCores <= 0.08,
    memory: record.peakApplicationRssMiB < 300,
    database: record.databaseUnitsPerSecond < 65,
    complete: true,
  };
  record.passed = true;
} catch (error) {
  record.errors.push(error.stack);
  record.debug = await Promise.all(
    users.map(async (user) => {
      await user.page
        .screenshot({ path: resolve(out, `failure-${user.index}.png`) })
        .catch(() => {});
      return user.page
        .evaluate(() => ({
          input: window.renderLatency,
          objects: window.Konva.stages
            .find((s) => s.container()?.isConnected)
            ?.getLayers()[0]
            .find('.canvas-object')
            .slice(0, 3)
            .map((g) => ({ id: g.id(), x: g.x(), y: g.y() })),
        }))
        .catch(() => null);
    }),
  );
  process.exitCode = 1;
} finally {
  inspector?.close();
  clearInterval(operationalTimer);
  await operationalActive;
  clearInterval(sampleTimer);
  while (sampling) await pause(10);
  await browser?.close();
  await fixture?.close();
  record.finishedAt = new Date().toISOString();
  await save();
  console.log(
    JSON.stringify(
      {
        label,
        passed: record.passed,
        offered: record.offered,
        latency: record.latency,
        cpu: record.averageCpuCores,
        rss: record.peakApplicationRssMiB,
        database: record.databaseUnitsPerSecond,
        gates: record.gates,
        errors: record.errors,
      },
      null,
      2,
    ),
  );
}
