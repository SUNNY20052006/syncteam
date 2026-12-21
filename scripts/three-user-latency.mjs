import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cpus, totalmem } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import jwt from 'jsonwebtoken';
import { Binary } from 'mongodb';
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
import { productionFixture } from './production-fixture.mjs';
import { persistUpdate } from '../apps/sync/src/persistence.ts';
import { browserArgs } from './browser-options.mjs';

const out = resolve(process.env.LATENCY_OUTPUT_DIR ?? '.cache/three-user-latency');
assert.ok(
  out.startsWith(resolve('.') + '\\') || out.startsWith(resolve('.') + '/'),
  'Latency output must stay in the workspace',
);
await mkdir(out, { recursive: true });
const rounds = Number(process.env.LATENCY_ROUNDS ?? 20);
const trials = Number(process.env.LATENCY_TRIALS ?? 1);
const requested = process.argv.slice(2);
const boundedCompact = process.env.LATENCY_COMPACT_CAPACITY === '1';
assert.ok(!boundedCompact || process.env.LATENCY_DEPLOYMENT === 'compact');
const conditions = (
  boundedCompact
    ? [
        { name: 'light', boards: 1, users: 4, offeredUpdatesPerSecond: 2, burstEveryRounds: 0 },
        { name: 'moderate', boards: 2, users: 8, offeredUpdatesPerSecond: 8, burstEveryRounds: 0 },
        { name: 'heavy', boards: 3, users: 12, offeredUpdatesPerSecond: 20, burstEveryRounds: 5 },
      ]
    : [
        { name: 'light', boards: 1, users: 4, offeredUpdatesPerSecond: 2, burstEveryRounds: 0 },
        {
          name: 'moderate',
          boards: 25,
          users: 100,
          offeredUpdatesPerSecond: 25,
          burstEveryRounds: 0,
        },
        {
          name: 'heavy',
          boards: 100,
          users: 400,
          offeredUpdatesPerSecond: 100,
          burstEveryRounds: 5,
        },
      ]
).filter((item) => !requested.length || requested.includes(item.name));
assert.ok(conditions.length);
const result =
  process.env.LATENCY_RESUME === '1'
    ? JSON.parse(await readFile(resolve(out, 'results.json'), 'utf8'))
    : {
        startedAt: new Date().toISOString(),
        metric: 'Source DOM input event to remote Konva scene draw containing the expected pixels',
        limits:
          'Same-machine headless Chromium and loopback TLS. No public Internet or physical display scanout measurement. Maximum is observed, not a worst-case bound.',
        machine: {
          platform: process.platform,
          node: process.version,
          cpu: cpus()[0].model,
          logicalCpus: cpus().length,
          memoryBytes: totalmem(),
        },
        trials: [],
      };
result.workloadProfile = boundedCompact
  ? 'compact: up to 4 loaded boards and 15 total sockets including the 3 focal editors'
  : 'distributed-size workloads';
if (process.env.LATENCY_RESUME === '1') {
  result.trials = result.trials.filter((trial) => trial.complete);
  delete result.finishedAt;
}
const stats = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (p) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
  return {
    samples: sorted.length,
    meanMs: sorted.reduce((a, b) => a + b, 0) / sorted.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    minMs: sorted[0],
    maxMs: sorted.at(-1),
  };
};
async function save() {
  result.summary = conditions.map(({ name }) => {
    const runs = result.trials.filter((t) => t.condition.name === name);
    const samples = runs.flatMap((t) => t.samples);
    const good = samples.filter((s) => s.status === 'rendered');
    return {
      condition: name,
      completedTrials: runs.filter((t) => t.complete).length,
      observations: samples.length,
      missing: samples.filter((s) => s.status !== 'rendered').length,
      all: stats(good.map((s) => s.latencyMs)),
      allLatencyLowerBound: stats(
        samples.map((s) => (s.status === 'rendered' ? s.latencyMs : 20000)),
      ),
      timeoutDeadlineMs: 20000,
      color: stats(good.filter((s) => s.kind === 'color').map((s) => s.latencyMs)),
      drawing: stats(good.filter((s) => s.kind === 'drawing').map((s) => s.latencyMs)),
      sameNode: stats(good.filter((s) => s.sameNode).map((s) => s.latencyMs)),
      crossNode: stats(good.filter((s) => !s.sameNode).map((s) => s.latencyMs)),
      errors: runs.flatMap((t) => t.errors),
    };
  });
  await writeFile(resolve(out, 'results.json'), JSON.stringify(result, null, 2));
}
async function until(test, timeout = 30000) {
  const start = performance.now();
  while (!test()) {
    if (performance.now() - start > timeout) throw new Error('Latency fixture timed out');
    await pause(20);
  }
}
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function loadClient(fixture, token, boardId, ordinal) {
  const response = await fixture.https(`/api/v1/boards/${boardId}/ticket`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  const ws = new WebSocket(
    `${fixture.origin.replace('https:', 'wss:')}/ws?boardId=${boardId}&ticket=${response.json().ticket}`,
    {
      origin: fixture.origin,
      ca: fixture.ca,
      servername: fixture.host,
      lookup: (_host, options, callback) =>
        options.all
          ? callback(null, [{ address: '127.0.0.1', family: 4 }])
          : callback(null, '127.0.0.1', 4),
    },
  );
  const doc = new Y.Doc(),
    assembler = new FrameAssembler(),
    errors = [],
    pending = new Set();
  let ready,
    acknowledgements = 0,
    edits = 0,
    sequence = 10,
    attempts = 0;
  function send(update, measured = false) {
    const id = ++sequence;
    if (measured) {
      pending.add(id);
      edits++;
    }
    for (const part of frames(Frame.Update, update, id)) ws.send(part);
  }
  const local = (update, origin) => {
    if (origin !== REMOTE_ORIGIN) send(update, true);
  };
  doc.on('updateV2', local);
  ws.on('open', () => ws.send(frame(Frame.Vector, Y.encodeStateVector(doc))));
  ws.on('message', (bytes, binary) => {
    try {
      if (!binary) {
        const message = JSON.parse(bytes.toString());
        if (message.type === 'ready') ready = message;
        if (message.type === 'error') errors.push(message.code);
        return;
      }
      const message = assembler.accept(new Uint8Array(bytes));
      if (!message) return;
      if (message.kind === Frame.Vector) send(Y.encodeStateAsUpdateV2(doc, message.payload));
      if (message.kind === Frame.Update) Y.applyUpdateV2(doc, message.payload, REMOTE_ORIGIN);
      if (message.kind === Frame.Ack && pending.delete(message.id)) acknowledgements++;
    } catch (error) {
      errors.push(error.message);
    }
  });
  ws.on('error', (error) => errors.push(error.message));
  ws.on('close', (code) => {
    if (!ready) errors.push(`BOOTSTRAP_CLOSED_${code}`);
  });
  try {
    await until(() => errors.length || (ready && doc.getMap('objects').size === 50));
    assert.deepEqual(errors, [], 'Load client admission or document synchronization failed');
  } catch (error) {
    ws.terminate();
    doc.destroy();
    throw error;
  }
  return {
    ws,
    doc,
    ready,
    errors,
    pending,
    get edits() {
      return edits;
    },
    get acknowledgements() {
      return acknowledgements;
    },
    edit() {
      if (ws.readyState !== WebSocket.OPEN) {
        errors.push('EDIT_WHILE_CLOSED');
        return;
      }
      attempts++;
      patchObject(doc, `background-${attempts % 50}`, {
        x: (ordinal + 1) * 10000 + attempts,
        y: 50 + (attempts % 100),
      });
    },
    close() {
      doc.off('updateV2', local);
      ws.terminate();
      doc.destroy();
    },
  };
}

function installProbe() {
  const stage = window.Konva.stages.find((s) => s.container()?.isConnected);
  if (!stage) throw new Error('Actual Konva stage is unavailable');
  const layer = stage.getLayers()[0];
  const state = (window.latencyProbe = {
    armed: [],
    started: {},
    observed: {},
    frames: [],
    lastFrame: 0,
  });
  const stamp = () => performance.timeOrigin + performance.now();
  function begin(event) {
    for (const probe of state.armed) {
      if (state.started[probe.key]) continue;
      if (
        probe.source &&
        ((probe.kind === 'color' &&
          event.type === 'input' &&
          event.target.id === 'object-color' &&
          event.target.value === probe.color) ||
          (probe.kind === 'drawing' &&
            event.type === 'pointermove' &&
            event.buttons === 1 &&
            event.target.closest?.('.konvajs-content')))
      )
        state.started[probe.key] = stamp();
    }
  }
  window.addEventListener('input', begin, true);
  window.addEventListener('pointermove', begin, true);
  layer.on('draw.latencyMeasurement', () => {
    for (const probe of state.armed) {
      if (state.observed[probe.key]) continue;
      const groups =
        probe.kind === 'color'
          ? [layer.findOne(`#${probe.objectId}`)]
          : layer.find('.canvas-object');
      for (const group of groups) {
        const shape = group?.getChildren()[0];
        if (
          !shape ||
          shape.getClassName() !== 'Rect' ||
          shape.fill() !== probe.color ||
          shape.width() < 40 ||
          shape.height() < 30
        )
          continue;
        const point = shape
          .getAbsoluteTransform()
          .point({ x: shape.width() / 2, y: shape.height() / 2 });
        const canvas = layer.getCanvas(),
          ratio = canvas.getPixelRatio();
        const x = Math.floor(point.x * ratio),
          y = Math.floor(point.y * ratio);
        if (x < 0 || y < 0 || x >= canvas._canvas.width || y >= canvas._canvas.height) continue;
        state.observed[probe.key] = {
          time: stamp(),
          objectId: group.id(),
          color: shape.fill(),
        };
        break;
      }
    }
  });
  function frameTick(now) {
    if (state.lastFrame) state.frames.push(now - state.lastFrame);
    state.lastFrame = now;
    requestAnimationFrame(frameTick);
  }
  requestAnimationFrame(frameTick);
  window.latencyPoint = (point) => {
    const position = stage.getAbsoluteTransform().point(point),
      bounds = stage.container().getBoundingClientRect();
    return { x: bounds.x + position.x, y: bounds.y + position.y };
  };
  return {
    timeOrigin: performance.timeOrigin,
    visibility: document.visibilityState,
    pixelRatio: layer.getCanvas().getPixelRatio(),
    objects: layer.find('.canvas-object').length,
  };
}

async function run(condition, trial) {
  const caseRounds =
    condition.name === 'heavy'
      ? Math.min(rounds, Number(process.env.LATENCY_HEAVY_ROUNDS ?? 3))
      : rounds;
  const record = {
    condition,
    trial,
    plannedRounds: caseRounds,
    samples: [],
    errors: [],
    complete: false,
  };
  result.trials.push(record);
  console.log(`START ${condition.name} trial ${trial}`);
  let fixture, browser, timer, profiler;
  const background = [],
    users = [];
  try {
    const deployment = process.env.LATENCY_DEPLOYMENT ?? 'distributed';
    record.deployment = deployment;
    fixture = await productionFixture({ port: 5743, replicas: 3, deployment });
    record.fixture = fixture.dir;
    const boards = [],
      memberships = [],
      families = [],
      updates = [];
    const now = new Date();
    for (let n = 0; n < condition.boards; n++) {
      const boardId = randomUUID(),
        doc = new Y.Doc();
      for (let i = 0; i < 50; i++)
        addObject(doc, { id: `background-${i}`, type: 'rectangle', x: i * 100, y: 10 });
      boards.push({
        id: boardId,
        seq: 1,
        title: 'Isolated background board',
        createdAt: now,
        updatedAt: now,
      });
      updates.push({
        boardId,
        seq: 1,
        update: new Binary(Buffer.from(Y.encodeStateAsUpdateV2(doc))),
        createdAt: now,
      });
      doc.destroy();
      for (let i = 0; i < 4; i++) {
        const userId = randomUUID(),
          family = randomUUID();
        memberships.push({ boardId, userId, role: i ? 'editor' : 'owner' });
        families.push({ family, revoked: false, expiresAt: new Date(Date.now() + 3600000) });
      }
    }
    await fixture.db.collection('boards').insertMany(boards);
    await fixture.db.collection('board_updates').insertMany(updates);
    await fixture.db.collection('memberships').insertMany(memberships);
    await fixture.db.collection('refresh_families').insertMany(families);
    for (let start = 0; start < memberships.length; start += 20) {
      const batch = await Promise.all(
        memberships.slice(start, start + 20).map((member, offset) => {
          const token = jwt.sign(
            {
              id: member.userId,
              displayName: 'Load editor',
              avatarColor: '#7654a4',
              sessionId: families[start + offset].family,
            },
            fixture.env.JWT_SECRET,
            { expiresIn: '1h', issuer: 'syncteam', audience: 'syncteam-api' },
          );
          return loadClient(fixture, token, member.boardId, start + offset);
        }),
      );
      background.push(...batch);
    }
    browser = await chromium.launch({
      headless: true,
      downloadsPath: resolve('.tmp'),
      args: [
        ...browserArgsFor(fixture),
        ...(process.platform === 'win32' && process.env.LATENCY_SOFTWARE !== '1'
          ? ['--use-angle=d3d11']
          : []),
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
      ],
    });
    const browserSession = await browser.newBrowserCDPSession();
    const system = await browserSession.send('SystemInfo.getInfo');
    record.graphics = {
      devices: system.gpu.devices,
      featureStatus: system.gpu.featureStatus,
      renderer: system.gpu.auxAttributes.glRenderer,
    };
    if (process.platform === 'win32' && process.env.LATENCY_SOFTWARE !== '1')
      assert.equal(
        record.graphics.featureStatus['2d_canvas'],
        'enabled',
        'Hardware canvas acceleration is required for this benchmark',
      );
    await browserSession.detach();
    for (let i = 0; i < 3; i++) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        deviceScaleFactor: 1,
      });
      await context.addInitScript(() => {
        window.latencyTransport = [];
        let socketSequence = 0;
        const stamp = () => performance.timeOrigin + performance.now();
        function trace(direction, data, socketId) {
          if (typeof data === 'string') return;
          const bytes =
            data instanceof ArrayBuffer
              ? new Uint8Array(data)
              : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          let hash = 2166136261;
          for (let i = 5; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 16777619);
          window.latencyTransport.push({
            direction,
            time: stamp(),
            bytes: bytes.length,
            kind: bytes[0],
            id: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1),
            socketId,
            hash: hash >>> 0,
          });
        }
        const NativeSocket = window.WebSocket;
        window.WebSocket = class extends NativeSocket {
          auditId = ++socketSequence;
          constructor(...args) {
            super(...args);
            this.addEventListener('message', (event) => {
              trace('received', event.data, this.auditId);
            });
          }
          send(data) {
            trace('sent', data, this.auditId);
            return super.send(data);
          }
        };
      });
      const page = await context.newPage(),
        user = { page, index: i, ready: null };
      page.setDefaultTimeout(20000);
      page.on('pageerror', (e) => record.errors.push(`browser ${i}: ${e.message}`));
      page.on('websocket', (socket) =>
        socket.on('framereceived', ({ payload }) => {
          if (typeof payload !== 'string') return;
          try {
            const message = JSON.parse(payload);
            if (message.type === 'ready') user.ready = message;
          } catch {
            /* Binary updates are observed at the actual canvas instead. */
          }
        }),
      );
      await page.goto(`${fixture.origin}/signup`);
      await page.getByLabel('Your name').fill(`Latency user ${i + 1}`);
      await page.getByLabel('Email address').fill(`latency-${i}-${Date.now()}@example.com`);
      await page.getByLabel('Password', { exact: true }).fill('isolated latency test password');
      await button(page, 'Create your account').click();
      await expect(button(page, 'Create a new canvas')).toBeVisible();
      users.push(user);
    }
    const owner = users[0].page;
    let boardId;
    // Withhold create response while seeding: no owner exists and no alternate live writer is needed.
    const doc = new Y.Doc();
    for (let i = 0; i < 3; i++)
      addObject(doc, {
        id: `probe-${i}`,
        type: 'rectangle',
        x: 110 + 220 * i,
        y: 100,
        w: 100,
        h: 70,
        fill: '#c3d2ee',
      });
    for (let i = 0; i < 50; i++)
      addObject(doc, {
        id: `filler-${i}`,
        type: 'rectangle',
        x: 20 + (i % 10) * 120,
        y: 500 + Math.floor(i / 10) * 90,
        w: 80,
        h: 50,
      });
    await owner.route('**/api/v1/boards', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await fixture.https('/api/v1/boards', {
        method: 'POST',
        body: route.request().postDataJSON(),
        headers: { Authorization: route.request().headers()['authorization'] },
      });
      assert.equal(response.status, 201);
      boardId = response.json().board.id;
      await persistUpdate(fixture.db, boardId, Y.encodeStateAsUpdateV2(doc), 'fixture-seed');
      await route.fulfill({
        status: response.status,
        contentType: 'application/json',
        body: response.body,
      });
    });
    await button(owner, 'Create a new canvas').click();
    await expect(owner.locator('.sync-status')).toContainText('All changes synced');
    await owner.unroute('**/api/v1/boards');
    doc.destroy();
    await owner.reload();
    await expect(owner.locator('.sync-status')).toContainText('All changes synced');
    await button(owner, 'Share canvas').click();
    await button(owner, 'Copy link').click();
    const invite = await owner.getByLabel('Shareable invite link').inputValue();
    await button(owner, 'Close dialog').click();
    await Promise.all(users.slice(1).map(({ page }) => page.goto(invite)));
    for (const { page } of users) {
      await expect(page.locator('.sync-status')).toContainText('All changes synced');
      await expect(page.locator('.presence-avatars .avatar')).toHaveCount(3);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '53');
    }
    record.browserProbes = await Promise.all(users.map(({ page }) => page.evaluate(installProbe)));
    record.clockCalibration = [];
    for (const { page } of users) {
      let best;
      for (let i = 0; i < 10; i++) {
        const before = performance.timeOrigin + performance.now();
        const browserTime = await page.evaluate(() => performance.timeOrigin + performance.now());
        const after = performance.timeOrigin + performance.now();
        if (!best || after - before < best.roundTripMs)
          best = { offsetMs: (before + after) / 2 - browserTime, roundTripMs: after - before };
      }
      record.clockCalibration.push(best);
    }
    // Never read canvas pixels before/during timing: readback can change the graphics backend.
    const visible = await Promise.all(
      users.map(({ page }) =>
        page.evaluate(() =>
          [0, 1, 2].every((i) => {
            const p = window.latencyPoint({ x: 160 + 220 * i, y: 135 });
            return p.x > 70 && p.x < innerWidth - 280 && p.y > 80 && p.y < innerHeight - 80;
          }),
        ),
      ),
    );
    assert.ok(visible.every(Boolean), 'A probe is outside the visible canvas');
    record.nodes = users.map((u) => u.ready?.nodeId);
    let scheduled = 0,
      burstEdits = 0;
    let maximumGeneratorLatenessMs = 0;
    const periodMs = 1000 / condition.offeredUpdatesPerSecond;
    const startLoad = performance.now();
    timer = setInterval(() => {
      const due = Math.floor((performance.now() - startLoad) / periodMs);
      maximumGeneratorLatenessMs = Math.max(
        maximumGeneratorLatenessMs,
        (due - scheduled) * periodMs,
      );
      // Catch up to a bounded number per tick, and retain the actual offered count in the report.
      let batch = 0;
      while (scheduled < due && batch++ < 100) background[scheduled++ % background.length].edit();
    }, 10);
    await pause(5000);
    if (process.env.PROFILE_LATENCY === '1') {
      profiler = await users[0].page.context().newCDPSession(users[0].page);
      await profiler.send('Profiler.enable');
      await profiler.send('Profiler.start');
    }
    record.measurementStartedAt = new Date().toISOString();
    const metrics = () =>
      Promise.all(
        (deployment === 'compact' ? [10] : [10, 11, 20, 21]).map(async (offset) => ({
          service:
            deployment === 'compact'
              ? 'compact-host'
              : offset < 20
                ? `api-${offset - 10}`
                : `sync-${offset - 20}`,
          text: await (
            await fetch(`http://127.0.0.1:${fixture.port + offset}/metrics`, {
              headers: { Authorization: `Bearer ${fixture.env.HOST_METRICS_TOKEN}` },
            })
          ).text(),
        })),
      );
    record.metricsBefore = await metrics();
    const measurementStart = performance.now();
    const loadAtStart = scheduled;
    let serial = 0;
    for (let round = 0; round < caseRounds; round++) {
      if (condition.burstEveryRounds && round % condition.burstEveryRounds === 0) {
        for (const peer of background) peer.edit();
        burstEdits += background.length;
      }
      for (const kind of ['color', 'drawing']) {
        // All three users act; every action is measured independently in both other browsers.
        const probes = users.map((user) => ({
          key: `${condition.name}-${trial}-${++serial}`,
          kind,
          sourceIndex: user.index,
          objectId: `probe-${user.index}`,
          color: `#${(0x200000 + trial * 0x10000 + serial * 193).toString(16).padStart(6, '0')}`,
        }));
        await Promise.all(
          users.map(async ({ page, index }) => {
            await page.keyboard.press('Escape');
            if (kind === 'color') {
              await button(page, 'Select').click();
              const point = await page.evaluate(
                (i) => window.latencyPoint({ x: 160 + 220 * i, y: 135 }),
                index,
              );
              await page.mouse.click(point.x, point.y);
            } else {
              await button(page, 'Rectangle').click();
              await page.locator('#object-color').fill(probes[index].color);
            }
            await page.evaluate(
              ({ probes, index }) => {
                window.latencyProbe.armed = probes.map((p) => ({
                  ...p,
                  source: p.sourceIndex === index,
                }));
              },
              { probes, index },
            );
          }),
        );
        await Promise.all(
          users.map(async ({ page, index }) => {
            if (kind === 'color') await page.locator('#object-color').fill(probes[index].color);
            else {
              const point = await page.evaluate(
                (i) => window.latencyPoint({ x: 110 + 220 * i, y: 320 }),
                index,
              );
              await page.mouse.move(point.x, point.y);
              await page.mouse.down();
              await page.mouse.move(point.x + 80, point.y + 50);
              await page.mouse.up();
            }
          }),
        );
        await Promise.all(
          users.map(({ page }) =>
            page
              .waitForFunction(
                () => window.latencyProbe.armed.every((p) => window.latencyProbe.observed[p.key]),
                null,
                { timeout: 20000 },
              )
              .catch(() => {}),
          ),
        );
        const observed = await Promise.all(
          users.map(({ page }) =>
            page.evaluate(
              (probes) => ({
                started: Object.fromEntries(
                  probes.map((p) => [p.key, window.latencyProbe.started[p.key]]),
                ),
                observed: Object.fromEntries(
                  probes.map((p) => [p.key, window.latencyProbe.observed[p.key]]),
                ),
              }),
              probes,
            ),
          ),
        );
        for (const probe of probes) {
          const started = observed[probe.sourceIndex].started[probe.key];
          assert.ok(started, `Missing source input timestamp for ${probe.key}`);
          for (const user of users) {
            if (user.index === probe.sourceIndex) continue;
            const received = observed[user.index].observed[probe.key];
            const sample = {
              key: probe.key,
              kind,
              round,
              source: probe.sourceIndex + 1,
              receiver: user.index + 1,
              sameNode: users[probe.sourceIndex].ready.nodeId === user.ready.nodeId,
              status: received ? 'rendered' : 'timeout',
              started,
              sourceDrawMs: observed[probe.sourceIndex].observed[probe.key]?.time - started,
              ...(received ? { latencyMs: received.time - started, color: received.color } : {}),
            };
            if (received) assert.ok(sample.latencyMs >= 0, 'Browser clock ordering is invalid');
            record.samples.push(sample);
          }
        }
      }
      record.completedRounds = round + 1;
      if ((round + 1) % 5 === 0 || round + 1 === caseRounds) {
        console.log(
          `${condition.name} trial ${trial}, ${round + 1}/${caseRounds} rounds, render deadlines missed ${record.samples.filter((s) => s.status !== 'rendered').length}, completed-only p95 ${stats(record.samples.filter((s) => s.status === 'rendered').map((s) => s.latencyMs))?.p95Ms.toFixed(1)} ms`,
        );
        await save();
      }
      await pause(350);
    }
    const seconds = (performance.now() - measurementStart) / 1000;
    clearInterval(timer);
    record.metricsAfter = await metrics();
    if (profiler) {
      const { profile } = await profiler.send('Profiler.stop');
      await writeFile(resolve(out, 'pilot.cpuprofile'), JSON.stringify(profile));
      record.cpuProfilingEnabled = true;
    }
    record.background = {
      users: background.length,
      measurementSeconds: seconds,
      steadyOffered: scheduled - loadAtStart,
      burstOffered: burstEdits,
      actualOfferedPerSecond: (scheduled - loadAtStart + burstEdits) / seconds,
      maximumGeneratorLatenessMs,
      pendingAtEnd: background.reduce((sum, p) => sum + p.pending.size, 0),
      connectedAtEnd: background.filter((p) => p.ws.readyState === WebSocket.OPEN).length,
    };
    await until(() => background.every((p) => !p.pending.size), 120000).catch(() => {
      record.errors.push('Background updates did not all acknowledge within the drain period');
    });
    record.background.acknowledgedTotal = background.reduce(
      (sum, p) => sum + p.acknowledgements,
      0,
    );
    record.background.offeredTotal = background.reduce((sum, p) => sum + p.edits, 0);
    // A canonical state vector checks actual cross-client catch-up after the drain, outside timing.
    const vectorsConverged = () => {
      let count = 0;
      for (let start = 0; start < background.length; start += 4) {
        const vectors = background
          .slice(start, start + 4)
          .map((p) =>
            JSON.stringify(
              [...Y.decodeStateVector(Y.encodeStateVector(p.doc))].sort((a, b) => a[0] - b[0]),
            ),
          );
        if (vectors.every((v) => v === vectors[0])) count++;
      }
      return count;
    };
    await until(() => vectorsConverged() === condition.boards, 10000).catch(() =>
      record.errors.push('Background replicas did not converge after drain'),
    );
    record.background.convergedBoards = vectorsConverged();
    record.background.ownerDistribution = Object.fromEntries(
      [...new Set(background.map((p) => p.ready.nodeId))].map((node) => [
        node,
        background.filter((p) => p.ready.nodeId === node).length,
      ]),
    );
    record.errors.push(...background.flatMap((p) => p.errors));
    record.frameIntervals = await Promise.all(
      users.map(({ page }) =>
        page.evaluate(() => {
          const data = window.latencyProbe.frames.sort((a, b) => a - b);
          return {
            samples: data.length,
            p50Ms: data[Math.floor(data.length * 0.5)],
            p95Ms: data[Math.floor(data.length * 0.95)],
            maxMs: data.at(-1),
          };
        }),
      ),
    );
    record.transport = await Promise.all(
      users.map(({ page }) => page.evaluate(() => window.latencyTransport)),
    );
    record.maximumInflightByBrowser = record.transport.map((events) => {
      const sockets = new Map();
      let maximum = 0;
      for (const event of events) {
        if (!sockets.has(event.socketId)) sockets.set(event.socketId, new Set());
        const pending = sockets.get(event.socketId);
        if (event.direction === 'sent' && [Frame.Update, Frame.OfflineUpdate].includes(event.kind))
          pending.add(event.id);
        if (event.direction === 'received' && event.kind === Frame.Ack) pending.delete(event.id);
        maximum = Math.max(maximum, pending.size);
      }
      return maximum;
    });
    if (deployment === 'compact') {
      assert.ok(users.every((user) => user.ready.maxInflightUpdates === 1));
      assert.ok(
        record.maximumInflightByBrowser.every((count) => count <= 1),
        'Compact browser exceeded advertised in-flight window',
      );
    }
    for (const sample of record.samples) {
      const sent = record.transport[sample.source - 1].find(
        (p) => p.direction === 'sent' && [1, 4].includes(p.kind) && p.time >= sample.started,
      );
      const received =
        sent &&
        record.transport[sample.receiver - 1].find(
          (p) =>
            p.direction === 'received' &&
            p.kind === 1 &&
            p.hash === sent.hash &&
            p.bytes === sent.bytes &&
            p.time >= sent.time - 2,
        );
      if (received) {
        sample.inputToSocketMs = received.time - sample.started;
        sample.socketDeliveryMs = received.time - sent.time;
        sample.remoteDrawAfterMessageMs = sample.latencyMs - sample.inputToSocketMs;
      }
    }
    record.finalPixels = await Promise.all(
      users.map(({ page }) =>
        page.evaluate(() => {
          const stage = window.Konva.stages.find((s) => s.container()?.isConnected),
            layer = stage.getLayers()[0];
          const canvas = layer.getCanvas()._canvas,
            data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          const ids = [
            'probe-0',
            'probe-1',
            'probe-2',
            ...window.latencyProbe.armed
              .map((p) => window.latencyProbe.observed[p.key]?.objectId)
              .filter(Boolean),
          ];
          return ids.map((id) => {
            const shape = layer.findOne(`#${id}`).getChildren()[0],
              p = shape
                .getAbsoluteTransform()
                .point({ x: shape.width() / 2, y: shape.height() / 2 });
            const offset = (Math.floor(p.y) * canvas.width + Math.floor(p.x)) * 4;
            return { id, color: shape.fill(), pixel: Array.from(data.slice(offset, offset + 4)) };
          });
        }),
      ),
    );
    for (const pixels of record.finalPixels)
      for (const { color, pixel } of pixels)
        assert.deepEqual(pixel, [
          ...color
            .slice(1)
            .match(/../g)
            .map((v) => parseInt(v, 16)),
          255,
        ]);
    record.complete = true;
    console.log(
      `COMPLETE ${condition.name} trial ${trial}: ${JSON.stringify(stats(record.samples.filter((s) => s.status === 'rendered').map((s) => s.latencyMs)))}`,
    );
  } catch (error) {
    record.errors.push(error.message);
    throw error;
  } finally {
    clearInterval(timer);
    for (const peer of background) peer.close();
    await browser?.close();
    await fixture?.close();
    await save();
  }
}

function browserArgsFor(fixture) {
  const previous = { host: process.env.BROWSER_TEST_HOST, spki: process.env.BROWSER_TEST_SPKI };
  process.env.BROWSER_TEST_HOST = fixture.host;
  process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
  const args = browserArgs();
  if (previous.host === undefined) delete process.env.BROWSER_TEST_HOST;
  else process.env.BROWSER_TEST_HOST = previous.host;
  if (previous.spki === undefined) delete process.env.BROWSER_TEST_SPKI;
  else process.env.BROWSER_TEST_SPKI = previous.spki;
  return args;
}

try {
  await save();
  for (let trial = 1; trial <= trials; trial++)
    for (const condition of trial % 2 ? conditions : [...conditions].reverse()) {
      if (
        result.trials.some(
          (run) => run.condition.name === condition.name && run.trial === trial && run.complete,
        )
      )
        continue;
      await run(condition, trial);
    }
} finally {
  result.finishedAt = new Date().toISOString();
  await save();
}
console.log(JSON.stringify(result.summary, null, 2));
