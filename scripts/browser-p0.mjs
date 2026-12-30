import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const dir = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/p0-verification');
await mkdir(dir, { recursive: true });
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const results = [],
  errors = [];
const [owner, member] = await Promise.all(
  [0, 1].map(() =>
    browser.newContext({
      viewport: { width: 1440, height: 1000 },
      permissions: ['clipboard-read', 'clipboard-write'],
      hasTouch: true,
    }),
  ),
);
const [page, peer] = await Promise.all([owner.newPage(), member.newPage()]);
for (const p of [page, peer]) {
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errors.push(e.message));
}
const btn = (name, p = page) => p.getByRole('button', { name, exact: true });
async function signup(p, name) {
  await p.goto(`${base}/signup`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Email address').fill(`p0-${name}-${Date.now()}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('p0 verification passphrase');
  await btn('Create your account', p).click();
  await expect(btn('Create a new canvas', p)).toBeVisible();
}
async function file(format, p = page) {
  await btn('Export canvas', p).click();
  const waiting = p.waitForEvent('download');
  await btn(format === 'svg' ? 'SVG · entire canvas' : 'JSON · local backup', p).click();
  return readFile(await (await waiting).path(), 'utf8');
}
const objects = async (p = page) => JSON.parse(await file('json', p)).objects;
const sync = async (p = page) =>
  expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 25000 });
async function drag(p, x, y, endX, endY) {
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(endX, endY, { steps: 10 });
  await p.mouse.up();
}
async function tool(name, p = page) {
  if (['Arrow', 'Line'].includes(name)) {
    await btn('Flowchart shapes', p).click();
    await p.locator('.shape-library').getByRole('button', { name, exact: true }).click();
  } else await btn(name, p).click();
}
const rendered = (p) =>
  p.evaluate(() =>
    window.Konva.stages[0]
      .find('Group')
      .map((n) => n.id())
      .filter(Boolean),
  );
const count = async (p, n) =>
  expect(p.locator('.canvas-shell')).toHaveAttribute('data-object-count', String(n), {
    timeout: 15000,
  });
const arrowCenter = (p, id) =>
  p.evaluate((id) => {
    const stage = window.Konva.stages[0],
      group = stage.findOne(`#${id}`),
      points = group.getChildren()[0].points();
    const center = group.getAbsoluteTransform().point({ x: points[2] / 2, y: points[3] / 2 });
    const box = stage.container().getBoundingClientRect();
    return { x: center.x + box.x, y: center.y + box.y };
  }, id);
const handle = (name) =>
  page.evaluate((name) => {
    const stage = window.Konva.stages[0],
      point = stage.findOne('Transformer').findOne(`.${name}`).getAbsolutePosition();
    const box = stage.container().getBoundingClientRect();
    return { x: point.x + box.x, y: point.y + box.y };
  }, name);
async function step(name, fn) {
  try {
    const evidence = await fn();
    results.push({ name, passed: true, evidence });
    console.log(`PASS ${name}`);
  } catch (e) {
    results.push({ name, passed: false, error: e.message });
    throw e;
  }
}
let arrowId, boardUrl;
try {
  await Promise.all([signup(page, 'P0Owner'), signup(peer, 'P0Member')]);
  await btn('Create a new canvas').click();
  await sync();
  boardUrl = page.url();
  await btn('Share canvas').click();
  await btn('Copy link').click();
  const link = await page.getByLabel('Shareable invite link').inputValue();
  await btn('Close dialog').click();
  await peer.goto(link);
  await sync(peer);

  await step(
    'Standalone backwards arrow renders its head, transforms, exports, syncs and reloads',
    async () => {
      await tool('Arrow');
      await drag(page, 730, 535, 470, 475);
      await sync();
      await count(peer, 1);
      const [arrow] = await objects();
      arrowId = arrow.id;
      expect(arrow).toMatchObject({ type: 'arrow', w: -260, h: -60 });
      const actual = await page.evaluate((id) => {
        const node = window.Konva.stages[0].findOne(`#${id}`).getChildren()[0];
        return { kind: node.getClassName(), head: node.pointerAtEnding() };
      }, arrowId);
      expect(actual).toEqual({ kind: 'Arrow', head: true });
      const svg = await file('svg');
      expect(svg.match(/<path /g)).toHaveLength(2);
      await writeFile(resolve(dir, 'standalone-arrow.svg'), svg);
      await drag(page, 600, 505, 630, 520);
      await sync();
      const moved = (await objects())[0];
      expect(moved.x).toBeCloseTo(arrow.x + 30);
      expect(moved.y).toBeCloseTo(arrow.y + 15);
      const corner = await handle('bottom-right');
      await drag(page, corner.x, corner.y, corner.x + 45, corner.y + 34);
      const resized = (await objects())[0];
      expect(resized.w).toBeLessThan(-290);
      expect(resized.h).toBeLessThan(-66);
      expect(resized.h / moved.h).toBeCloseTo(resized.w / moved.w);
      const rotater = await handle('rotater');
      await drag(page, rotater.x, rotater.y, rotater.x + 70, rotater.y + 9);
      const transformed = (await objects())[0];
      expect(Math.abs(transformed.h - resized.h)).toBeGreaterThan(20);
      await sync();
      await page.reload();
      await sync();
      expect((await objects())[0]).toMatchObject({
        id: arrowId,
        x: transformed.x,
        y: transformed.y,
        w: transformed.w,
        h: transformed.h,
      });
      expect((await objects(peer))[0]).toMatchObject({
        id: arrowId,
        x: transformed.x,
        y: transformed.y,
        w: transformed.w,
        h: transformed.h,
      });
    },
  );
  await step(
    'Offscreen shapes, lines, free and attached arrows, and selected objects unmount during pan',
    async () => {
      await tool('Rectangle');
      await drag(page, 390, 280, 550, 360);
      await tool('Rectangle');
      await drag(page, 735, 300, 885, 390);
      await tool('Line');
      await drag(page, 470, 600, 680, 630);
      await tool('Arrow');
      await drag(page, 480, 325, 800, 345);
      await sync();
      await count(page, 5);
      const ids = (await objects()).map((o) => o.id);
      await expect.poll(() => rendered(page)).toEqual(ids);
      await tool('Select');
      await page.keyboard.press('Control+a');
      await tool('Pan');
      await drag(page, 1130, 730, 140, 730);
      await expect.poll(() => rendered(page)).toEqual([]);
      await count(page, 5);
      await btn('Fit to content').click();
      await expect.poll(() => rendered(page)).toEqual(ids);
    },
  );
  await step(
    'Touch pinch zooms around its midpoint without drawing and single-finger pen still works',
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await sync();
      await expect(page.locator('.presence-avatars .avatar')).toHaveCount(2, { timeout: 15000 });
      const cdp = await owner.newCDPSession(page);
      const touch = (type, coords) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: coords.map(([x, y], id) => ({ x, y, id })),
        });
      const view = () =>
        page.locator('.canvas-shell').evaluate((el) => {
          const s = getComputedStyle(el),
            r = el.getBoundingClientRect();
          return {
            x: parseFloat(s.backgroundPositionX),
            y: parseFloat(s.backgroundPositionY),
            scale: parseFloat(s.backgroundSize) / 20,
            top: r.top,
          };
        });
      await tool('Pen');
      await expect(page.locator('.brush-menu')).toBeVisible();
      await btn('Pen').click();
      await expect(page.locator('.brush-menu')).toHaveCount(0);
      const before = await view();
      await touch('touchStart', [
        [145, 300],
        [245, 300],
      ]);
      await touch('touchMove', [
        [105, 300],
        [285, 300],
      ]);
      await touch('touchEnd', []);
      await expect.poll(async () => (await view()).scale).toBeCloseTo(1.8);
      const after = await view();
      expect((195 - before.x) / before.scale).toBeCloseTo((195 - after.x) / after.scale);
      expect((300 - before.top - before.y) / before.scale).toBeCloseTo(
        (300 - after.top - after.y) / after.scale,
      );
      await count(page, 5);
      await owner.setOffline(true);
      await expect(page.locator('.sync-status')).toBeVisible();
      await expect(page.locator('.sync-status')).toContainText('Offline');
      await touch('touchStart', [[150, 685]]);
      await touch('touchMove', [[178, 696]]);
      await touch('touchMove', [[224, 714]]);
      await touch('touchEnd', []);
      await count(page, 6);
      await expect(page.locator('.sync-status')).toContainText(/Offline.* · [1-9]/);
      await page.screenshot({ path: resolve(dir, 'mobile-offline.png') });
      await owner.setOffline(false);
      await sync();
      await count(peer, 6);
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.reload();
      await sync();
      return { pinchScale: after.scale, objectsAfterPinch: 5, objectsAfterSingleTouch: 6 };
    },
  );
  await step(
    'Owner changes an existing member to viewer and back while both stay on the board',
    async () => {
      await btn('Share canvas').click();
      const role = page.getByLabel('Role for P0Member');
      await expect(role).toHaveValue('editor');
      await role.selectOption('viewer');
      await expect(peer.getByRole('button', { name: 'Rectangle', exact: true })).toBeDisabled({
        timeout: 20000,
      });
      await expect(peer.locator('.board-access')).toHaveText('View only');
      await count(peer, 6);
      await role.selectOption('editor');
      await expect(peer.getByRole('button', { name: 'Rectangle', exact: true })).toBeEnabled({
        timeout: 20000,
      });
      await sync(peer);
      await btn('Close dialog').click();
    },
  );
  await step(
    'Offline and online edits to the same stroke retain both choices and resolve for both clients',
    async () => {
      await Promise.all([page.reload(), peer.reload()]);
      await Promise.all([sync(page), sync(peer)]);
      for (const p of [page, peer]) {
        const { x, y } = await arrowCenter(p, arrowId);
        await p.mouse.click(x, y);
      }
      const stroke = (p) => p.getByLabel('Custom stroke color', { exact: true });
      await expect(stroke(page)).toBeVisible();
      await expect(stroke(peer)).toBeVisible();
      await owner.setOffline(true);
      await stroke(page).fill('#b72038');
      await stroke(peer).fill('#146c42');
      await sync(peer);
      await owner.setOffline(false);
      await sync(page);
      for (const p of [page, peer]) {
        await expect(btn('Review conflicts (1)', p)).toBeVisible();
        await expect(btn('Use #b72038', p)).toBeVisible();
        await expect(btn('Use #146c42', p)).toBeVisible();
      }
      await page.screenshot({ path: resolve(dir, 'conflicting-edits.png') });
      const backup = JSON.parse(await file('json'));
      expect(backup.conflicts).toContainEqual({
        objectId: arrowId,
        fields: [{ field: 'stroke', values: ['#146c42', '#b72038'] }],
      });
      await btn('Use #146c42').click();
      await sync();
      await expect(btn('Review conflicts (1)', peer)).toHaveCount(0);
      await page.reload();
      await sync();
      expect((await objects()).find((o) => o.id === arrowId).stroke).toBe('#146c42');
      expect((await objects(peer)).find((o) => o.id === arrowId).stroke).toBe('#146c42');
    },
  );
  await step(
    'Cached board reopens during outage or throttling while the browser reports online',
    async () => {
      const pattern = '**/api/v1/**';
      await page.route(pattern, (route) =>
        route.fulfill({ status: 503, json: { error: { message: 'Test API outage' } } }),
      );
      await page.reload();
      expect(await page.evaluate(() => navigator.onLine)).toBe(true);
      await expect(page.locator('.sync-status')).toContainText('Offline');
      await count(page, 6);
      await tool('Rectangle');
      await drag(page, 650, 760, 815, 825);
      await count(page, 7);
      await expect(page.locator('.sync-status')).toContainText(/ · [1-9]/);
      await page.unroute(pattern);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await sync();
      await count(peer, 7);
      const throttle = '**/api/v1/auth/refresh';
      await page.route(throttle, (route) =>
        route.fulfill({ status: 429, json: { error: { message: 'Test auth throttle' } } }),
      );
      await page.reload();
      await expect(page.locator('.sync-status')).toContainText('Offline');
      await count(page, 7);
      await expect(btn('Rectangle')).toBeEnabled();
      await page.unroute(throttle);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await sync();
    },
  );
  await step('An explicit board denial does not restore stale cached edit access', async () => {
    const pattern = '**/api/v1/boards/**';
    await page.route(pattern, (route) =>
      route.fulfill({
        status: 403,
        json: { error: { code: 'ACCESS_DENIED', message: 'Test access denied' } },
      }),
    );
    await page.reload();
    await expect(page.locator('.sync-status')).toContainText('Local copy retained');
    await expect(btn('Rectangle')).toBeDisabled();
    await page.unroute(pattern);
  });
  expect(errors).toEqual([]);
} catch (e) {
  process.exitCode = 1;
  console.error(e);
  await page.screenshot({ path: resolve(dir, 'failure.png') }).catch(() => {});
} finally {
  await writeFile(
    resolve(dir, 'results.json'),
    JSON.stringify(
      {
        date: new Date().toISOString(),
        base,
        boardUrl,
        passed: !process.exitCode,
        results,
        errors,
      },
      null,
      2,
    ),
  );
  await browser.close();
}
