import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { browserArgs } from './browser-options.mjs';
const base = process.env.BASE_URL ?? 'http://localhost:5173',
  out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/followup-browser-verification');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const ownerContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    permissions: ['clipboard-read', 'clipboard-write'],
  }),
  peerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const owner = await ownerContext.newPage(),
  peer = await peerContext.newPage(),
  errors = [],
  checks = [];
let passed = false;
for (const page of [owner, peer]) page.on('pageerror', (error) => errors.push(error.message));
const button = (p, name) => p.getByRole('button', { name, exact: true });
async function check(name, work) {
  await work();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 30000 });
}
async function register(p, name) {
  await p.goto(base + '/signup');
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Email address').fill(`followup-${name}-${Date.now()}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('followup browser fixture password');
  await button(p, 'Create your account').click();
  await expect(button(p, 'Create a new canvas')).toBeVisible();
}
async function download(p, label) {
  await button(p, 'Export canvas').click();
  const file = p.waitForEvent('download');
  await button(p, label).click();
  return readFile(await (await file).path());
}
async function objects(p) {
  return JSON.parse(await download(p, 'JSON · local backup')).objects;
}
async function draw(p, x, y, w = 140, h = 70) {
  await button(p, 'Rectangle').click();
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + w, y + h, { steps: 8 });
  await p.mouse.up();
  await button(p, 'Select').click();
}
async function point(p, o) {
  return p.evaluate((o) => {
    const stage = window.Konva.stages[0],
      box = stage.container().getBoundingClientRect();
    return {
      x: box.x + stage.x() + (o.x + o.w / 2) * stage.scaleX(),
      y: box.y + stage.y() + (o.y + o.h / 2) * stage.scaleY(),
    };
  }, o);
}
async function selectText(p, count) {
  const input = p.getByLabel('Edit object text');
  await input.press('Home');
  for (let i = 0; i < count; i++) await input.press('Shift+ArrowRight');
  return input;
}
async function importBackup(p, data) {
  await button(p, 'Export canvas').click();
  const chooser = p.waitForEvent('filechooser');
  await button(p, 'Import JSON backup').click();
  await (
    await chooser
  ).setFiles({
    name: 'fixture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'syncteam', version: 1, objects: data })),
  });
  await synced(p);
}
const pins = (p) =>
  p.evaluate(() => window.Konva?.stages[0]?.find('.canvas-comment-pin').length ?? -1);
try {
  await register(owner, 'Owner');
  await register(peer, 'Peer');
  await button(owner, 'Create a new canvas').click();
  await synced(owner);
  await draw(owner, 380, 300);
  await synced(owner);
  await check(
    'Editor dialogs trap focus, isolate canvas shortcuts, and restore focus after Escape',
    async () => {
      const trigger = button(owner, 'Share canvas');
      await trigger.focus();
      await owner.keyboard.press('Enter');
      const dialog = owner.getByRole('dialog', { name: 'Good ideas are better shared.' });
      const close = dialog.getByRole('button', { name: 'Close dialog', exact: true });
      await expect(owner.locator('#root')).toHaveJSProperty('inert', true);
      await expect(close).toBeFocused();
      const last = dialog.locator('button:enabled, input:enabled, select:enabled, a[href]').last();
      await last.focus();
      await owner.keyboard.press('Tab');
      await expect(close).toBeFocused();
      await owner.keyboard.press('Shift+Tab');
      await expect(last).toBeFocused();
      await close.focus();
      const canvasClass = await owner.locator('.canvas-shell').getAttribute('class');
      await owner.keyboard.press('r');
      await expect(owner.locator('.canvas-shell')).toHaveAttribute('class', canvasClass);
      await owner.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(owner.locator('#root')).toHaveJSProperty('inert', false);
      await expect(trigger).toBeFocused();
    },
  );
  await button(owner, 'Share canvas').click();
  await button(owner, 'Copy link').click();
  const link = await owner.getByLabel('Shareable invite link').inputValue();
  await button(owner, 'Close dialog').click();
  await peer.goto(link);
  await synced(peer);
  const first = (await objects(owner))[0];
  const tab = await ownerContext.newPage();
  tab.on('pageerror', (e) => errors.push(e.message));
  await check(
    'Native structured clipboard transfers objects between independent tabs with fresh IDs',
    async () => {
      await tab.goto(base + '/create');
      await synced(tab);
      await owner.bringToFront();
      const p = await point(owner, first);
      await owner.mouse.click(p.x, p.y);
      await owner.keyboard.press('Control+c');
      await tab.bringToFront();
      await tab.keyboard.press('Control+v');
      await expect.poll(async () => (await objects(tab)).length).toBe(1);
      const copied = (await objects(tab))[0];
      expect(copied.id).not.toBe(first.id);
      expect(copied.type).toBe(first.type);
    },
  );
  await check('Native clipboard text and PNG images paste directly onto the canvas', async () => {
    await tab.evaluate(() => navigator.clipboard.writeText('External clipboard text'));
    await tab.keyboard.press('Control+v');
    await expect
      .poll(async () => (await objects(tab)).some((o) => o.text === 'External clipboard text'))
      .toBe(true);
    await tab.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 40;
      c.height = 30;
      const x = c.getContext('2d');
      x.fillStyle = '#c03070';
      x.fillRect(0, 0, 40, 30);
      const blob = await new Promise((done) => c.toBlob(done));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    });
    await tab.keyboard.press('Control+v');
    await expect
      .poll(async () => (await objects(tab)).filter((o) => o.type === 'image').length, {
        timeout: 20000,
      })
      .toBe(1);
  });
  await check(
    'Character-range bold, size and color sync, undo, reload and export as rich text',
    async () => {
      await owner.bringToFront();
      await button(owner, 'Text').click();
      await owner.mouse.click(760, 330);
      await owner.getByLabel('Edit object text').fill('Hello team');
      await selectText(owner, 5);
      await button(owner, 'Bold').click();
      await owner.getByLabel('Text size').fill('30');
      await owner.getByLabel('Custom text color').fill('#aa2277');
      await owner.getByLabel('Edit object text').press('Control+Enter');
      await synced(owner);
      const local = (await objects(owner)).find((o) => o.text === 'Hello team');
      expect(local.textRuns[0]).toMatchObject({
        text: 'Hello',
        bold: true,
        fontSize: 30,
        color: '#aa2277',
      });
      expect(local.textRuns.at(-1).text).toBe(' team');
      await expect
        .poll(async () => (await objects(peer)).find((o) => o.id === local.id)?.textRuns)
        .toEqual(local.textRuns);
      const svg = (await download(owner, 'SVG · entire canvas')).toString();
      expect(svg).toContain('font-size="30"');
      expect(svg).toContain('#aa2277');
      await button(owner, 'Undo').click();
      await synced(owner);
      expect(
        (await objects(owner)).find((o) => o.id === local.id).textRuns[0].color,
      ).toBeUndefined();
      await button(owner, 'Redo').click();
      await synced(owner);
      await owner.reload();
      await synced(owner);
      expect((await objects(owner)).find((o) => o.id === local.id).textRuns).toEqual(
        local.textRuns,
      );
      const label = await owner.evaluate((id) => {
        const stage = window.Konva.stages[0],
          node = stage.findOne(`#${id}`).find('Text')[0];
        const rect = node.getClientRect(),
          box = stage.container().getBoundingClientRect();
        return { x: box.x + rect.x + rect.width / 2, y: box.y + rect.y + rect.height / 2 };
      }, local.id);
      await owner.mouse.dblclick(label.x, label.y);
      await expect(owner.getByLabel('Edit object text')).toHaveValue('Hello team');
      await owner.getByLabel('Edit object text').press('Control+Enter');
    },
  );
  await check(
    'Alignment and distribution affect actual shared geometry and remain undoable',
    async () => {
      await draw(owner, 620, 520, 140, 70);
      await draw(owner, 400, 700, 140, 70);
      await synced(owner);
      const rects = (await objects(owner)).filter((o) => o.type === 'rectangle');
      await owner.mouse.click(1050, 750);
      for (let i = 0; i < rects.length; i++) {
        const p = await point(owner, rects[i]);
        if (i) await owner.keyboard.down('Shift');
        await owner.mouse.click(p.x, p.y);
        if (i) await owner.keyboard.up('Shift');
      }
      await owner.getByLabel('Arrange selected objects').selectOption('left');
      await synced(owner);
      const aligned = (await objects(owner)).filter((o) => o.type === 'rectangle');
      expect(new Set(aligned.map((o) => Math.round(o.x)))).toHaveProperty('size', 1);
      await owner.getByLabel('Arrange selected objects').selectOption('vertical');
      await synced(owner);
      const arranged = (await objects(owner))
        .filter((o) => o.type === 'rectangle')
        .sort((a, b) => a.y - b.y);
      expect(arranged[1].y - arranged[0].y - arranged[0].h).toBeCloseTo(
        arranged[2].y - arranged[1].y - arranged[1].h,
        3,
      );
      await button(owner, 'Undo').click();
      await button(owner, 'Redo').click();
      await synced(owner);
      await expect
        .poll(async () =>
          (await objects(peer)).filter((o) => o.type === 'rectangle').map((o) => o.y),
        )
        .toEqual((await objects(owner)).filter((o) => o.type === 'rectangle').map((o) => o.y));
    },
  );
  await check(
    'Whole-board PNG includes offscreen content and stays within its raster budget',
    async () => {
      const seed = { ...first, id: crypto.randomUUID(), x: 4000, y: 3000, fill: '#f01414' };
      await importBackup(owner, [seed]);
      const bytes = await download(owner, 'PNG · entire canvas'),
        png = PNG.sync.read(bytes);
      expect(png.width).toBeLessThanOrEqual(4096);
      expect(png.height).toBeLessThanOrEqual(4096);
      expect(png.width * png.height).toBeLessThanOrEqual(16_000_000);
      let red = 0;
      for (let i = 0; i < png.data.length; i += 4)
        if (png.data[i] > 220 && png.data[i + 1] < 50 && png.data[i + 2] < 50) red++;
      expect(red).toBeGreaterThan(100);
    },
  );
  await check(
    'Camera cache preserves live edits and exports, and refuses oversized raster allocations',
    async () => {
      await importBackup(
        owner,
        Array.from({ length: 300 }, (_, i) => ({
          ...first,
          id: crypto.randomUUID(),
          x: 200 + (i % 25) * 24,
          y: 300 + Math.floor(i / 25) * 22,
          w: 20,
          h: 18,
          text: '',
        })),
      );
      const cached = () =>
        owner.evaluate(
          () => window.Konva.stages[0].findOne('.canvas-content')?.isCached() ?? false,
        );
      await button(owner, 'Pan').click();
      await expect.poll(cached).toBe(true);
      const target = (await objects(peer)).find((o) => o.id === first.id),
        p = await point(peer, target);
      await button(peer, 'Select').click();
      await peer.mouse.click(p.x, p.y);
      await peer.getByLabel('Custom fill color').fill('#c7314f');
      await synced(peer);
      await expect
        .poll(
          () =>
            owner.evaluate((id) => {
              const stage = window.Konva.stages[0],
                node = stage.findOne(`#${id}`),
                layer = stage.getLayers()[0],
                p = node.getAbsoluteTransform().point({ x: 70, y: 45 }),
                canvas = layer.getCanvas(),
                ratio = canvas.getPixelRatio();
              return [
                ...canvas._canvas
                  .getContext('2d')
                  .getImageData(Math.floor(p.x * ratio), Math.floor(p.y * ratio), 1, 1).data,
              ].slice(0, 3);
            }, first.id),
          { timeout: 20000 },
        )
        .toEqual([199, 49, 79]);
      expect(await cached()).toBe(true);
      const image = PNG.sync.read(await download(owner, 'PNG · current view'));
      expect(image.width).toBeGreaterThan(1000);
      await expect.poll(cached).toBe(true);
      await button(owner, 'Select').click();
      // A bounded idle cache remains reusable. Editing must invalidate it.
      await owner.mouse.click(p.x, p.y);
      await owner.getByLabel('Custom fill color').fill('#2d9a8d');
      await synced(owner);
      await expect.poll(cached).toBe(false);
      await importBackup(owner, [
        {
          ...first,
          id: crypto.randomUUID(),
          x: 0,
          y: 0,
          w: 1_000_000,
          h: 1_000_000,
          fill: '#00000000',
        },
      ]);
      await button(owner, 'Pan').click();
      expect(await cached()).toBe(false);
      await button(owner, 'Select').click();
      await button(owner, 'Undo').click();
      await synced(owner);
    },
  );
  await check(
    'Offline images and comments survive reload, then upload once and appear for a teammate',
    async () => {
      await owner.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      await ownerContext.setOffline(true);
      await owner.reload();
      await expect(owner.locator('.sync-status')).toContainText('Offline');
      const png = new PNG({ width: 40, height: 30 });
      for (let i = 0; i < png.data.length; i += 4) {
        png.data[i] = 80;
        png.data[i + 1] = 180;
        png.data[i + 2] = 110;
        png.data[i + 3] = 255;
      }
      const chooser = owner.waitForEvent('filechooser');
      await button(owner, 'Image').click();
      await (
        await chooser
      ).setFiles({ name: 'offline.png', mimeType: 'image/png', buffer: PNG.sync.write(png) });
      await expect(
        owner.getByText('Click or tap the canvas to place the image', { exact: true }),
      ).toBeVisible();
      await owner.mouse.click(850, 610);
      await button(owner, 'More canvas tools').click();
      await button(owner, 'Pin comment').click();
      await owner.mouse.click(800, 750);
      await owner.getByLabel('Comment text').fill('Comment saved during a disconnect');
      await button(owner, 'Post comment').click();
      await expect.poll(() => pins(owner)).toBe(1);
      await owner.reload();
      await expect(owner.locator('.sync-status')).toContainText('Offline');
      await expect.poll(() => pins(owner)).toBe(1);
      await expect(owner.getByText(/2 upload\/comment changes saved on this device/)).toBeVisible();
      await ownerContext.setOffline(false);
      await synced(owner);
      await expect(
        owner.getByText(/\d+ upload\/comment changes? saved on this device/),
      ).toHaveCount(0, { timeout: 30000 });
      await expect.poll(() => pins(peer), { timeout: 20000 }).toBe(1);
      await expect
        .poll(
          () =>
            peer.evaluate(() =>
              window.Konva.stages[0].find('Image').some((n) => n.image()?.naturalWidth === 40),
            ),
          { timeout: 30000 },
        )
        .toBe(true);
    },
  );
  await check(
    'Offline comment deletion survives reload and does not resurrect after replay',
    async () => {
      await ownerContext.setOffline(true);
      await owner.reload();
      await expect(owner.locator('.sync-status')).toContainText('Offline');
      await expect.poll(() => pins(owner)).toBe(1);
      const p = await owner.evaluate(() => {
        const stage = window.Konva.stages[0],
          node = stage.findOne('.canvas-comment-pin'),
          p = node.getAbsolutePosition(),
          b = stage.container().getBoundingClientRect();
        return { x: p.x + b.x, y: p.y + b.y };
      });
      await owner.mouse.click(p.x, p.y);
      await button(owner, 'Delete comment').click();
      // Pin removal follows the IndexedDB commit. A click alone does not await
      // the async handler, so reloading immediately can cancel an unsaved action.
      await expect.poll(() => pins(owner)).toBe(0);
      await expect(owner.getByText(/1 upload\/comment change saved on this device/)).toBeVisible();
      await owner.reload();
      await expect.poll(() => pins(owner)).toBe(0);
      await expect(owner.getByText(/1 upload\/comment change saved on this device/)).toBeVisible();
      await ownerContext.setOffline(false);
      await synced(owner);
      await expect(
        owner.getByText(/\d+ upload\/comment changes? saved on this device/),
      ).toHaveCount(0, { timeout: 30000 });
      await expect.poll(() => pins(peer), { timeout: 20000 }).toBe(0);
    },
  );
  await owner.screenshot({ path: resolve(out, 'canvas.png') });
  expect(errors).toEqual([]);
  passed = true;
} catch (error) {
  console.error(error.stack);
  process.exitCode = 1;
  await owner.screenshot({ path: resolve(out, 'failure.png') }).catch(() => {});
} finally {
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify({ passed, checks, errors }, null, 2),
  );
  await browser.close();
}
