import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const dir = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/canvas-audit');
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const a = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  permissions: ['clipboard-read', 'clipboard-write'],
});
const b = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await a.newPage(),
  other = await b.newPage();
for (const p of [page, other]) p.setDefaultTimeout(8000);
const errors = [],
  results = [];
for (const p of [page, other]) p.on('pageerror', (e) => errors.push(e.message));
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const button = (name, p = page) => p.getByRole('button', { name, exact: true });
async function signup(p, name) {
  await p.goto(`${base}/signup`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await p.getByLabel('Your name').fill(name);
  await p
    .getByLabel('Email address')
    .fill(`${name.toLowerCase().replaceAll(' ', '-')}-${Date.now()}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('canvas audit test password');
  await button('Create your account', p).click();
  await expect(button('Create a new canvas', p)).toBeVisible();
}
async function file(format, p = page) {
  await button('Export canvas', p).click();
  const pending = p.waitForEvent('download');
  await button(
    { json: 'JSON · local backup', svg: 'SVG · entire canvas', png: 'PNG · current view' }[format],
    p,
  ).click();
  return readFile(await (await pending).path());
}
async function objects(p = page) {
  return JSON.parse(await file('json', p)).objects;
}
async function check(name, fn) {
  try {
    const details = await fn();
    results.push({ name, status: 'passed', details });
    console.log(`PASS ${name}`);
  } catch (e) {
    results.push({ name, status: 'failed', details: e.message });
    console.log(`FAIL ${name}: ${e.message.slice(0, 300)}`);
  }
}
async function clear() {
  await page.keyboard.press('Escape');
  await button('Select').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
}
async function draw(name, x = 420, y = 330, w = 200, h = 120, library = false) {
  if (library) {
    if (!(await page.locator('.shape-library').isVisible()))
      await button('Flowchart shapes').click();
    await page.locator('.shape-library').getByRole('button', { name, exact: true }).click();
  } else await button(name).click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + w, y + h, { steps: 10 });
  await page.mouse.up();
  return page.viewportSize().width < 600 ? undefined : (await objects()).at(-1);
}
async function screen(o, rx = 0.5, ry = 0.5, p = page) {
  return p.locator('.canvas-shell').evaluate(
    (el, { o, rx, ry }) => {
      const style = getComputedStyle(el),
        rect = el.getBoundingClientRect();
      const [vx, vy] = style.backgroundPosition.split(' ').map(parseFloat);
      const scale = parseFloat(style.backgroundSize) / 20;
      return {
        x: rect.x + vx + (o.x + o.w * rx) * scale,
        y: rect.y + vy + (o.y + o.h * ry) * scale,
      };
    },
    { o, rx, ry },
  );
}
async function click(o, p = page) {
  const pt = await screen(o, 0.5, 0.5, p);
  await p.mouse.click(pt.x, pt.y);
}
async function drag(from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}
async function color(value, p = page) {
  await p.getByLabel(/^Custom .*color$/).fill(value);
}
async function pixels(o, value, p = page) {
  const start = await screen(o, 0, 0, p),
    end = await screen(o, 1, 1, p);
  return p
    .locator('.konvajs-content canvas')
    .first()
    .evaluate(
      (c, { start, end, value }) => {
        const rect = c.getBoundingClientRect(),
          ratio = c.width / rect.width;
        const x = Math.max(0, Math.floor((Math.min(start.x, end.x) - rect.x - 3) * ratio));
        const y = Math.max(0, Math.floor((Math.min(start.y, end.y) - rect.y - 3) * ratio));
        const w = Math.min(c.width - x, Math.ceil((Math.abs(end.x - start.x) + 6) * ratio));
        const h = Math.min(c.height - y, Math.ceil((Math.abs(end.y - start.y) + 6) * ratio));
        const data = c.getContext('2d').getImageData(x, y, w, h).data;
        const rgb = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
        let count = 0;
        for (let i = 0; i < data.length; i += 4)
          if (rgb.every((v, j) => Math.abs(data[i + j] - v) < 3) && data[i + 3] > 240) count++;
        return count;
      },
      { start, end, value },
    );
}
async function synced(p = page) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 20000 });
}
let board;
try {
  await signup(page, 'Canvas Auditor');
  await button('Create a new canvas').click();
  await synced();
  board = page.url();
  await check('Rectangle preset/custom fill and stroke visibly render', async () => {
    const rect = await draw('Rectangle');
    await button('Fill #f5a1d0').click();
    expect((await objects())[0].fill).toBe('#f5a1d0');
    await expect.poll(() => pixels(rect, '#f5a1d0')).toBeGreaterThan(15000);
    await color('#12abef');
    await page.getByLabel('Stroke color', { exact: true }).fill('#ef1234');
    await page.getByLabel('Thickness', { exact: true }).fill('6');
    expect((await objects())[0]).toMatchObject({
      fill: '#12abef',
      stroke: '#ef1234',
      strokeWidth: 6,
    });
    await expect.poll(() => pixels(rect, '#12abef')).toBeGreaterThan(15000);
    await expect.poll(() => pixels(rect, '#ef1234')).toBeGreaterThan(1000);
  });
  await check('Color undo/redo restores just the color change', async () => {
    await color('#228833');
    await color('#aa22bb');
    await button('Undo').click();
    expect((await objects())[0].fill).toBe('#228833');
    await button('Redo').click();
    expect((await objects())[0].fill).toBe('#aa22bb');
  });
  await check('Shape label color is independent of fill', async () => {
    const rect = (await objects())[0];
    const pt = await screen(rect);
    await page.mouse.dblclick(pt.x, pt.y);
    await page.getByLabel('Edit object text').fill('Colored label');
    await page.getByLabel('Edit object text').press('Control+Enter');
    await page.getByLabel('Text color', { exact: true }).fill('#ff3300');
    await color('#dff1eb');
    expect((await objects())[0]).toMatchObject({
      fill: '#dff1eb',
      textColor: '#ff3300',
      text: 'Colored label',
    });
    await expect.poll(() => pixels(rect, '#ff3300')).toBeGreaterThan(20);
  });
  await check('Text color changes visibly, during editing, and in SVG', async () => {
    await page.keyboard.press('Escape');
    await button('Text').click();
    await page.mouse.click(430, 530);
    await page.getByLabel('Edit object text').fill('COLOR CHECK');
    await page.getByLabel('Edit object text').press('Control+Enter');
    await color('#cc0077');
    const text = (await objects()).find((o) => o.type === 'text');
    expect(text.textColor).toBe('#cc0077');
    await expect.poll(() => pixels(text, '#cc0077')).toBeGreaterThan(60);
    const pt = await screen(text);
    await page.mouse.dblclick(pt.x, pt.y);
    await expect(page.getByLabel('Edit object text')).toHaveCSS('color', 'rgb(204, 0, 119)');
    await page.getByLabel('Edit object text').press('Control+Enter');
    expect((await file('svg')).toString()).toContain('fill="#cc0077"');
  });
  await check('Sticky note uses chosen fill when created and recolored', async () => {
    await page.keyboard.press('Escape');
    await color('#44cc88');
    await button('Sticky note').click();
    await page.mouse.click(770, 330);
    await page.getByLabel('Edit object text').press('Control+Enter');
    let sticky = (await objects()).find((o) => o.type === 'sticky');
    expect(sticky.fill).toBe('#44cc88');
    await color('#224466');
    sticky = (await objects()).find((o) => o.type === 'sticky');
    expect(sticky.fill).toBe('#224466');
    await expect.poll(() => pixels(sticky, '#224466')).toBeGreaterThan(20000);
  });
  await check('Pen palette changes the visible stroke, not an unused fill', async () => {
    await page.keyboard.press('Escape');
    const pen = await draw('Pen', 450, 740, 240, 60);
    await color('#1177ee');
    await button('Select').click();
    expect((await objects()).find((o) => o.id === pen.id).stroke).toBe('#1177ee');
    await expect.poll(() => pixels(pen, '#1177ee')).toBeGreaterThan(300);
  });
  await check('Multi-selection applies the visible color to each kind', async () => {
    await page.keyboard.press('Control+a');
    await color('#ab3399');
    const all = await objects();
    for (const o of all)
      expect(o[o.type === 'text' ? 'textColor' : o.type === 'pen' ? 'stroke' : 'fill']).toBe(
        '#ab3399',
      );
  });
  await check('Colors synchronize to another user and survive reload', async () => {
    await button('Share canvas').click();
    await button('Copy link').click();
    const invite = await page.getByLabel('Shareable invite link').inputValue();
    await button('Close dialog').click();
    await signup(other, 'Canvas Collaborator');
    await other.goto(invite);
    await synced(other);
    await expect.poll(async () => (await objects(other)).length).toBe(4);
    await color('#3366aa');
    await synced();
    await expect.poll(async () => (await objects(other))[0].fill).toBe('#3366aa');
    await other.reload();
    await synced(other);
    expect((await objects(other))[0].fill).toBe('#3366aa');
  });
  await check('Offline color edits reconnect and persist', async () => {
    await page.keyboard.press('Escape');
    await click((await objects())[0]);
    await a.setOffline(true);
    await expect(page.locator('.sync-status')).toContainText('Offline');
    await color('#227744');
    expect((await objects())[0].fill).toBe('#227744');
    await a.setOffline(false);
    await synced();
    await expect.poll(async () => (await objects(other))[0].fill).toBe('#227744');
    await page.reload();
    await synced();
    expect((await objects())[0].fill).toBe('#227744');
  });
  await other.close();
  await check('Mobile style controls change the selected color', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await button('Canvas style').click();
    await expect(page.getByLabel('Canvas properties')).toBeVisible();
    await color('#bb2277');
    // Reload cleared selection: the chosen default must be used by the next shape.
    await button('Canvas style').click();
    await draw('Rectangle', 100, 240, 150, 100);
    expect((await objectsMobile()).at(-1).fill).toBe('#bb2277');
    await button('Canvas style').click();
    await page.screenshot({ path: resolve(dir, 'colors-mobile.png') });
    await button('Canvas style').click();
  });
  // Export is hidden at phone width, so inspect the board after restoring desktop.
  async function objectsMobile() {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const data = await objects();
    await page.setViewportSize({ width: 390, height: 844 });
    return data;
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const [label, type, library] of [
    ['Rectangle', 'rectangle', false],
    ['Ellipse', 'ellipse', false],
    ['Decision', 'diamond', false],
    ['Rounded', 'rounded', true],
    ['Start / end', 'terminal', true],
    ['Input / output', 'input', true],
    ['Database', 'database', true],
    ['Document', 'document', true],
    ['Triangle', 'triangle', true],
    ['Line', 'line', true],
  ])
    await check(`Draw ${label}`, async () => {
      await clear();
      const o = await draw(label, 420, 330, 220, 130, library);
      expect(o).toMatchObject({ type, w: 220, h: 130 });
      if (type !== 'line') await expect.poll(() => pixels(o, o.fill)).toBeGreaterThan(5000);
      else {
        await color('#33aa77');
        expect((await objects())[0].stroke).toBe('#33aa77');
      }
    });
  await check('Eraser masks the chosen region without deleting the whole shape', async () => {
    await clear();
    const o = await draw('Rectangle');
    await button('Eraser').click();
    await click(o);
    const erased = await objects();
    expect(erased).toHaveLength(1);
    expect(Object.keys(erased[0].erasures ?? {}).length).toBeGreaterThan(0);
  });
  await check('Move, resize, and rotate a shape', async () => {
    await clear();
    let o = await draw('Rectangle');
    const p = await screen(o);
    await drag(p, { x: p.x + 80, y: p.y + 40 });
    let next = (await objects())[0];
    expect(next.x - o.x).toBeCloseTo(80);
    expect(next.y - o.y).toBeCloseTo(40);
    const corner = await screen(next, 1, 1);
    await drag(corner, { x: corner.x + 50, y: corner.y + 30 });
    o = (await objects())[0];
    expect(o.w).toBeGreaterThan(next.w + 30);
    expect(o.h).toBeGreaterThan(next.h + 15);
    const top = await screen(o, 0.5, 0);
    await drag({ x: top.x, y: top.y - 52 }, { x: top.x + 90, y: top.y + 10 });
    expect(Math.abs((await objects())[0].rotation)).toBeGreaterThan(10);
  });
  await check('Shift multi-select and move', async () => {
    await clear();
    const one = await draw('Rectangle', 350, 320, 130, 90),
      two = await draw('Ellipse', 650, 320, 130, 90);
    await page.keyboard.down('Shift');
    await click(one);
    await page.keyboard.up('Shift');
    await expect(page.locator('.panel-heading').filter({ hasText: '2 OBJECTS' })).toBeVisible();
    const p = await screen(one);
    await drag(p, { x: p.x + 50, y: p.y + 60 });
    const all = await objects();
    for (const old of [one, two])
      expect(all.find((o) => o.id === old.id)).toMatchObject({ x: old.x + 50, y: old.y + 60 });
  });
  await check('Marquee selection', async () => {
    await clear();
    await draw('Rectangle', 350, 320, 100, 90);
    await draw('Ellipse', 650, 320, 100, 90);
    await page.keyboard.press('Escape');
    await drag({ x: 320, y: 290 }, { x: 800, y: 460 });
    await expect(page.locator('.panel-heading').filter({ hasText: '2 OBJECTS' })).toBeVisible();
  });
  await check('Duplicate, copy/paste, and delete shortcuts', async () => {
    await clear();
    await draw('Rectangle');
    await page.keyboard.press('Control+d');
    expect(await objects()).toHaveLength(2);
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    expect(await objects()).toHaveLength(3);
    await page.keyboard.press('Delete');
    expect(await objects()).toHaveLength(2);
  });
  await check('Bring forward and send backward move exactly one layer', async () => {
    await clear();
    const first = await draw('Rectangle', 350, 320, 180, 120);
    const middle = await draw('Ellipse', 650, 320, 180, 120);
    const top = await draw('Rectangle', 900, 320, 180, 120);
    await click(first);
    await button('Bring forward').click();
    expect((await objects()).map((object) => object.id)).toEqual([middle.id, first.id, top.id]);
    await button('Send backward').click();
    expect((await objects()).map((object) => object.id)).toEqual([first.id, middle.id, top.id]);
  });
  await check('Thickness and opacity', async () => {
    await page.getByLabel('Thickness', { exact: true }).fill('8');
    await page.getByLabel('Opacity').fill('0.5');
    expect((await objects())[0]).toMatchObject({ strokeWidth: 8, opacity: 0.5 });
  });
  await check('Text label editing, size, bold, italic, and alignment', async () => {
    const o = (await objects())[0],
      p = await screen(o);
    await page.mouse.dblclick(p.x, p.y);
    await page.getByLabel('Edit object text').fill('Text audit');
    await page.getByLabel('Edit object text').press('Control+Enter');
    await page.getByLabel('Text size').fill('28');
    await page.getByLabel('Text size').press('Tab');
    await button('Bold').click();
    await button('Italic').click();
    await button('Align right').click();
    expect((await objects())[0]).toMatchObject({
      text: 'Text audit',
      fontSize: 28,
      bold: true,
      italic: true,
      align: 'right',
    });
  });
  await check('Snap to grid when creating and moving shapes', async () => {
    await clear();
    await button('Snap to grid').click();
    const o = await draw('Rectangle', 423, 337, 187, 113);
    for (const key of ['x', 'y', 'w', 'h']) expect(o[key] % 20).toBe(0);
    const p = await screen(o);
    await drag(p, { x: p.x + 33, y: p.y + 27 });
    const moved = (await objects())[0];
    expect(moved.x % 20).toBe(0);
    expect(moved.y % 20).toBe(0);
    await button('Snap to grid').click();
  });
  await check('Zoom buttons, wheel zoom, hand pan, space pan, fit', async () => {
    await button('Zoom in').click();
    await expect(page.locator('.zoom-number')).toHaveText('120%');
    await button('Zoom out').click();
    await expect(page.locator('.zoom-number')).toHaveText('100%');
    const before = await page
      .locator('.canvas-shell')
      .evaluate((el) => getComputedStyle(el).backgroundPosition);
    await button('Pan').click();
    await drag({ x: 800, y: 650 }, { x: 850, y: 690 });
    expect(
      await page.locator('.canvas-shell').evaluate((el) => getComputedStyle(el).backgroundPosition),
    ).not.toBe(before);
    await button('Select').click();
    await page.keyboard.down('Space');
    await drag({ x: 800, y: 650 }, { x: 830, y: 670 });
    await page.keyboard.up('Space');
    await page.mouse.move(700, 650);
    await page.mouse.wheel(0, -100);
    await expect(page.locator('.zoom-number')).not.toHaveText('100%');
    await button('Fit to content').click();
    expect(await page.locator('.zoom-number').textContent()).toMatch(/\d+%/);
    await page.reload();
    await synced();
  });
  let from, to, connector;
  await check('Arrow attachment, anchors, and stroke color', async () => {
    await clear();
    from = await draw('Rectangle', 350, 320, 160, 100);
    to = await draw('Ellipse', 750, 380, 160, 100);
    await button('Arrow').click();
    await drag(await screen(from), await screen(to));
    await color('#dd2288');
    connector = (await objects()).find((o) => o.type === 'arrow');
    expect(connector).toMatchObject({
      fromId: from.id,
      toId: to.id,
      fromAnchor: 'right',
      toAnchor: 'left',
      stroke: '#dd2288',
    });
  });
  await check('Connectors follow moved nodes and detach when deleted', async () => {
    await button('Select').click();
    await click(from);
    const p = await screen(from);
    await drag(p, { x: p.x + 30, y: p.y + 60 });
    expect((await objects()).find((o) => o.id === connector.id).fromId).toBe(from.id);
    await page.keyboard.press('Delete');
    const conn = (await objects()).find((o) => o.id === connector.id);
    expect(conn.fromId).toBeUndefined();
    expect(conn.toId).toBe(to.id);
  });
  await check('Line can be moved by dragging', async () => {
    await clear();
    const line = await draw('Line', 420, 330, 200, 120, true);
    await button('Select').click();
    const p = await screen(line);
    await drag(p, { x: p.x + 60, y: p.y + 30 });
    const next = (await objects())[0];
    expect(next.x).toBeCloseTo(line.x + 60);
    expect(next.y).toBeCloseTo(line.y + 30);
  });
  await check('Pen resizing scales the visible stroke', async () => {
    await clear();
    const pen = await draw('Pen', 420, 330, 200, 100);
    await button('Select').click();
    const corner = await screen(pen, 1, 1);
    await drag(corner, { x: corner.x + 100, y: corner.y + 50 });
    const next = (await objects())[0];
    expect(next.w).toBeGreaterThan(pen.w + 50);
    expect(Math.max(...next.points.filter((_, i) => i % 2 === 0))).toBeGreaterThan(250);
  });
  await check('SVG preserves database silhouettes', async () => {
    await clear();
    await draw('Database', 420, 330, 200, 120, true);
    const svg = (await file('svg')).toString();
    // A cylinder requires curved paths; the old exporter substitutes a rectangle.
    expect(svg).toMatch(/<path[^>]*d="[^"]*[CcQq]/);
  });
  await check('SVG includes arrow labels and opacity', async () => {
    await clear();
    const first = await draw('Rectangle', 350, 320, 160, 100),
      last = await draw('Ellipse', 750, 380, 160, 100);
    await button('Arrow').click();
    await drag(await screen(first), await screen(last));
    const edge = (await objects()).find((o) => o.type === 'arrow');
    expect(edge).toMatchObject({ fromId: first.id, toId: last.id });
    expect(edge.routing ?? 'straight').toBe('straight');
    const midpoint = () =>
      page.evaluate((id) => {
        const stage = window.Konva.stages[0];
        const arrow = stage.findOne(`#${id}`)?.findOne('Arrow');
        if (!arrow) return null;
        const [x1, y1, x2, y2] = arrow.points();
        const point = arrow.getAbsoluteTransform().point({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 });
        if (stage.getIntersection(point) !== arrow) return null;
        const rect = stage.getContent().getBoundingClientRect();
        return { x: rect.left + point.x, y: rect.top + point.y };
      }, edge.id);
    await expect.poll(midpoint).not.toBeNull();
    const point = await midpoint();
    await page.mouse.dblclick(point.x, point.y);
    await page.getByLabel('Edit object text').fill('Connection label');
    await page.getByLabel('Edit object text').press('Control+Enter');
    await page.getByLabel('Opacity').fill('0.5');
    const svg = (await file('svg')).toString();
    expect(svg).toContain('Connection label');
    expect(svg).toContain('opacity="0.5"');
  });
  await check('PNG and JSON export produce usable files', async () => {
    const png = await file('png');
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const json = JSON.parse(await file('json'));
    expect(json.format).toBe('syncteam');
    expect(json.objects.length).toBeGreaterThan(0);
  });
  await page.screenshot({ path: resolve(dir, 'audit-desktop.png') });
} finally {
  await a.setOffline(false).catch(() => {});
  const report = {
    date: new Date().toISOString(),
    base,
    board,
    results,
    errors,
    passed: results.filter((r) => r.status === 'passed').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
  await writeFile(resolve(dir, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, errors }));
  if (report.failed || errors.length) process.exitCode = 1;
  await browser.close();
}
