import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, expect as baseExpect } from '@playwright/test';
import * as Y from 'yjs';
import { addObject, readObjects } from '@syncteam/shared';
import { loadBoardDocument } from '@syncteam/server';
import { persistUpdate } from '../apps/sync/src/persistence.ts';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
const expect = baseExpect.configure({ timeout: process.env.TEST_HOST_CPU_CORES ? 30000 : 5000 });
const mode = process.env.INK_MODE ?? 'pass-the-doodle';
assert.ok(['pass-the-doodle', 'draw-together', 'ordinary'].includes(mode));
const pointsPerStroke = Number(process.env.INK_POINTS_PER_STROKE ?? 18),
  sampleInterval = Number(process.env.INK_SAMPLE_MS ?? 250);
const rooms = Number(process.env.INK_ROOMS ?? 1);
const drawers = Number(process.env.INK_DRAWERS ?? 3);
const seedObjects = Number(process.env.INK_OBJECTS ?? 200);
const cycles = Number(process.env.INK_CYCLES ?? 12);
const warmCycles = Number(process.env.INK_WARM_CYCLES ?? 0);
const pipelinedInput = process.env.INK_BROWSER_PIPELINE === '1';
assert.ok([1, 4].includes(rooms) && [3, 4].includes(drawers));
assert.ok([200, 2000].includes(seedObjects) && Number.isInteger(cycles) && cycles >= 2);
assert.ok(Number.isInteger(warmCycles) && warmCycles >= 0 && warmCycles <= 6);
if (mode === 'pass-the-doodle') assert.ok(rooms === 1 && drawers === 3 && warmCycles === 0);
assert.ok(Number.isInteger(pointsPerStroke) && pointsPerStroke >= 18 && pointsPerStroke <= 120);
assert.ok(Number.isInteger(sampleInterval) && sampleInterval >= 50 && sampleInterval <= 1000);
const out = resolve(process.env.INK_ARTIFACTS ?? '.cache/doodle-latency');
await mkdir(out, { recursive: true });
const report = {
  buildFingerprint: createHash('sha256')
    .update(await readFile(resolve('apps/host/dist/index.js')))
    .update(await readFile(resolve('apps/host/dist/validation-worker.js')))
    .update(await readFile(resolve('apps/web/dist/index.html')))
    .digest('hex'),
  scope:
    'Local compiled compact HTTPS host, local MongoDB replica set, 200 starting objects, three authenticated Chromium users. Fresh native ink; no deployment, Internet latency or hosted performance guarantee.',
  mode,
  pointsPerStroke,
  sampleIntervalMs: sampleInterval,
  rooms,
  drawers,
  seedObjects,
  warmCycles,
  pipelinedInput,
  checks: [],
  errors: [],
  turns: [],
  timeoutMs: 20000,
};
const users = [];
const setupStarted = performance.now();
let fixture, browser, resourceTimer, reactionTimer;
const groups = [];
const generatorLateness = [];
let reactionWork;
const resources = [];
async function sampleResources() {
  const r = await fetch(`http://127.0.0.1:${fixture.port + 10}/metrics`, {
    headers: { Authorization: `Bearer ${fixture.env.HOST_METRICS_TOKEN}` },
  });
  assert.equal(r.status, 200);
  const text = await r.text();
  const metric = (name) =>
    Number(
      text
        .split('\n')
        .find((l) => l.startsWith(name + ' '))
        ?.split(' ')
        .at(-1),
    );
  resources.push({
    at: performance.now(),
    cpu: metric('process_cpu_seconds_total'),
    rss: metric('process_resident_memory_bytes'),
    peakRss: metric('syncteam_process_peak_rss_bytes'),
    inkRelayed: metric('syncteam_preview_events_total{outcome="ink-relayed"}'),
  });
}
const button = (p, name) => p.getByRole('button', { name, exact: true });
async function api(path, body, who = users[0]) {
  const r = await fixture.https('/api/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + who.token },
    ...(body ? { body } : {}),
  });
  assert.ok(r.status >= 200 && r.status < 300, `${path}: ${r.status}`);
  return r.json();
}
async function clock(page) {
  let best;
  for (let i = 0; i < 8; i++) {
    const a = performance.timeOrigin + performance.now(),
      v = await page.evaluate(() => performance.timeOrigin + performance.now()),
      b = performance.timeOrigin + performance.now();
    if (!best || b - a < best.roundTripMs) best = { offsetMs: (a + b) / 2 - v, roundTripMs: b - a };
  }
  return best;
}
function percentiles(values) {
  const a = [...values].sort((a, b) => a - b);
  return {
    samples: a.length,
    meanMs: a.reduce((s, n) => s + n, 0) / a.length,
    p50Ms: a[Math.ceil(a.length * 0.5) - 1],
    p95Ms: a[Math.ceil(a.length * 0.95) - 1],
    p99Ms: a[Math.ceil(a.length * 0.99) - 1],
    maxMs: a.at(-1),
  };
}
async function point(p, x, y) {
  return p.evaluate(
    ({ x, y }) => {
      const s = window.Konva.stages.find((s) => s.container()?.isConnected),
        r = s.container().getBoundingClientRect();
      return { x: r.x + s.x() + x * s.scaleX(), y: r.y + s.y() + y * s.scaleY() };
    },
    { x, y },
  );
}
function probe({ targets, index }) {
  const stage = window.Konva.stages.find((s) => s.container()?.isConnected),
    [baseLayer, previewLayer] = stage.getLayers(),
    stamp = () => performance.timeOrigin + performance.now();
  const state = (window.inkProbe = {
    started: {},
    drawn: {},
    committed: {},
    preview: {},
    previewSent: {},
    previewArrived: {},
    acks: {},
    assigned: {},
    trusted: 0,
    running: true,
    index,
  });
  const cells = new Map(targets.map((t) => [`${Math.floor(t.x)},${Math.floor(t.y)}`, t]));
  const seenLines = new WeakMap();
  const match = (x, y) => {
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1]) {
        const t = cells.get(`${Math.floor(x) + dx},${Math.floor(y) + dy}`);
        if (t && Math.abs(t.x - x) < 1 && Math.abs(t.y - y) < 1) return t;
      }
  };
  state.wire = (m, outgoing) => {
    if (!state.running || m.type !== 'ink-points') return;
    const times = outgoing ? state.previewSent : state.previewArrived;
    for (let i = 0; i < m.points.length; i += 2) {
      const sample = match(m.points[i], m.points[i + 1]);
      if (sample && times[sample.id] === undefined) times[sample.id] = stamp();
    }
  };
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!state.running || !e.buttons || !e.target.closest?.('.konvajs-content')) return;
      const r = stage.container().getBoundingClientRect();
      const inverse = stage.getAbsoluteTransform().copy().invert();
      for (const input of [...(e.getCoalescedEvents?.() ?? []), e]) {
        const p = inverse.point({ x: input.clientX - r.x, y: input.clientY - r.y });
        const t = match(p.x, p.y);
        if (t && t.source === index && state.started[t.id] === undefined) {
          state.started[t.id] = Math.min(stamp(), performance.timeOrigin + input.timeStamp);
          if (e.isTrusted) state.trusted++;
        }
      }
    },
    true,
  );
  function observe(layer, committed) {
    if (!state.running) return;
    const r = stage.container().getBoundingClientRect(),
      inverse = stage.getAbsoluteTransform().copy().invert();
    for (const node of layer.find('.canvas-object'))
      for (const line of node.find('Line')) {
        if (!line.isVisible()) continue;
        const points = line.points(),
          transform = line.getAbsoluteTransform();
        const signature = transform.getMatrix().join(',');
        const prior = seenLines.get(line);
        if (
          prior?.points === points &&
          prior.length === points.length &&
          prior.signature === signature
        )
          continue;
        seenLines.set(line, { points, length: points.length, signature });
        for (let i = 0; i < points.length; i += 2) {
          const p = transform.point({ x: points[i], y: points[i + 1] });
          if (p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height) continue;
          const w = inverse.point(p),
            t = match(w.x, w.y);
          if (t && state.drawn[t.id] === undefined) state.drawn[t.id] = stamp();
          if (committed && t && state.committed[t.id] === undefined)
            state.committed[t.id] = stamp();
          if (!committed && t && state.preview[t.id] === undefined) state.preview[t.id] = stamp();
        }
      }
  }
  baseLayer.on('draw.inkProbe', () => observe(baseLayer, true));
  previewLayer.on('draw.inkProbe', () => observe(previewLayer, false));
}
try {
  fixture = await productionFixture({
    port: 7643,
    deployment: 'compact',
    environment: {
      SYNC_PREVIEWS: '1',
      SYNC_PREVIEW_AUTH_CACHE: '1',
      SYNC_INK_PREVIEWS: '1',
      SYNC_DURABLE_BATCH_RATE: process.env.INK_BATCH_RATE ?? '2',
      AUTH_RATE_LIMIT: '500',
      LOG_LEVEL: 'warn',
    },
  });
  report.cpuLimit = fixture.hostLimits;
  process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
  process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
  browser = await chromium.launch({
    headless: true,
    downloadsPath: resolve('.tmp'),
    args: [
      ...browserArgs(),
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  for (let index = 0; index < rooms * drawers; index++) {
    const name =
      ['Alex', 'Jamie', 'Morgan', 'Sam'][index % drawers] +
      (rooms > 1 ? ' ' + (1 + Math.floor(index / drawers)) : '');
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(() => {
      const Native = window.WebSocket;
      window.inkTransport = [];
      window.WebSocket = class extends Native {
        constructor(...args) {
          super(...args);
          this.sentSamples = new Map();
          this.addEventListener('close', (e) =>
            window.inkTransport.push({ type: 'close', code: e.code, reason: e.reason }),
          );
          this.addEventListener('message', (e) => {
            if (typeof e.data === 'string') {
              const m = JSON.parse(e.data);
              if (m.type === 'error') window.inkTransport.push(m);
              window.inkProbe?.wire(m, false);
            } else {
              const b = new Uint8Array(e.data);
              if (b[0] === 2 && window.inkProbe) {
                const id = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(1);
                for (const k of this.sentSamples.get(id) ?? [])
                  window.inkProbe.acks[k] = performance.timeOrigin + performance.now();
                this.sentSamples.delete(id);
              }
            }
          });
        }
        send(value) {
          const b =
              value instanceof ArrayBuffer
                ? new Uint8Array(value)
                : ArrayBuffer.isView(value)
                  ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
                  : null,
            s = window.inkProbe;
          if (s?.running && typeof value === 'string' && value.startsWith('{"type":"ink-points"'))
            s.wire(JSON.parse(value), true);
          if (s?.running && b?.[0] === 1) {
            const id = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(1),
              keys = Object.keys(s.started).filter((k) => !s.assigned[k]);
            for (const k of keys) s.assigned[k] = id;
            this.sentSamples.set(id, keys);
          }
          return super.send(value);
        }
      };
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.errors.push(e.message));
    const email = `ink-latency-${Date.now()}-${index}@example.com`;
    const password = 'ink latency fixture password';
    const body = { email, password, displayName: name };
    let r;
    if (rooms > 1 || pipelinedInput) {
      // Use real registration cookies in each isolated browser. Skip a second
      // password hash per account in the multi-room setup.
      await page.goto(fixture.origin + '/signup');
      const registered = await page.evaluate(async (registration) => {
        const response = await fetch('/api/v1/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(registration),
        });
        return { status: response.status, payload: await response.json() };
      }, body);
      assert.equal(registered.status, 201);
      r = registered.payload;
    } else {
      const reg = await fixture.https('/api/v1/auth/register', { method: 'POST', body });
      assert.equal(reg.status, 201);
      r = reg.json();
      await page.goto(fixture.origin + '/signin');
      await page.getByLabel('Email address').fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await button(page, 'Sign in').click();
      await button(page, 'Create a new canvas').waitFor();
    }
    const input = pipelinedInput ? await context.newCDPSession(page) : undefined;
    users.push({ page, context, email, index, id: r.user.id, token: r.accessToken, name, input });
  }
  for (let room = 0; room < rooms; room++) {
    const people = users.slice(room * drawers, (room + 1) * drawers);
    const boardId = (await api('/boards', { title: 'Fresh ink doodle latency' }, people[0])).board
      .id;
    const seed = new Y.Doc();
    for (let i = 0; i < seedObjects; i++)
      addObject(seed, {
        id: 'background-' + i,
        type: 'rectangle',
        x: seedObjects === 200 ? (i % 20) * 40 : (i % 50) * 16,
        y: seedObjects === 200 ? Math.floor(i / 20) * 40 : Math.floor(i / 50) * 16,
        w: 25,
        h: 25,
      });
    await persistUpdate(fixture.db, boardId, Y.encodeStateAsUpdateV2(seed), 'fixture');
    seed.destroy();
    for (const u of people.slice(1))
      await api(`/boards/${boardId}/members`, { email: u.email, role: 'editor' }, people[0]);
    let game =
      mode === 'ordinary'
        ? { area: { x: 0, y: 0, w: 1000, h: 650 } }
        : (
            await api(
              `/boards/${boardId}/game-sessions`,
              {
                mode,
                duration: mode === 'pass-the-doodle' ? 10 : 600,
                turnsPerPlayer: 2,
                prompt: 'A dragon working at a candle shop',
              },
              people[0],
            )
          ).session;
    for (const u of mode === 'ordinary' ? [] : people.slice(1))
      game = (
        await api(
          `/game-sessions/${game.id}/actions`,
          { action: 'join', revision: game.revision, requestId: crypto.randomUUID() },
          u,
        )
      ).session;
    const strokes = mode === 'pass-the-doodle' ? 6 : (cycles + warmCycles) * drawers;
    const targets = Array.from({ length: strokes * pointsPerStroke }, (_, id) => {
      const turn = Math.floor(id / pointsPerStroke),
        i = id % pointsPerStroke;
      return {
        id,
        source: room * drawers + (turn % drawers),
        turn,
        x:
          game.area.x +
          (mode === 'pass-the-doodle'
            ? 100 + i * 30
            : 50 +
              (turn % drawers) * (drawers === 4 ? 210 : pointsPerStroke > 18 ? 250 : 300) +
              i * Math.min(8, (drawers === 4 ? 185 : 215) / (pointsPerStroke - 1))),
        y:
          game.area.y +
          (mode === 'pass-the-doodle'
            ? 140 + turn * 60 + (i % 2) * 20
            : 75 +
              Math.floor(turn / drawers) * Math.min(30, 460 / (cycles + warmCycles)) +
              (i % 2) * 8),
      };
    });
    for (const u of people) {
      await u.page.goto(
        `${fixture.origin}/board/${boardId}${mode === 'ordinary' ? '' : '?panel=play&session=' + game.id}`,
      );
      await expect(u.page.locator('.sync-status')).toContainText('All changes synced');
      u.clock = await clock(u.page);
      await u.page.evaluate(probe, { targets, index: u.index });
    }
    groups.push({ room, people, boardId, game, targets, strokes });
  }
  report.clocksBefore = users.map((u) => u.clock);
  report.maximumGeneratorLatenessMs = 0;
  if (mode !== 'ordinary')
    for (const g of groups) await button(g.people[0].page, 'Start round').click();
  if (mode !== 'pass-the-doodle')
    for (const u of users) {
      await expect(u.page.getByRole('dialog')).toHaveCount(0);
      await button(u.page, 'Pen').click();
      await expect(u.page.locator('.brush-menu')).toBeVisible();
      await button(u.page, 'Pen').click();
      await expect(u.page.locator('.brush-menu')).toHaveCount(0);
      if (mode === 'ordinary') await button(u.page, 'Fit to content').click();
    }
  await sampleResources();
  report.setupElapsedMs = performance.now() - setupStarted;
  resourceTimer = setInterval(
    () => void sampleResources().catch((e) => report.errors.push(e.message)),
    2000,
  );
  if (process.env.INK_REACTIONS === '1') {
    report.reactionWrites = 0;
    reactionTimer = setInterval(() => {
      if (reactionWork) return;
      reactionWork = Promise.all(
        groups.map(async (g) => {
          const response = await fixture.https(
            `/api/v1/boards/${g.boardId}/objects/background-0/reactions/heart`,
            {
              method: g.reacting ? 'DELETE' : 'PUT',
              headers: { Authorization: 'Bearer ' + g.people[0].token },
              ...(!g.reacting ? { body: { x: 0.9, y: 0.1 } } : {}),
            },
          );
          assert.equal(response.status, g.reacting ? 204 : 200);
          g.reacting = !g.reacting;
          report.reactionWrites++;
        }),
      )
        .catch((e) => report.errors.push(e.message))
        .finally(() => {
          reactionWork = undefined;
        });
    }, 2000);
  }
  async function drawTurn({ people, targets, strokes }, turn) {
    const u = people[turn % drawers],
      p = u.page;
    if (mode === 'pass-the-doodle')
      await expect(p.locator('.round-permission')).toContainText('Your turn', { timeout: 16000 });
    await expect(p.getByRole('dialog')).toHaveCount(0);
    const list = targets.filter((t) => t.turn === turn),
      a = await point(p, list[0].x - 15, list[0].y),
      axis = await point(p, list[0].x + 85, list[0].y + 100);
    const sendMouse = (type, x, y, buttons) =>
      u.input.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        buttons,
        button: type === 'mouseMoved' ? 'none' : 'left',
        clickCount: type === 'mouseMoved' ? 0 : 1,
      });
    if (u.input) {
      await sendMouse('mouseMoved', a.x, a.y, 0);
      await sendMouse('mousePressed', a.x, a.y, 1);
    } else {
      await p.mouse.move(a.x, a.y);
      await p.mouse.down();
    }
    const began = performance.now();
    const inFlightInput = [];
    let x = a.x,
      y = a.y;
    for (const [i, t] of list.entries()) {
      const interval = sampleInterval;
      const due = began + interval + i * interval;
      await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now())));
      const late = Math.max(0, performance.now() - due);
      generatorLateness.push(late);
      report.maximumGeneratorLatenessMs = Math.max(report.maximumGeneratorLatenessMs, late);
      t.plannedTime = performance.timeOrigin + due;
      x = a.x + ((axis.x - a.x) * (t.x - list[0].x + 15)) / 100;
      y = a.y + ((axis.y - a.y) * (t.y - list[0].y)) / 100;
      if (u.input) {
        // Send on the independent input clock. Bound CDP's pending queue
        // and verify every actual trusted pointer event's timestamp below.
        inFlightInput.push(
          sendMouse('mouseMoved', x, y, 1).catch((e) => report.errors.push(e.message)),
        );
        if (inFlightInput.length >= 4) await inFlightInput.shift();
      } else await p.mouse.move(x, y);
    }
    if (u.input) {
      await Promise.all(inFlightInput);
      await sendMouse('mouseReleased', x, y, 0);
    } else await p.mouse.up();
    await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 12000 });
    report.turns.push({ turn: turn + 1, player: u.name, samples: list.length });
    console.log(`INK stroke ${turn + 1}/${strokes} ${u.name}: ${list.length} native samples`);
  }
  const runCycles = (from, to) =>
    Promise.all(
      groups.flatMap((g) =>
        g.people.map(async (_, index) => {
          for (let cycle = from; cycle < to; cycle++) await drawTurn(g, cycle * drawers + index);
        }),
      ),
    );
  let steadyStart = resources[0].at;
  if (mode === 'pass-the-doodle') {
    for (let turn = 0; turn < 6; turn++) await drawTurn(groups[0], turn);
  } else {
    if (warmCycles) {
      await runCycles(0, warmCycles);
      await sampleResources();
      steadyStart = resources.at(-1).at;
    }
    await runCycles(warmCycles, cycles + warmCycles);
  }
  clearInterval(reactionTimer);
  await reactionWork;
  if (mode === 'draw-together')
    for (const { game: initial, people } of groups) {
      const game = (await api('/game-sessions/' + initial.id, undefined, people[0])).session;
      await api(
        '/game-sessions/' + game.id + '/actions',
        {
          action: 'end',
          revision: game.revision,
          requestId: crypto.randomUUID(),
        },
        people[0],
      );
    }
  if (mode !== 'ordinary')
    for (const u of users)
      await expect(u.page.getByLabel('Saved round result')).toBeVisible({ timeout: 30000 });
  clearInterval(resourceTimer);
  await sampleResources();
  report.resources = resources;
  const steady = resources.filter((s) => s.at >= steadyStart);
  report.averageCpuCores =
    (steady.at(-1).cpu - steady[0].cpu) / ((steady.at(-1).at - steady[0].at) / 1000);
  report.steadySeconds = (steady.at(-1).at - steady[0].at) / 1000;
  report.peakRssMiB = Math.max(...resources.map((r) => r.rss)) / 1024 ** 2;
  report.osPeakRssMiB = Math.max(...resources.map((r) => r.peakRss)) / 1024 ** 2;
  for (const seconds of [10, 60]) {
    const windows = steady.flatMap((end, i) => {
      const begin = steady.slice(0, i).findLast((s) => end.at - s.at >= seconds * 1000);
      return begin ? [((end.cpu - begin.cpu) * 1000) / (end.at - begin.at)] : [];
    });
    report[`peak${seconds}sCpuCores`] = windows.length ? Math.max(...windows) : null;
  }
  await new Promise((r) => setTimeout(r, 2000));
  const data = [];
  for (const u of users) {
    data.push(
      await u.page.evaluate(() => ({ probe: window.inkProbe, transport: window.inkTransport })),
    );
    u.after = await clock(u.page);
  }
  const observations = [],
    acks = [];
  for (const g of groups)
    for (const t of g.targets) {
      const start = data[t.source].probe.started[t.id],
        ack = data[t.source].probe.acks[t.id];
      acks.push({
        warmup: t.turn < warmCycles * drawers,
        ms: start === undefined || ack === undefined ? 20000 : ack - start,
      });
      for (const { index: receiver } of g.people)
        if (receiver !== t.source) {
          const draw = data[receiver].probe.drawn[t.id];
          observations.push({
            sample: t.id,
            warmup: t.turn < warmCycles * drawers,
            source: t.source,
            receiver,
            status:
              start === undefined
                ? 'missing-input'
                : draw === undefined
                  ? 'missing-draw'
                  : 'rendered',
            latencyMs:
              start === undefined || draw === undefined
                ? 20000
                : draw + users[receiver].clock.offsetMs - start - users[t.source].clock.offsetMs,
          });
        }
    }
  report.clockUncertaintyMs = Math.max(
    ...users.flatMap((u) => [u.clock.roundTripMs / 2, u.after.roundTripMs / 2]),
  );
  report.clockDriftMs = Math.max(
    ...users.map((u) => Math.abs(u.after.offsetMs - u.clock.offsetMs)),
  );
  const scored = observations.filter((o) => !o.warmup);
  if (warmCycles) {
    report.fullSessionLatency = percentiles(observations.map((o) => o.latencyMs));
    report.initialLatency = percentiles(
      observations.filter((o) => o.warmup).map((o) => o.latencyMs),
    );
    report.initialDurationMs = steadyStart - resources[0].at;
  }
  report.latency = percentiles(scored.map((o) => o.latencyMs));
  report.receiverLatency = users.map((u) =>
    percentiles(scored.filter((o) => o.receiver === u.index).map((o) => o.latencyMs)),
  );
  report.worstReceiverP95Ms = Math.max(...report.receiverLatency.map((p) => p.p95Ms));
  report.missingCommittedPoints = observations.filter(
    (o) => data[o.receiver].probe.committed[o.sample] === undefined,
  ).length;
  report.durableAck = percentiles(acks.filter((a) => !a.warmup).map((a) => a.ms));
  report.observations = observations;
  report.missing = observations.filter((o) => o.status !== 'rendered').length;
  report.missingAcks = acks.filter((a) => a.ms === 20000).length;
  report.trustedInputs = data.map((d) => d.probe.trusted);
  report.transport = data.map((d) => d.transport);
  report.generatorLateness = percentiles(generatorLateness);
  report.actualInputLateness = percentiles(
    groups.flatMap((g) =>
      g.targets.map((t) => {
        const start = data[t.source].probe.started[t.id];
        return start === undefined
          ? 20000
          : Math.max(0, start + users[t.source].clock.offsetMs - t.plannedTime);
      }),
    ),
  );
  report.generatorValid =
    report.generatorLateness.p95Ms < sampleInterval &&
    report.maximumGeneratorLatenessMs < 1000 &&
    (!pipelinedInput ||
      (report.actualInputLateness.p95Ms < sampleInterval &&
        report.actualInputLateness.maxMs < 1000));
  report.previewObservations = observations.filter(
    (o) => data[o.receiver].probe.preview[o.sample] !== undefined,
  ).length;
  report.previewWire = {
    sent: data.reduce((sum, u) => sum + Object.keys(u.probe.previewSent).length, 0),
    received: data.reduce((sum, u) => sum + Object.keys(u.probe.previewArrived).length, 0),
  };
  const traced = observations.flatMap(({ sample, source, receiver }) => {
    const a = data[source].probe,
      b = data[receiver].probe;
    const sent = a.previewSent[sample],
      arrived = b.previewArrived[sample];
    if (sent === undefined || arrived === undefined || b.preview[sample] === undefined) return [];
    return [
      {
        capture: sent - a.started[sample],
        relay: arrived + users[receiver].clock.offsetMs - sent - users[source].clock.offsetMs,
        paint: b.preview[sample] - arrived,
      },
    ];
  });
  report.previewStages = Object.fromEntries(
    ['capture', 'relay', 'paint'].map((stage) => [stage, percentiles(traced.map((t) => t[stage]))]),
  );
  assert.deepEqual(report.errors, []);
  assert.equal(report.missing, 0);
  assert.equal(report.missingAcks, 0);
  assert.equal(
    report.trustedInputs.reduce((a, b) => a + b, 0),
    groups.reduce((n, g) => n + g.targets.length, 0),
  );
  for (const events of report.transport) assert.deepEqual(events, []);
  report.durablePenStrokes = 0;
  for (const { boardId, strokes } of groups) {
    const saved = await loadBoardDocument(fixture.db, boardId);
    try {
      const count = readObjects(saved).filter((o) => o.type === 'pen').length;
      report.durablePenStrokes += count;
      assert.equal(count, strokes);
    } finally {
      saved.destroy();
    }
  }
  report.passed = true;
  console.log(
    JSON.stringify(
      {
        latency: report.latency,
        durableAck: report.durableAck,
        clockUncertaintyMs: report.clockUncertaintyMs,
        missing: report.missing,
      },
      null,
      2,
    ),
  );
} catch (e) {
  report.failure = e.stack;
  throw e;
} finally {
  clearInterval(resourceTimer);
  clearInterval(reactionTimer);
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await fixture?.close();
}
