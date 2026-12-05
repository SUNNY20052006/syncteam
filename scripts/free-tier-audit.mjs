import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { cpus, totalmem } from 'node:os';
import { spawn } from 'node:child_process';
import { randomUUID, randomFillSync } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { Binary } from 'mongodb';
import { PNG } from 'pngjs';
import {
  addObject,
  patchObject,
  readObjects,
  frames,
  frame,
  Frame,
  FrameAssembler,
  REMOTE_ORIGIN,
} from '@syncteam/shared';
import { loadBoardDocument } from '@syncteam/server';
import { productionFixture } from './production-fixture.mjs';

const mode = process.env.FREE_TEST_MODE ?? 'baseline';
assert.match(mode, /^[a-z0-9-]+$/, 'Use a simple workspace-local test label');
const out = resolve(`.cache/free-tier-${mode}`);
await mkdir(out, { recursive: true });
const result = {
  date: new Date().toISOString(),
  mode,
  machine: { cpu: cpus()[0].model, memory: totalmem(), node: process.version },
  limits:
    'Local HTTPS on Windows; sampled process RSS, not a Linux container memory/CPU limit or hosted Atlas test. Database, browser, TLS proxy and generator resources are excluded from application RSS. ACK timings exclude remote browser drawing.',
  checks: [],
  samples: [],
  phases: [],
  errors: [],
};
let fixture,
  timer,
  sampling = false;
let resourcePhase = 'setup';
const peers = [];
const metric = (text, name) =>
  Number(
    text
      .split('\n')
      .find((l) => l.startsWith(name + ' '))
      ?.slice(name.length + 1) ?? 0,
  );
async function until(test, timeout = 30000) {
  const start = performance.now();
  while (!(await test())) {
    if (performance.now() - start > timeout) throw new Error('Free-tier audit timed out');
    await pause(20);
  }
}
async function sample() {
  if (sampling) return;
  sampling = true;
  try {
    const offsets = mode === 'baseline' ? [10, 11, 20, 21] : [10];
    const services = await Promise.all(
      offsets.map(async (offset) => {
        const response = await fetch(`http://127.0.0.1:${fixture.port + offset}/metrics`, {
          headers: { Authorization: `Bearer ${fixture.env.HOST_METRICS_TOKEN ?? ''}` },
        });
        assert.equal(response.status, 200);
        const text = await response.text();
        return {
          offset,
          rss: metric(text, 'process_resident_memory_bytes'),
          cpu: metric(text, 'process_cpu_seconds_total'),
          operations: metric(text, 'syncteam_database_operations_total'),
          diagnostics: Object.fromEntries(
            text
              .split('\n')
              .filter((line) =>
                /^syncteam_(stage_seconds_(sum|count)|batch_messages_(sum|count)|validation_cache_|batch_window_ms|application_cpu_cores|event_loop_lag_ms|oldest_queue_ms)/.test(
                  line,
                ),
              )
              .map((line) => {
                const at = line.lastIndexOf(' ');
                return [line.slice(0, at), Number(line.slice(at + 1))];
              }),
          ),
        };
      }),
    );
    result.samples.push({
      at: Date.now(),
      phase: resourcePhase,
      services,
      rss: services.reduce((n, s) => n + s.rss, 0),
      cpu: services.reduce((n, s) => n + s.cpu, 0),
      operations: services.reduce((n, s) => n + s.operations, 0),
    });
  } finally {
    sampling = false;
  }
}
async function api(path, token, method = 'GET', body) {
  const response = await fixture.https('/api/v1' + path, {
    method,
    body,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  assert.ok(response.status < 400, `${method} ${path}: ${response.status}`);
  return response.json();
}
async function connect(token, boardId, count) {
  const ticket = await api(`/boards/${boardId}/ticket`, token, 'POST');
  const ws = new WebSocket(
    `${fixture.origin.replace('https:', 'wss:')}/ws?boardId=${boardId}&ticket=${ticket.ticket}`,
    {
      origin: fixture.origin,
      ca: fixture.ca,
      servername: fixture.host,
      lookup: (_h, options, cb) =>
        options.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4),
    },
  );
  const doc = new Y.Doc(),
    assembler = new FrameAssembler(),
    pending = new Map(),
    ackMs = [],
    errors = [];
  let sequence = 0,
    ready = false,
    offered = 0;
  function send(update, measured) {
    const id = ++sequence;
    if (measured) {
      pending.set(id, performance.now());
      offered++;
    }
    for (const part of frames(Frame.Update, update, id)) ws.send(part);
  }
  doc.on('updateV2', (update, origin) => {
    if (origin !== REMOTE_ORIGIN) send(update, true);
  });
  ws.on('open', () => ws.send(frame(Frame.Vector, Y.encodeStateVector(doc))));
  ws.on('error', (error) => errors.push(error.message));
  ws.on('message', (raw, binary) => {
    if (!binary) {
      const m = JSON.parse(raw.toString());
      if (m.type === 'ready') ready = true;
      if (m.type === 'error') errors.push(m.code);
      return;
    }
    const m = assembler.accept(new Uint8Array(raw));
    if (!m) return;
    if (m.kind === Frame.Vector) send(Y.encodeStateAsUpdateV2(doc, m.payload), false);
    if (m.kind === Frame.Update) Y.applyUpdateV2(doc, m.payload, REMOTE_ORIGIN);
    if (m.kind === Frame.Ack && pending.has(m.id)) {
      ackMs.push(performance.now() - pending.get(m.id));
      pending.delete(m.id);
    }
  });
  const peer = {
    token,
    ws,
    doc,
    pending,
    ackMs,
    errors,
    get offered() {
      return offered;
    },
  };
  peers.push(peer);
  await until(() => ready && doc.getMap('objects').size === count);
  return peer;
}
try {
  fixture = await productionFixture({
    port: 6143,
    replicas: 1,
    deployment: mode === 'baseline' ? 'distributed' : 'compact',
    environment: {
      DB_COMMAND_METRICS: '1',
      LOG_LEVEL: 'warn',
      ...JSON.parse(process.env.FREE_TEST_ENV_JSON ?? '{}'),
    },
    hostEntry: process.env.FREE_TEST_HOST_ENTRY,
  });
  result.fixture = fixture.dir;
  await sample();
  timer = setInterval(() => void sample().catch((e) => result.errors.push(e.message)), 1000);
  if (process.env.FREE_TEST_BROWSER !== '0') {
    const code = await new Promise((done, reject) => {
      const child = spawn(process.execPath, ['scripts/browser-three-users.mjs'], {
        cwd: resolve('.'),
        env: { ...fixture.env, BROWSER_ARTIFACTS: resolve(out, 'browser') },
        windowsHide: true,
        stdio: 'inherit',
      });
      child.once('error', reject);
      child.once('exit', done);
    });
    assert.equal(code, 0, 'Three-browser workflow failed');
    result.checks.push(
      'Three real browser accounts: concurrent editing, Y.Text, offline reload/reconnect, durable reload',
    );
  }
  const count = Number(process.env.FREE_TEST_OBJECTS ?? 500),
    duration = Number(process.env.FREE_TEST_SECONDS ?? 180),
    rate = Number(process.env.FREE_TEST_RATE ?? 6);
  const boardId = randomUUID(),
    seed = new Y.Doc(),
    accounts = [];
  let ownerToken;
  for (let i = 0; i < count; i++)
    addObject(seed, {
      id: `shape-${i}`,
      type: 'rectangle',
      x: (i % 25) * 100,
      y: Math.floor(i / 25) * 70,
    });
  await fixture.db.collection('boards').insertOne({
    id: boardId,
    title: 'Free tier capacity audit',
    seq: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await fixture.db.collection('board_updates').insertOne({
    boardId,
    seq: 1,
    update: new Binary(Buffer.from(Y.encodeStateAsUpdateV2(seed))),
    createdAt: new Date(),
  });
  seed.destroy();
  for (let i = 0; i < 3; i++) {
    const account = await api('/auth/register', null, 'POST', {
      email: `free-${randomUUID()}@example.com`,
      password: 'free tier test password',
      displayName: `Capacity ${i}`,
    });
    if (!i) ownerToken = account.accessToken;
    await fixture.db
      .collection('memberships')
      .insertOne({ boardId, userId: account.user.id, role: i ? 'editor' : 'owner' });
    accounts.push(await connect(account.accessToken, boardId, count));
  }
  await pause(1000);
  await sample();
  const startSnapshot = result.samples.at(-1),
    started = performance.now();
  resourcePhase = 'steady';
  let maximumGeneratorLatenessMs = 0;
  for (let i = 0; i < Math.floor(duration * rate); i++) {
    const due = started + (i * 1000) / rate;
    await pause(Math.max(0, due - performance.now()));
    maximumGeneratorLatenessMs = Math.max(maximumGeneratorLatenessMs, performance.now() - due);
    const peer = accounts[i % 3];
    assert.equal(peer.ws.readyState, WebSocket.OPEN, 'Participant disconnected');
    patchObject(peer.doc, `shape-${i % count}`, { x: i + 10000, y: i % 100 });
  }
  const pendingAtEnd = accounts.reduce((n, p) => n + p.pending.size, 0);
  await until(() => accounts.every((p) => !p.pending.size));
  await pause(300);
  await sample();
  const endSnapshot = result.samples.at(-1),
    elapsed = (endSnapshot.at - startSnapshot.at) / 1000;
  const times = accounts.flatMap((p) => p.ackMs).sort((a, b) => a - b);
  const normalized = (doc) =>
    JSON.stringify(readObjects(doc).sort((a, b) => a.id.localeCompare(b.id)));
  await until(() => accounts.every((p) => normalized(p.doc) === normalized(accounts[0].doc)));
  const saved = await loadBoardDocument(fixture.db, boardId);
  assert.equal(normalized(saved), normalized(accounts[0].doc));
  saved.destroy();
  assert.ok(accounts.every((p) => p.errors.length === 0));
  result.phases.push({
    name: 'Sustained protocol edits',
    editors: 3,
    objects: count,
    durationSeconds: duration,
    rate,
    offered: accounts.reduce((n, p) => n + p.offered, 0),
    acknowledged: times.length,
    pendingAtEnd,
    maximumGeneratorLatenessMs,
    ackMeanMs: times.reduce((a, b) => a + b, 0) / times.length,
    ackP95Ms: times[Math.ceil(times.length * 0.95) - 1],
    ackP99Ms: times[Math.ceil(times.length * 0.99) - 1],
    averageCpuCores: (endSnapshot.cpu - startSnapshot.cpu) / elapsed,
    databaseOperationUnitsPerSecond: (endSnapshot.operations - startSnapshot.operations) / elapsed,
    stageTotals: Object.fromEntries(
      Object.entries(endSnapshot.services[0].diagnostics)
        .filter(([key]) => /_(sum|count)/.test(key))
        .map(([key, value]) => [key, value - (startSnapshot.services[0].diagnostics[key] ?? 0)]),
    ),
  });
  result.checks.push(
    'All offered protocol edits acknowledged and converged with durable MongoDB replay',
  );
  if (mode !== 'baseline') {
    clearInterval(timer);
    while (sampling) await pause(20);
    const stress = process.env.FREE_TEST_IMAGE_STRESS === '1';
    const png = new PNG({ width: stress ? 1000 : 2, height: stress ? 1000 : 2 });
    if (stress) randomFillSync(png.data);
    else png.data.fill(255);
    const image = PNG.sync.write(png),
      imageId = randomUUID();
    const path = `/api/v1/boards/${boardId}/images/${imageId}`;
    resourcePhase = 'image-upload';
    if (stress)
      timer = setInterval(() => void sample().catch((e) => result.errors.push(e.message)), 100);
    assert.equal(
      (
        await fixture.https(path, {
          method: 'PUT',
          body: image,
          headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'image/png' },
        })
      ).status,
      201,
    );
    await sample();
    clearInterval(timer);
    while (sampling) await pause(10);
    for (const p of peers) p.ws.terminate();
    await fixture.restartHost();
    resourcePhase = 'restart-and-reconnect';
    if (stress) {
      timer = setInterval(() => void sample().catch((e) => result.errors.push(e.message)), 100);
      await pause(5500);
      let reconnected = 0;
      for (const peer of accounts) {
        await connect(peer.token, boardId, count);
        reconnected++;
      }
      assert.equal(reconnected, 3);
      result.reconnectedAfterRestart = reconnected;
    }
    const response = await fixture.https(path, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, image);
    await sample();
    clearInterval(timer);
    while (sampling) await pause(10);
    if (stress)
      result.imageStress = {
        width: 1000,
        height: 1000,
        encodedBytes: image.byteLength,
        uploadPeakRssMiB:
          Math.max(...result.samples.filter((s) => s.phase === 'image-upload').map((s) => s.rss)) /
          1024 ** 2,
        restartPeakRssMiB:
          Math.max(
            ...result.samples.filter((s) => s.phase === 'restart-and-reconnect').map((s) => s.rss),
          ) /
          1024 ** 2,
      };
    const recovered = await api(`/boards/${boardId}/preview`, ownerToken);
    assert.equal(
      JSON.stringify(recovered.objects.sort((a, b) => a.id.localeCompare(b.id))),
      normalized(accounts[0].doc),
    );
    result.checks.push(
      'Hard process restart retained authenticated image retrieval and durable canvas objects without a persistent app disk',
    );
  }
} catch (error) {
  result.errors.push(error.stack);
  process.exitCode = 1;
} finally {
  clearInterval(timer);
  while (sampling) await pause(20);
  for (const p of peers) {
    p.ws.terminate();
    p.doc.destroy();
  }
  await fixture?.close();
  result.peakApplicationRssMiB = Math.max(0, ...result.samples.map((s) => s.rss)) / 1024 ** 2;
  result.passed = result.errors.length === 0;
  await writeFile(resolve(out, 'results.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify(
      {
        mode,
        passed: result.passed,
        peakApplicationRssMiB: result.peakApplicationRssMiB,
        phases: result.phases,
        errors: result.errors,
      },
      null,
      2,
    ),
  );
}
