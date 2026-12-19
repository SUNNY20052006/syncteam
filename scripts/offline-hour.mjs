import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
const out = resolve(process.env.OFFLINE_SOAK_DIR ?? '.cache/offline-hour');
if (!out.startsWith(resolve('.') + sep))
  throw new Error('Soak outputs must remain in the workspace');
await mkdir(out, { recursive: true });
const duration = Number(process.env.OFFLINE_SOAK_DURATION_MS ?? 3600000),
  operations = Number(process.env.OFFLINE_SOAK_OPERATIONS ?? 5000);
const record = {
  startedAt: new Date().toISOString(),
  requestedDurationMs: duration,
  requestedOperations: operations,
  completedOperations: 0,
  errors: [],
  checkpoints: [],
  passed: false,
};
const save = () => writeFile(resolve(out, 'results.json'), JSON.stringify(record, null, 2));
let fixture, sourceContext, browser;
const pages = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function synced(page) {
  await expect(page.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 30000,
  });
}
async function objects(page) {
  await button(page, 'Export canvas').click();
  const pending = page.waitForEvent('download');
  await button(page, 'JSON · local backup').click();
  return JSON.parse(await readFile(await (await pending).path(), 'utf8')).objects;
}
async function register(page, name) {
  await page.goto(fixture.origin + '/signup');
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email address').fill(`soak-${name}-${Date.now()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('offline browser fixture password');
  await button(page, 'Create your account').click();
  await expect(button(page, 'Create a new canvas')).toBeVisible();
}
async function center(page, id) {
  return page.evaluate((id) => {
    const stage = window.Konva.stages[0],
      node = stage.findOne(`#${id}`),
      rect = node.findOne('Rect'),
      p = node.getAbsoluteTransform().point({ x: rect.width() / 2, y: rect.height() / 2 }),
      box = stage.container().getBoundingClientRect();
    return { x: p.x + box.x, y: p.y + box.y };
  }, id);
}
async function move(page, id, dx) {
  const p = await center(page, id);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + dx, p.y, { steps: 1 });
  await page.mouse.up();
}
const sorted = (data) =>
  data
    .map((o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b))))
    .sort((a, b) => a.id.localeCompare(b.id));
try {
  fixture = await productionFixture({ port: 5943 });
  Object.assign(process.env, {
    BROWSER_TEST_HOST: fixture.env.BROWSER_TEST_HOST,
    BROWSER_TEST_SPKI: fixture.env.BROWSER_TEST_SPKI,
  });
  sourceContext = await chromium.launchPersistentContext(resolve(out, 'profile'), {
    headless: true,
    downloadsPath: resolve('.tmp'),
    viewport: { width: 1440, height: 1000 },
    permissions: ['clipboard-read', 'clipboard-write'],
    args: browserArgs(),
  });
  await sourceContext.clearCookies();
  const source = sourceContext.pages()[0] ?? (await sourceContext.newPage());
  pages.push(source);
  browser = await chromium.launch({
    headless: true,
    downloadsPath: resolve('.tmp'),
    args: browserArgs(),
  });
  for (let i = 0; i < 2; i++)
    pages.push(
      await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage(),
    );
  for (const page of pages) page.on('pageerror', (error) => record.errors.push(error.message));
  for (let i = 0; i < 3; i++) await register(pages[i], `User${i}`);
  await button(source, 'Create a new canvas').click();
  await synced(source);
  const board = source.url();
  await button(source, 'Rectangle').click();
  await source.mouse.move(380, 300);
  await source.mouse.down();
  await source.mouse.move(520, 390, { steps: 8 });
  await source.mouse.up();
  await button(source, 'Select').click();
  await synced(source);
  const initial = (await objects(source))[0];
  record.objectId = initial.id;
  await button(source, 'Share canvas').click();
  await button(source, 'Copy link').click();
  const link = await source.getByLabel('Shareable invite link').inputValue();
  await button(source, 'Close dialog').click();
  for (const page of pages.slice(1)) {
    await page.goto(link);
    await synced(page);
  }
  await source.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await sourceContext.setOffline(true);
  await source.reload();
  await expect(source.locator('.sync-status')).toContainText('Offline', { timeout: 15000 });
  await expect(source.locator('.canvas-shell')).toHaveAttribute('data-object-count', '1');
  const start = performance.now();
  record.offlineStartedAt = new Date().toISOString();
  await save();
  for (let i = 0; i < operations; i++) {
    const due = start + (duration * i) / Math.max(1, operations - 1);
    await pause(Math.max(0, due - performance.now()));
    await move(source, initial.id, i % 2 === 0 ? 4 : -4);
    record.completedOperations = i + 1;
    if ((i + 1) % 500 === 0 && i + 1 < operations) {
      await source.reload();
      await expect(source.locator('.sync-status')).toContainText('Offline', { timeout: 15000 });
      await expect(source.locator('.canvas-shell')).toHaveAttribute('data-object-count', '1');
      const peer = pages[1];
      await button(peer, 'Ellipse').click();
      const x = 650 + (Math.floor(i / 500) % 3) * 80,
        y = 420 + (Math.floor(i / 1500) % 3) * 70;
      await peer.mouse.move(x, y);
      await peer.mouse.down();
      await peer.mouse.move(x + 45, y + 35, { steps: 4 });
      await peer.mouse.up();
      await button(peer, 'Select').click();
      await synced(peer);
      record.checkpoints.push({
        operations: i + 1,
        elapsedMs: performance.now() - start,
        offlineReloadPassed: true,
      });
    }
    if ((i + 1) % 250 === 0) {
      await save();
      console.log(
        `Offline soak: ${i + 1}/${operations} operations, ${((performance.now() - start) / 60000).toFixed(1)} minutes elapsed`,
      );
    }
  }
  await move(source, initial.id, 13);
  const local = await objects(source);
  record.offlineElapsedMs = performance.now() - start;
  record.localObjectsBeforeReconnect = local.length;
  const expected = await center(source, initial.id);
  const reconnect = performance.now();
  await sourceContext.setOffline(false);
  for (const page of pages.slice(1))
    await expect
      .poll(
        async () => {
          const p = await center(page, initial.id);
          return Math.round(p.x);
        },
        { timeout: 30000, intervals: [20, 30, 50] },
      )
      .toBe(Math.round(expected.x));
  await Promise.all(
    pages
      .slice(1)
      .map((page) =>
        page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        ),
      ),
  );
  record.reconnectToRemoteDrawMs = performance.now() - reconnect;
  await Promise.all(pages.map(synced));
  const docs = await Promise.all(pages.map(objects));
  expect(sorted(docs[1])).toEqual(sorted(docs[0]));
  expect(sorted(docs[2])).toEqual(sorted(docs[0]));
  for (const page of pages) {
    await page.reload();
    await synced(page);
  }
  const reloaded = await Promise.all(pages.map(objects));
  for (const data of reloaded) expect(sorted(data)).toEqual(sorted(docs[0]));
  record.finalObjectCount = docs[0].length;
  record.fullHourEstablished = record.offlineElapsedMs >= 3600000 && operations >= 5000;
  record.passed = record.errors.length === 0;
  record.finishedAt = new Date().toISOString();
  await save();
  console.log(
    JSON.stringify({
      passed: record.passed,
      fullHourEstablished: record.fullHourEstablished,
      operations,
      offlineElapsedMs: record.offlineElapsedMs,
      reconnectToRemoteDrawMs: record.reconnectToRemoteDrawMs,
    }),
  );
} catch (error) {
  record.failure = String(error.stack ?? error);
  await save();
  process.exitCode = 1;
  console.error(error.message);
} finally {
  await sourceContext?.close();
  await browser?.close();
  await fixture?.close();
}
