import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import * as Y from 'yjs';
import { addObject } from '@syncteam/shared';
import { persistUpdate } from '../apps/sync/src/persistence.ts';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
const out = resolve(process.env.RENDER_OUTPUT_DIR ?? '.cache/rendering-verification');
if (!out.startsWith(resolve('.') + '\\') && !out.startsWith(resolve('.') + '/'))
  throw new Error('Rendering artifacts must stay in the workspace');
await mkdir(out, { recursive: true });
const fixture = await productionFixture({ port: Number(process.env.PRODUCTION_TEST_PORT ?? 6243) });
process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
const browser = await chromium.launch({
    headless: true,
    downloadsPath: resolve('.tmp'),
    args: [
      ...browserArgs(),
      ...(process.platform === 'win32' && process.env.RENDER_SOFTWARE !== '1'
        ? ['--use-angle=d3d11']
        : []),
    ],
  }),
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
  page = await context.newPage(),
  errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const result = {
  startedAt: new Date().toISOString(),
  scope:
    'Headless Chromium on this Windows workstation. 120 real input events targeted at 60 Hz; overloaded processing can overrun two seconds, so actual duration and input count are reported. Measures Konva scene draws, not idle animation frames or physical display scanout. Rectangle/text workload, not all complex shapes.',
  boards: [],
  errors,
  passed: false,
};
const inputHz = Number(process.env.RENDER_INPUT_HZ ?? 60);
if (!Number.isFinite(inputHz) || inputHz < 30 || inputHz > 240)
  throw new Error('RENDER_INPUT_HZ must be between 30 and 240');
result.inputHz = inputHz;
result.scope = `Headless Chromium on this Windows workstation. Native input targets ${inputHz} Hz; overloaded processing can overrun its planned duration. Actual duration, received input and Konva scene draws are reported. No idle animation-frame counter or physical display scanout. Rectangle/text workload, not all complex shapes.`;
const browserSession = await browser.newBrowserCDPSession();
const system = await browserSession.send('SystemInfo.getInfo');
result.graphics = {
  devices: system.gpu.devices,
  featureStatus: system.gpu.featureStatus,
  renderer: system.gpu.auxAttributes.glRenderer,
};
await browserSession.detach();
const button = (name) => page.getByRole('button', { name, exact: true });
const stats = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length
    ? {
        count: s.length,
        mean: s.reduce((a, b) => a + b, 0) / s.length,
        p50: s[Math.ceil(s.length * 0.5) - 1],
        p95: s[Math.ceil(s.length * 0.95) - 1],
        max: s.at(-1),
      }
    : null;
};
async function measure(kind) {
  const input = await context.newCDPSession(page);
  const profiler = process.env.RENDER_PROFILE === '1' ? input : undefined;
  if (profiler) {
    await profiler.send('Profiler.enable');
    await profiler.send('Profiler.start');
  }
  await page.evaluate(() => {
    const stage = window.Konva.stages[0],
      layer = stage.getLayers()[0];
    window.renderProbe = {
      started: performance.now(),
      lastInput: 0,
      draws: [],
      inputs: [],
      inputToDraw: [],
      scales: [],
      cachedDraws: 0,
      wheelDelta: 0,
      wheelPositive: false,
      wheelNegative: false,
    };
    window.renderInput = (event) => {
      const p = window.renderProbe;
      p.lastInput = performance.now();
      p.inputs.push(p.lastInput);
      if (event.type === 'wheel') {
        p.wheelDelta += event.deltaY;
        p.wheelPositive ||= event.deltaY > 0;
        p.wheelNegative ||= event.deltaY < 0;
      }
    };
    window.addEventListener('pointermove', window.renderInput, true);
    window.addEventListener('wheel', window.renderInput, true);
    layer.on('draw.renderProbe', () => {
      const p = window.renderProbe,
        now = performance.now();
      p.draws.push(now);
      p.scales.push(stage.scaleX());
      if (stage.findOne('.canvas-content')?.isCached()) p.cachedDraws++;
      if (p.lastInput) {
        p.inputToDraw.push(now - p.lastInput);
        p.lastInput = 0;
      }
    });
  });
  const preparationStarted = performance.now();
  if (kind === 'pan') await page.keyboard.down('Space');
  else await page.keyboard.down('Control');
  await page.mouse.move(650, 500);
  if (kind === 'pan') await page.mouse.down();
  else await page.mouse.wheel(0, -0.001);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const preparationMs = performance.now() - preparationStarted;
  await page.evaluate(() => {
    const p = window.renderProbe;
    p.started = performance.now();
    p.lastInput = 0;
    p.draws = [];
    p.inputs = [];
    p.inputToDraw = [];
    p.scales = [];
    p.cachedDraws = 0;
    p.wheelDelta = 0;
    p.wheelPositive = false;
    p.wheelNegative = false;
  });
  const start = performance.now();
  const eventCount = Number(process.env.RENDER_EVENTS ?? 120);
  const pending = [],
    inputErrors = [];
  for (let i = 0; i < eventCount; i++) {
    await pause(Math.max(0, start + (i * 1000) / inputHz - performance.now()));
    const tick = (i * 60) / inputHz;
    pending.push(
      input
        .send(
          'Input.dispatchMouseEvent',
          kind === 'pan'
            ? {
                type: 'mouseMoved',
                x: 650 + 80 * Math.sin(tick / 15),
                y: 500 + 50 * Math.cos(tick / 15),
                button: 'left',
                buttons: 1,
                timestamp: Date.now() / 1000,
              }
            : {
                type: 'mouseWheel',
                x: 650,
                y: 500,
                deltaX: 0,
                deltaY: ((i < eventCount / 2 ? -3 : 3) * 60) / inputHz,
                modifiers: 2,
                timestamp: Date.now() / 1000,
              },
        )
        .catch((error) => inputErrors.push(error.message)),
    );
  }
  const emissionMs = performance.now() - start;
  await Promise.all(pending);
  expect(inputErrors).toEqual([]);
  if (kind === 'zoom')
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const p = window.renderProbe;
            return p.wheelPositive && p.wheelNegative && Math.abs(p.wheelDelta) < 0.00001;
          }),
        { timeout: 60000, intervals: [20] },
      )
      .toBe(true);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const probe = await page.evaluate(() => {
    const p = window.renderProbe;
    window.removeEventListener('pointermove', window.renderInput, true);
    window.removeEventListener('wheel', window.renderInput, true);
    window.Konva.stages[0].getLayers()[0].off('draw.renderProbe');
    return {
      ...p,
      ended: performance.now(),
      mountedObjects: window.Konva.stages[0].find('.canvas-object').length,
    };
  });
  const exitStarted = performance.now();
  if (kind === 'pan') {
    await page.mouse.up();
    await page.keyboard.up('Space');
  } else {
    await page.keyboard.up('Control');
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.querySelector('.canvas-shell')?.dataset.cameraActive === 'true',
          ),
        { timeout: 30000, intervals: [20] },
      )
      .toBe(false);
  }
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const gestureExitMs = performance.now() - exitStarted;
  const intervals = probe.draws.slice(1).map((t, i) => t - probe.draws[i]);
  if (profiler) {
    const { profile } = await profiler.send('Profiler.stop');
    await writeFile(
      resolve(out, `${probe.mountedObjects}-${kind}.cpuprofile`),
      JSON.stringify(profile),
    );
  }
  await input.detach();
  return {
    kind,
    preparationMs,
    gestureExitMs,
    emissionMs,
    requestedInputEvents: eventCount,
    actualInputEvents: probe.inputs.length,
    elapsedMs: probe.ended - probe.started,
    draws: probe.draws.length,
    cachedDraws: probe.cachedDraws,
    minimumScale: Math.min(...probe.scales),
    maximumScale: Math.max(...probe.scales),
    activeSceneDrawsPerSecond: probe.draws.length / ((probe.ended - probe.started) / 1000),
    drawIntervalMs: stats(intervals),
    inputToSceneDrawMs: stats(probe.inputToDraw),
    mountedObjects: probe.mountedObjects,
  };
}
try {
  if (process.platform === 'win32' && process.env.RENDER_SOFTWARE !== '1')
    expect(result.graphics.featureStatus['2d_canvas']).toBe('enabled');
  await page.goto(fixture.origin + '/signup');
  await page.getByLabel('Your name').fill('Rendering fixture');
  await page.getByLabel('Email address').fill(`render-${Date.now()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('rendering fixture password');
  await button('Create your account').click();
  await expect(button('Create a new canvas')).toBeVisible();
  for (const count of (process.env.RENDER_OBJECT_COUNTS ?? '2000,10000').split(',').map(Number)) {
    const doc = new Y.Doc();
    doc.transact(() => {
      for (let i = 0; i < count; i++)
        addObject(doc, {
          id: `render-${count}-${i}`,
          type: 'rectangle',
          x: (i % 100) * 24,
          y: Math.floor(i / 100) * 18,
          w: 22,
          h: 16,
          text: `N${i}`,
          fontSize: 10,
          fill: i % 2 ? '#ece7ff' : '#e3f2ee',
        });
    });
    // Seed only the brand-new, unowned board before its creation response reaches
    // the browser. No alternate writer bypasses an active coordinator.
    await page.route('**/api/v1/boards', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const headers = Object.fromEntries(
        Object.entries(route.request().headers()).filter(([k]) =>
          ['authorization', 'cookie'].includes(k),
        ),
      );
      const response = await fixture.https('/api/v1/boards', {
        method: 'POST',
        body: route.request().postDataJSON(),
        headers,
      });
      expect(response.status).toBe(201);
      await persistUpdate(
        fixture.db,
        response.json().board.id,
        Y.encodeStateAsUpdateV2(doc),
        'render-fixture-seed',
      );
      await route.fulfill({ status: 201, contentType: 'application/json', body: response.body });
    });
    const started = performance.now();
    await button('Create a new canvas').click();
    await expect(page.locator('.sync-status')).toContainText('All changes synced', {
      timeout: 120000,
    });
    await expect(page.locator('.canvas-shell')).toHaveAttribute(
      'data-object-count',
      String(count),
      {
        timeout: 30000,
      },
    );
    await page.unroute('**/api/v1/boards');
    doc.destroy();
    await button('Fit to content').click();
    await pause(1000);
    const board = {
      objects: count,
      initialReadyMs: performance.now() - started,
      pan: await measure('pan'),
    };
    await button('Fit to content').click();
    await pause(300);
    board.zoom = await measure('zoom');
    result.boards.push(board);
    console.log(JSON.stringify(board));
    await page.goto(fixture.origin + '/dashboard');
    await expect(button('Create a new canvas')).toBeVisible();
  }
  expect(errors).toEqual([]);
  result.passed = true;
} catch (error) {
  result.failure = error.stack;
  console.error(error.stack);
  process.exitCode = 1;
  await page.screenshot({ path: resolve(out, 'failure.png') }).catch(() => {});
} finally {
  result.finishedAt = new Date().toISOString();
  await writeFile(resolve(out, 'results.json'), JSON.stringify(result, null, 2));
  await browser.close();
  await fixture.close();
}
