import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const dir = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/canvas-tools-verification');
await mkdir(dir, { recursive: true });
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const viewport = { width: 1440, height: 1000 };
const ownerContext = await browser.newContext({ viewport, hasTouch: true });
const peerContext = await browser.newContext({ viewport });
const [page, peer] = await Promise.all([ownerContext.newPage(), peerContext.newPage()]);
const errors = [];
const checks = [];
for (const p of [page, peer]) p.on('pageerror', (e) => errors.push(e.message));
const btn = (label, p = page) => p.getByRole('button', { name: label, exact: true });
const tool = (label) => page.locator('.toolbar').getByRole('button', { name: label, exact: true });
const library = page.locator('.shape-library');
async function check(label, run) {
  await run();
  checks.push(label);
  console.log(`PASS ${label}`);
}
async function register(p, name) {
  await p.goto(`${base}/signup`);
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Email address').fill(`canvas-tools-${name}-${Date.now()}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('canvas tools test password');
  await btn('Create your account', p).click();
  await expect(btn('Create a new canvas', p)).toBeVisible();
}
async function synced(p = page) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 20000 });
}
async function exported(format = 'json', p = page) {
  await btn('Export canvas', p).click();
  const download = p.waitForEvent('download');
  await btn(format === 'json' ? 'JSON · local backup' : 'SVG · entire canvas', p).click();
  return readFile(await (await download).path(), 'utf8');
}
async function objects(p = page) {
  return JSON.parse(await exported('json', p)).objects;
}
async function drag(x1, y1, x2, y2, beforeRelease) {
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 10 });
  if (beforeRelease) await beforeRelease();
  await page.mouse.up();
}
async function edgePoints(id, p = page) {
  return p.evaluate(
    (id) => window.Konva.stages[0].findOne(`#${id}`)?.getChildren()[0].points(),
    id,
  );
}
async function draw(label, ...coordinates) {
  await tool(label).click();
  await drag(...coordinates);
  return (await objects()).at(-1);
}
async function clear() {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
}
async function canvasPoint(x, y) {
  return page.evaluate(
    ({ x, y }) => {
      const stage = window.Konva.stages[0];
      const bounds = stage.content.getBoundingClientRect();
      return {
        x: bounds.left + stage.x() + x * stage.scaleX(),
        y: bounds.top + stage.y() + y * stage.scaleY(),
      };
    },
    { x, y },
  );
}

let passed = false;
try {
  await Promise.all([register(page, 'owner'), register(peer, 'peer')]);
  await btn('Create a new canvas').click();
  await synced();
  await btn('Share canvas').click();
  await btn('Copy link').click();
  const link = await page.getByLabel('Shareable invite link').inputValue();
  await btn('Close dialog').click();
  await peer.goto(link);
  await synced(peer);

  await check(
    'Grid visibility and snapping work independently for drawing, moving, and resizing',
    async () => {
      const shell = page.locator('.canvas-shell');
      const show = btn('Show grid');
      const snap = btn('Snap to grid');
      await expect(shell).toHaveCSS('background-image', 'none');
      await show.click();
      await expect(shell).toHaveCSS('background-image', /url\(/);
      const tile = await shell.evaluate(async (element) => {
        const source =
          getComputedStyle(element).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
        const image = new Image();
        image.src = source;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return {
          width: image.width,
          height: image.height,
          line: context.getImageData(0, 12, 1, 1).data[3],
          interior: context.getImageData(12, 12, 1, 1).data[3],
        };
      });
      expect(tile.width).toBe(24);
      expect(tile.height).toBe(24);
      expect(tile.line).toBeGreaterThan(0);
      expect(tile.interior).toBe(0);
      await expect(snap).toHaveAttribute('aria-pressed', 'false');
      const start = await canvasPoint(249, 145);
      const end = await canvasPoint(351, 231);
      expect(await draw('Rectangle', start.x, start.y, end.x, end.y)).toMatchObject({
        x: 249,
        y: 145,
        w: 102,
        h: 86,
      });
      await clear();
      await show.click();
      await snap.click();
      await expect(shell).toHaveCSS('background-image', 'none');
      const rectangle = await draw('Rectangle', start.x, start.y, end.x, end.y);
      expect(rectangle).toMatchObject({ x: 240, y: 140, w: 120, h: 100 });
      const center = await canvasPoint(300, 190);
      await drag(center.x, center.y, center.x + 6, center.y + 5, async () => {
        expect(
          await page.evaluate(
            (id) => window.Konva.stages[0].findOne(`#${id}`).position(),
            rectangle.id,
          ),
        ).toEqual({ x: 300, y: 190 });
      });
      await drag(center.x, center.y, center.x + 33, center.y + 27);
      expect((await objects())[0]).toMatchObject({ x: 280, y: 160, w: 120, h: 100 });
      const handle = await page.evaluate(() => {
        const stage = window.Konva.stages[0];
        const bounds = stage.content.getBoundingClientRect();
        const p = stage.findOne('.bottom-right').getAbsolutePosition();
        return { x: bounds.left + p.x, y: bounds.top + p.y };
      });
      await drag(handle.x, handle.y, handle.x + 37, handle.y + 34);
      const resized = (await objects())[0];
      expect(resized).toMatchObject({ x: 280, y: 160 });
      expect(resized.w).toBeGreaterThan(120);
      expect(resized.h).toBeGreaterThan(100);
      expect((resized.x + resized.w) % 20).toBe(0);
      expect((resized.y + resized.h) % 20).toBe(0);
      await synced();
      await expect.poll(async () => (await objects(peer))[0]).toEqual(resized);
      await clear();
      const tail = await canvasPoint(523, 364),
        head = await canvasPoint(295, 263);
      expect(await draw('Arrow', tail.x, tail.y, head.x, head.y)).toMatchObject({
        x: 520,
        y: 360,
        w: -220,
        h: -100,
      });
      await snap.click();
      await clear();
      await show.click();
      await btn('Zoom in').click();
      await expect(shell).toHaveCSS('background-size', '24px 24px');
      await btn('Zoom out').click();
      await show.click();
      await page.reload();
      await synced();
    },
  );

  await check('The Connect two nodes tool and its shortcut are removed', async () => {
    await expect(tool('Connect two nodes')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('c');
    await expect(tool('Select')).toHaveAttribute('aria-pressed', 'true');
  });

  await check('Every flowchart icon selects and draws its matching shape or edge', async () => {
    const seen = new Set();
    for (const [label, type] of [
      ['Process', 'rectangle'],
      ['Decision', 'diamond'],
      ['Start / end', 'terminal'],
      ['Input / output', 'input'],
      ['Database', 'database'],
      ['Document', 'document'],
      ['Triangle', 'triangle'],
      ['Rounded', 'rounded'],
      ['Line', 'line'],
      ['Arrow', 'arrow'],
    ]) {
      await btn('Flowchart shapes').click();
      const button = library.getByRole('button', { name: label, exact: true });
      const icon = button.locator(`svg[data-shape-icon="${type}"] path`);
      const path = await icon.getAttribute('d');
      expect(path).toBeTruthy();
      expect(seen.has(path)).toBe(false);
      seen.add(path);
      await button.click();
      await expect(library).toHaveCount(0);
      await drag(420, 280, 560, 360);
      expect((await objects()).at(-1)).toMatchObject({ type, w: 140, h: 80 });
      await clear();
    }
  });

  await check(
    'Text is immediately editable over a shape, on empty space, and by touch',
    async () => {
      const shape = await draw('Rectangle', 400, 270, 660, 490);
      const text = page.getByLabel('Edit object text');
      await tool('Text').click();
      await page.mouse.click(444, 327);
      await expect(text).toBeFocused();
      await expect(text).toHaveCSS('text-align', 'center');
      expect(
        parseFloat(await text.evaluate((element) => getComputedStyle(element).paddingTop)),
      ).toBeGreaterThan(0);
      await page.keyboard.insertText('On the shape');
      await text.press('Control+Enter');
      const [unchanged, overlay] = await objects();
      expect(unchanged).toEqual(shape);
      expect(overlay).toMatchObject({
        type: 'text',
        text: 'On the shape',
        align: 'center',
        x: shape.x + shape.w / 2 - 110,
        y: shape.y + shape.h / 2 - 25,
      });
      await page.keyboard.press('t');
      await page.mouse.click(730, 280);
      await expect(text).toBeFocused();
      await page.keyboard.insertText('On empty canvas');
      await text.press('Control+Enter');
      await tool('Text').tap();
      await page.touchscreen.tap(444, 400);
      await expect(text).toBeFocused();
      await page.keyboard.insertText('Touch on shape');
      await text.press('Control+Enter');
      await page.mouse.dblclick(625, 475);
      await expect(text).toBeFocused();
      await page.keyboard.insertText('Built-in shape label');
      await text.press('Control+Enter');
      const placed = await objects();
      expect(placed.map((o) => o.text)).toEqual([
        'Built-in shape label',
        'On the shape',
        'On empty canvas',
        'Touch on shape',
      ]);
      expect(placed[2]).toMatchObject({ x: shape.x + 330 - 110, y: shape.y + 10 - 25 });
      await clear();
    },
  );

  const a = await draw('Rectangle', 400, 300, 550, 400);
  const b = await draw('Ellipse', 750, 380, 890, 500);
  let arrow;
  await check(
    'Arrow previews both anchors, honors them over the grid, and follows either shape',
    async () => {
      await btn('Snap to grid').click();
      await tool('Arrow').click();
      await drag(475, 350, 820, 440, async () => {
        await expect
          .poll(() =>
            page.evaluate(
              () => window.Konva.stages[0].findOne('Transformer').getLayer().find('Circle').length,
            ),
          )
          .toBe(2);
      });
      arrow = (await objects()).at(-1);
      expect(arrow).toMatchObject({
        type: 'arrow',
        fromId: a.id,
        toId: b.id,
        fromAnchor: 'right',
        toAnchor: 'left',
      });
      expect(await edgePoints(arrow.id)).toEqual([a.x + a.w, a.y + 50, b.x, b.y + 60]);
      await btn('Snap to grid').click();
      await drag(475, 350, 520, 328);
      await drag(820, 440, 855, 478);
      const expected = [a.x + a.w + 45, a.y + 50 - 22, b.x + 35, b.y + 60 + 38];
      expect(await edgePoints(arrow.id)).toEqual(expected);
      await synced();
      await expect.poll(() => edgePoints(arrow.id, peer)).toEqual(expected);
      await page.reload();
      await synced();
      expect(await edgePoints(arrow.id)).toEqual(expected);
      const svg = await exported('svg');
      expect(svg).toContain(`M${expected[0]} ${expected[1]} L${expected[2]} ${expected[3]}`);
    },
  );

  await check(
    'A line snaps just outside anchor points and exports without an arrowhead',
    async () => {
      await page.keyboard.press('l');
      await drag(520, 386, 855, 410);
      const line = (await objects()).at(-1);
      expect(line).toMatchObject({
        type: 'line',
        fromId: a.id,
        toId: b.id,
        fromAnchor: 'bottom',
        toAnchor: 'top',
      });
      const path = await edgePoints(line.id);
      const svg = await exported('svg');
      const markup = svg.match(new RegExp(`<g data-object-id="${line.id}"[^>]*>(.*?)</g>`))[1];
      expect(markup.match(/<path /g)).toHaveLength(1);
      expect(markup).toContain(`M${path[0]} ${path[1]} L${path[2]} ${path[3]}`);
    },
  );

  await check('An attached arrow can be extended, detached, reattached and undone', async () => {
    await page.mouse.click(640, 364);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const stage = window.Konva.stages[0];
          const point = stage.findOne('.edge-end-handle')?.getAbsolutePosition();
          const bounds = stage.content.getBoundingClientRect();
          return point && { x: bounds.left + point.x, y: bounds.top + point.y };
        }),
      )
      .toEqual({ x: 785, y: 478 });
    await drag(785, 478, 975, 570);
    const [detached] = (await objects()).filter((o) => o.id === arrow.id);
    expect(detached.fromId).toBe(a.id);
    expect(detached.toId).toBeUndefined();
    await drag(975, 570, 855, 478);
    const [reattached] = (await objects()).filter((o) => o.id === arrow.id);
    expect(reattached.toId).toBe(b.id);
    await btn('Undo').click();
    expect((await objects()).find((o) => o.id === arrow.id).toId).toBeUndefined();
    await btn('Redo').click();
    expect((await objects()).find((o) => o.id === arrow.id).toId).toBe(b.id);
    const before = await edgePoints(arrow.id);
    await tool('Select').click();
    await page.mouse.click(855, 478);
    await page.keyboard.press('Delete');
    expect(await edgePoints(arrow.id)).toEqual(before);
    expect((await objects()).find((o) => o.id === arrow.id).toId).toBeUndefined();
    await btn('Undo').click();
    expect((await objects()).find((o) => o.id === arrow.id).toId).toBe(b.id);
  });

  await check('A single-finger drag can connect two shapes', async () => {
    const cdp = await ownerContext.newCDPSession(page);
    await tool('Arrow').tap();
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 520, y: 328 }],
    });
    for (const [x, y] of [
      [560, 350],
      [660, 400],
      [755, 430],
      [855, 478],
    ]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect((await objects()).at(-1)).toMatchObject({ type: 'arrow', fromId: a.id, toId: b.id });
    await cdp.detach();
  });

  expect(errors).toEqual([]);
  passed = true;
} finally {
  await writeFile(
    resolve(dir, 'results.json'),
    JSON.stringify({ passed, checks, errors }, null, 2),
  );
  await browser.close();
}
