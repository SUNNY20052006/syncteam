import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import * as Y from 'yjs';
import { addObject, Frame } from '@syncteam/shared';
import { persistUpdate } from '../apps/sync/src/persistence.ts';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';

// Untimed functional/pixel checks. CPU budget is explicitly a development
// budget; this script cannot certify Render Free resources or hosted latency.
const out = resolve('.cache/preview-fidelity');
await mkdir(out, { recursive: true });
const checks = [],
  errors = [];
let fixture, browser, restartRecoveryMs;
const pages = [];
const btn = (p, name) => p.getByRole('button', { name, exact: true });
async function check(name, run) {
  await run();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function synced(p, timeout = 20000) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout });
}
async function exported(p, format = 'json') {
  await btn(p, 'Export canvas').click();
  const download = p.waitForEvent('download');
  await btn(
    p,
    { json: 'JSON · local backup', svg: 'SVG · entire canvas', png: 'PNG · current view' }[format],
  ).click();
  return readFile(await (await download).path());
}
async function objects(p) {
  return JSON.parse((await exported(p)).toString()).objects;
}
async function point(p, x, y) {
  return p.evaluate(
    ({ x, y }) => {
      const s = window.Konva.stages[0],
        r = s.content.getBoundingClientRect();
      return { x: r.left + s.x() + x * s.scaleX(), y: r.top + s.y() + y * s.scaleY() };
    },
    { x, y },
  );
}
async function drawProbe(p, id) {
  await p.evaluate((id) => {
    const s = window.Konva.stages[0],
      l = s.getLayers().find((l) => l.hasName('remote-previews'));
    window.previewPaint = null;
    l.off('draw.fidelity');
    l.on('draw.fidelity', () => {
      const n = l.findOne(`#preview-${id}`),
        base = s.getLayers()[0].findOne(`#${id}`);
      if (!n?.isVisible() || window.previewPaint) return;
      const center = n.getAbsoluteTransform().point({ x: n.offsetX(), y: n.offsetY() });
      const pixel = Array.from(
        l
          .getCanvas()
          ._canvas.getContext('2d')
          .getImageData(Math.round(center.x), Math.round(center.y), 1, 1).data,
      );
      const a = l.findOne('#preview-joined');
      window.previewPaint = {
        x: n.x() - n.offsetX(),
        y: n.y() - n.offsetY(),
        w: n.offsetX() * 2,
        h: n.offsetY() * 2,
        rotation: n.rotation(),
        baseX: base.x() - base.offsetX(),
        baseY: base.y() - base.offsetY(),
        baseVisible: base.isVisible(),
        listening: l.listening(),
        pixel,
        arrow: a?.getChildren()[0].points(),
        points:
          n.getChildren()[0].getClassName() === 'Line' ? n.getChildren()[0].points() : undefined,
      };
    });
  }, id);
}
async function painted(p) {
  await expect.poll(() => p.evaluate(() => window.previewPaint), { timeout: 10000 }).not.toBeNull();
  return p.evaluate(() => window.previewPaint);
}
async function drag(p, from, to, steps = 8) {
  await p.mouse.move(from.x, from.y);
  await p.mouse.down();
  await p.mouse.move(to.x, to.y, { steps });
  await p.mouse.up();
}
async function handle(p, name) {
  return p.evaluate((name) => {
    const s = window.Konva.stages[0],
      r = s.content.getBoundingClientRect(),
      n = s.findOne(`.${name}`);
    if (!n) throw new Error('Missing transform handle ' + name);
    const a = n.getAbsolutePosition();
    return { x: r.left + a.x, y: r.top + a.y };
  }, name);
}
async function convergence(timeout) {
  await Promise.all(pages.map((p) => synced(p, timeout)));
  const expected = await objects(pages[0]);
  await expect
    .poll(async () => JSON.stringify(await objects(pages[1])), { timeout: 20000 })
    .toBe(JSON.stringify(expected));
  for (const p of pages)
    await expect
      .poll(() =>
        p.evaluate(
          () =>
            window.Konva.stages[0]
              .getLayers()
              .find((l) => l.hasName('remote-previews'))
              .getChildren().length,
        ),
      )
      .toBe(0);
  return expected;
}
try {
  fixture = await productionFixture({
    port: 6343,
    deployment: 'compact',
    environment: {
      SYNC_PREVIEWS: '1',
      SYNC_PREVIEW_AUTH_CACHE: '1',
      SYNC_CPU_BUDGET: '0.25',
      LOG_LEVEL: 'warn',
    },
  });
  process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
  process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
  browser = await chromium.launch({
    headless: true,
    downloadsPath: resolve('.tmp'),
    args: [
      ...browserArgs(),
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
    ],
  });
  const users = [];
  for (let i = 0; i < 2; i++) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    await context.addInitScript(
      ({ update, offline }) => {
        const Native = window.WebSocket;
        const held = [];
        window.holdDurable = false;
        window.releaseDurable = () => {
          window.holdDurable = false;
          for (const [socket, data] of held.splice(0)) Native.prototype.send.call(socket, data);
        };
        window.WebSocket = class extends Native {
          send(data) {
            const bytes =
              data instanceof ArrayBuffer
                ? new Uint8Array(data)
                : ArrayBuffer.isView(data)
                  ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                  : null;
            if (window.holdDurable && bytes && (bytes[0] === update || bytes[0] === offline)) {
              held.push([this, data]);
              return;
            }
            return super.send(data);
          }
        };
      },
      { update: Frame.Update, offline: Frame.OfflineUpdate },
    );
    const page = await context.newPage();
    pages.push(page);
    page.on('pageerror', (e) => errors.push(e.message));
    const email = `preview-fidelity-${Date.now()}-${i}@example.com`;
    await page.goto(fixture.origin + '/signup');
    await page.getByLabel('Your name').fill('Preview editor ' + i);
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('preview fidelity test password');
    const registered = page.waitForResponse(
      (r) => r.url().endsWith('/auth/register') && r.request().method() === 'POST',
    );
    await btn(page, 'Create your account').click();
    const token = (await (await registered).json()).accessToken;
    await expect(btn(page, 'Create a new canvas')).toBeVisible();
    users.push({ email, token, context });
  }
  const [a, b] = pages;
  const created = await fixture.https('/api/v1/boards', {
    method: 'POST',
    headers: { Authorization: `Bearer ${users[0].token}` },
    body: { title: 'Disposable preview fidelity' },
  });
  assert.equal(created.status, 201);
  const boardId = created.json().board.id;
  const seed = new Y.Doc();
  addObject(seed, {
    id: 'mint',
    type: 'rectangle',
    x: 300,
    y: 190,
    w: 150,
    h: 95,
    fill: '#7edcb5',
  });
  addObject(seed, {
    id: 'pink',
    type: 'rectangle',
    x: 680,
    y: 190,
    w: 150,
    h: 95,
    fill: '#f5a1d0',
  });
  addObject(seed, {
    id: 'ink',
    type: 'pen',
    x: 330,
    y: 440,
    w: 140,
    h: 80,
    points: [0, 40, 35, 0, 70, 80, 140, 20],
    stroke: '#171715',
    strokeWidth: 4,
  });
  addObject(seed, {
    id: 'joined',
    type: 'arrow',
    x: 450,
    y: 237.5,
    w: 230,
    h: 0,
    fromId: 'mint',
    toId: 'pink',
    fromAnchor: 'right',
    toAnchor: 'left',
    routing: 'straight',
  });
  for (let i = 0; i < 296; i++)
    addObject(seed, {
      id: `filler-${i}`,
      type: 'rectangle',
      x: 25 + (i % 25) * 25,
      y: 650 + Math.floor(i / 25) * 12,
      w: 15,
      h: 8,
    });
  await persistUpdate(fixture.db, boardId, Y.encodeStateAsUpdateV2(seed), 'fidelity-seed');
  seed.destroy();
  const member = await fixture.https(`/api/v1/boards/${boardId}/members`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${users[0].token}` },
    body: { email: users[1].email, role: 'editor' },
  });
  assert.equal(member.status, 201);
  for (const p of pages) {
    await p.goto(`${fixture.origin}/board/${boardId}`);
    await synced(p);
  }
  await expect(a.locator('.presence-avatars .avatar')).toHaveCount(2);
  await new Promise((done) => setTimeout(done, 30000));
  await btn(b, 'Pan').click();
  await expect
    .poll(() => b.evaluate(() => window.Konva.stages[0].getLayers()[0].getChildren()[0].isCached()))
    .toBe(true);

  await check(
    'Remote move paints real pixels before settlement, hides only the base, and moves its attached arrow',
    async () => {
      await drawProbe(b, 'mint');
      await a.evaluate(() => {
        window.holdDurable = true;
      });
      const from = await point(a, 375, 237.5),
        to = await point(a, 435, 267.5);
      await drag(a, from, to);
      const sample = await painted(b);
      assert.equal(sample.baseVisible, false);
      assert.equal(sample.listening, false);
      assert.deepEqual(sample.pixel, [126, 220, 181, 255]);
      assert.ok(sample.x > sample.baseX, 'Drawing must move, not just show a cursor');
      assert.ok(sample.arrow?.length >= 4, 'Attached arrow has a composed preview');
      // Check the overlay before exporting several files. It may expire
      // during the export round trips while durable delivery is held.
      assert.ok(
        (await b.evaluate(
          () =>
            window.Konva.stages[0]
              .getLayers()
              .find((l) => l.hasName('remote-previews'))
              .getChildren().length,
        )) > 0,
      );
      await expect(a.locator('.sync-status')).toContainText('Syncing');
      const backup = JSON.parse((await exported(b)).toString());
      assert.equal(
        backup.objects.find((o) => o.id === 'mint').x,
        300,
        'Preview never enters exported Yjs data',
      );
      const svg = (await exported(b, 'svg')).toString();
      assert.ok(!svg.includes('preview-'));
      const png = await exported(b, 'png');
      assert.equal(png.subarray(1, 4).toString(), 'PNG');
      await writeFile(resolve(out, 'uncommitted-viewport.png'), png);
      await b.screenshot({ path: resolve(out, 'remote-move.png') });
      await a.evaluate(() => window.releaseDurable());
      const result = await convergence();
      assert.deepEqual(result.find((o) => o.id === 'mint').x, 360);
      const committedPixel = await b.evaluate(() => {
        const s = window.Konva.stages[0],
          l = s.getLayers()[0],
          n = l.findOne('#mint');
        const p = n.getAbsoluteTransform().point({ x: n.offsetX() * 1.8, y: n.offsetY() });
        const ratio = l.getCanvas().getPixelRatio();
        return Array.from(
          l
            .getCanvas()
            ._canvas.getContext('2d')
            .getImageData(Math.round(p.x * ratio), Math.round(p.y * ratio), 1, 1).data,
        );
      });
      assert.deepEqual(
        committedPixel,
        [126, 220, 181, 255],
        'Camera cache must reveal the committed object after settlement',
      );
      await btn(b, 'Select').click();
      await writeFile(resolve(out, 'move-paint.json'), JSON.stringify(sample, null, 2));
    },
  );
  await check(
    'Resize and rotation paint matching geometry and then retire into committed objects',
    async () => {
      await a.mouse.click(...Object.values(await point(a, 435, 267.5)));
      await drawProbe(b, 'mint');
      const br = await handle(a, 'bottom-right');
      await drag(a, br, { x: br.x + 55, y: br.y + 30 });
      const resize = await painted(b);
      assert.ok(resize.w > 150 && resize.h > 95);
      const resized = (await convergence()).find((o) => o.id === 'mint');
      assert.ok(resized.w > 150 && resized.h > 95);
      await drawProbe(b, 'mint');
      const rot = await handle(a, 'rotater');
      await drag(a, rot, { x: rot.x + 75, y: rot.y + 45 });
      assert.ok(Math.abs((await painted(b)).rotation) > 1);
      assert.ok(Math.abs((await convergence()).find((o) => o.id === 'mint').rotation) > 1);
    },
  );
  await check(
    'Pen resize scales the actual stroke in previews and in the durable drawing',
    async () => {
      await a.keyboard.press('Escape');
      const inkPoint = await point(a, 365, 440);
      await a.mouse.click(inkPoint.x, inkPoint.y);
      await drawProbe(b, 'ink');
      const br = await handle(a, 'bottom-right');
      await drag(a, br, { x: br.x + 70, y: br.y + 40 });
      const sample = await painted(b);
      assert.ok(
        sample.points?.[6] > 140 && sample.points?.[5] > 80,
        'Actual path scales with bounds',
      );
      const ink = (await convergence()).find((o) => o.id === 'ink');
      assert.ok(ink.points[6] > 140 && ink.points[5] > 80);
    },
  );
  await check('Exports contain only the 300 durable objects and support viewport PNG', async () => {
    const json = (await exported(b)).toString(),
      svg = (await exported(b, 'svg')).toString(),
      png = await exported(b, 'png');
    assert.equal(JSON.parse(json).objects.length, 300);
    assert.ok(!json.includes('previewGesture') && !svg.includes('preview-'));
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    await writeFile(resolve(out, 'committed-viewport.png'), png);
  });
  await check('Remote edits stay out of local undo', async () => {
    const before = await objects(a),
      pink = before.find((o) => o.id === 'pink');
    await b.keyboard.press('Escape');
    await drag(
      b,
      await point(b, pink.x + 75, pink.y + 47.5),
      await point(b, pink.x + 105, pink.y + 67.5),
    );
    const moved = (await convergence()).find((o) => o.id === 'pink');
    assert.equal(moved.x, pink.x + 30);
    await a.keyboard.press('Control+z');
    assert.equal((await convergence()).find((o) => o.id === 'pink').x, moved.x);
  });
  await check(
    'Offline IndexedDB edits replay after reload; previews are never recovered',
    async () => {
      await a.keyboard.press('Escape');
      const ink = (await objects(a)).find((o) => o.id === 'ink');
      await users[0].context.setOffline(true);
      await expect(a.locator('.sync-status')).toContainText('Offline');
      await drag(
        a,
        await point(a, ink.x + (35 * ink.w) / 140, ink.y),
        await point(a, ink.x + (35 * ink.w) / 140 + 25, ink.y + 15),
      );
      await a.waitForTimeout(500);
      await a.reload();
      await expect(a.locator('.canvas-shell')).toBeVisible();
      assert.equal(
        await a.evaluate(
          () =>
            window.Konva.stages[0]
              .getLayers()
              .find((l) => l.hasName('remote-previews'))
              .getChildren().length,
        ),
        0,
      );
      await users[0].context.setOffline(false);
      const recovered = (await convergence()).find((o) => o.id === 'ink');
      assert.ok(recovered.x > ink.x);
    },
  );
  await check(
    'Hard host restart clears temporary streams and reconnects to the same durable scene',
    async () => {
      const before = await objects(b);
      const started = performance.now();
      await fixture.restartHost();
      // A hard stop leaves the old owner lease to expire in MongoDB. Add
      // the browser's maximum reconnect backoff with jitter to that lease.
      const ownerLeaseMs = Number(
        fixture.env.SYNC_OWNER_LEASE_MS ?? (fixture.env.SYNC_INK_PREVIEWS === '1' ? 15000 : 5000),
      );
      await convergence(ownerLeaseMs + 36000);
      restartRecoveryMs = performance.now() - started;
      assert.deepEqual(await objects(a), before);
    },
  );
  assert.deepEqual(errors, []);
} catch (error) {
  errors.push(error.stack ?? error.message);
  console.error(error);
  process.exitCode = 1;
} finally {
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      {
        checks,
        errors,
        restartRecoveryMs,
        passed: !errors.length,
        scope:
          'Local isolated production HTTPS fixture; untimed browser fidelity test; development CPU budget 0.25',
      },
      null,
      2,
    ),
  );
  await browser?.close();
  await fixture?.close();
}
