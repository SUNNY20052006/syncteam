import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const dir = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/canvas-fixes-verification');
await mkdir(dir, { recursive: true });
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const contexts = await Promise.all(
  [0, 1].map(() =>
    browser.newContext({
      viewport: { width: 1440, height: 1000 },
      permissions: ['clipboard-read', 'clipboard-write'],
    }),
  ),
);
const [page, peer] = await Promise.all(contexts.map((c) => c.newPage()));
const results = [],
  errors = [];
let passed = false;
for (const p of [page, peer]) {
  p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => errors.push(e.message));
}
const btn = (name, p = page) => p.getByRole('button', { name, exact: true });
async function signup(p, name) {
  await p.goto(`${base}/signup`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Email address').fill(`fixes-${name}-${Date.now()}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('canvas fixes browser test password');
  await btn('Create your account', p).click();
  await expect(btn('Create a new canvas', p)).toBeVisible();
}
async function file(format, p = page) {
  await btn('Export canvas', p).click();
  const pending = p.waitForEvent('download');
  await btn(format === 'json' ? 'JSON · local backup' : 'SVG · entire canvas', p).click();
  return readFile(await (await pending).path());
}
async function objects(p = page) {
  return JSON.parse(await file('json', p)).objects;
}
async function synced(p = page) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 20000 });
}
async function check(name, fn) {
  await fn();
  results.push({ name, passed: true });
  console.log(`PASS ${name}`);
}
async function clear() {
  await page.keyboard.press('Escape');
  await btn('Select').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
}
async function drag(a, b, p = page) {
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move(b.x, b.y, { steps: 12 });
  await p.mouse.up();
}
async function screen(o, rx = 0.5, ry = 0.5, p = page) {
  return p.locator('.canvas-shell').evaluate(
    (el, { o, rx, ry }) => {
      const s = getComputedStyle(el),
        r = el.getBoundingClientRect(),
        [x, y] = s.backgroundPosition.split(' ').map(parseFloat),
        z = parseFloat(s.backgroundSize) / 20;
      return { x: r.x + x + (o.x + o.w * rx) * z, y: r.y + y + (o.y + o.h * ry) * z };
    },
    { o, rx, ry },
  );
}
async function draw(name, x = 420, y = 330, w = 200, h = 120, library = false) {
  if (library) {
    await btn('Flowchart shapes').click();
    await page.locator('.shape-library').getByRole('button', { name, exact: true }).click();
  } else await btn(name).click();
  await drag({ x, y }, { x: x + w, y: y + h });
  return (await objects()).at(-1);
}
async function peerMatches() {
  await synced();
  await synced(peer);
  await expect
    .poll(async () => JSON.stringify(await objects(peer)))
    .toBe(JSON.stringify(await objects()));
}
async function coloredBounds(color) {
  return page
    .locator('.konvajs-content canvas')
    .first()
    .evaluate(async (c, color) => {
      // Konva batches its paint on animation frames after the React control update.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data,
        rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
      let minX = c.width,
        maxX = -1,
        minY = c.height,
        maxY = -1,
        count = 0;
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4;
          if (d[i + 3] > 240 && rgb.every((v, j) => Math.abs(d[i + j] - v) < 3)) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
            count++;
          }
        }
      return { minX, maxX, minY, maxY, count };
    }, color);
}
try {
  await Promise.all([signup(page, 'owner'), signup(peer, 'peer')]);
  await btn('Create a new canvas').click();
  await synced();
  await btn('Share canvas').click();
  await btn('Copy link').click();
  const invite = await page.getByLabel('Shareable invite link').inputValue();
  await btn('Close dialog').click();
  await peer.goto(invite);
  await synced(peer);
  await check('Line drag, resize, undo/redo and reload persist and synchronize', async () => {
    let line = await draw('Line', 420, 330, 200, 120, true);
    let pt = await screen(line);
    await drag(pt, { x: pt.x + 50, y: pt.y + 30 });
    let moved = (await objects())[0];
    expect(moved.x).toBeCloseTo(line.x + 50);
    expect(moved.y).toBeCloseTo(line.y + 30);
    const corner = await screen(moved, 1, 1);
    await drag(corner, { x: corner.x + 70, y: corner.y + 40 });
    const resized = (await objects())[0];
    expect(resized.w).toBeGreaterThan(250);
    expect(resized.h).toBeGreaterThan(145);
    await btn('Undo').click();
    expect((await objects())[0]).toMatchObject({ x: moved.x, y: moved.y, w: moved.w, h: moved.h });
    await btn('Redo').click();
    expect((await objects())[0]).toMatchObject({
      x: resized.x,
      y: resized.y,
      w: resized.w,
      h: resized.h,
    });
    await peerMatches();
    await page.reload();
    await synced();
    expect((await objects())[0]).toMatchObject({
      x: resized.x,
      y: resized.y,
      w: resized.w,
      h: resized.h,
    });
  });
  await check('Line rotation is saved as actual endpoints and survives reload', async () => {
    const line = (await objects())[0],
      pt = await screen(line);
    await page.mouse.click(pt.x, pt.y);
    const top = await screen(line, 0.5, 0);
    await drag({ x: top.x, y: top.y - 52 }, { x: top.x + 100, y: top.y + 20 });
    const rotated = (await objects())[0];
    expect(rotated.rotation).toBe(0);
    expect(Math.abs(rotated.w - line.w) + Math.abs(rotated.h - line.h)).toBeGreaterThan(30);
    await peerMatches();
    await page.reload();
    await synced();
    expect((await objects())[0]).toMatchObject({
      x: rotated.x,
      y: rotated.y,
      w: rotated.w,
      h: rotated.h,
    });
  });
  await check('Horizontal, vertical, and backward lines can resize and move', async () => {
    await clear();
    let horizontal = await draw('Line', 420, 330, 200, 0, true);
    await drag({ x: 621, y: 330 }, { x: 691, y: 330 });
    horizontal = (await objects())[0];
    expect(horizontal.w).toBeGreaterThan(260);
    expect(horizontal.h).toBeCloseTo(0);
    let vertical = await draw('Line', 800, 330, 0, 160, true);
    await drag({ x: 800, y: 491 }, { x: 800, y: 551 });
    vertical = (await objects()).at(-1);
    expect(vertical.h).toBeGreaterThan(210);
    expect(vertical.w).toBeCloseTo(0);
    let backward = await draw('Line', 1000, 700, -200, -120, true);
    await drag({ x: 1001, y: 701 }, { x: 1071, y: 741 });
    backward = (await objects()).at(-1);
    expect(backward.w).toBeLessThan(-240);
    expect(backward.h).toBeLessThan(-145);
    const pt = await screen(backward);
    await drag(pt, { x: pt.x + 20, y: pt.y + 15 });
    expect((await objects()).at(-1)).toMatchObject({ x: backward.x + 20, y: backward.y + 15 });
    await peerMatches();
  });
  let pen;
  await check(
    'Pen resizing scales every point, matches rendered pixels, and persists',
    async () => {
      await clear();
      await btn('Pen').click();
      await page.mouse.move(400, 400);
      await page.mouse.down();
      for (const [x, y] of [
        [440, 410],
        [500, 430],
        [560, 500],
      ])
        await page.mouse.move(x, y, { steps: 5 });
      await page.mouse.up();
      await btn('Select').click();
      await page.getByLabel('Custom stroke color').fill('#1133cc');
      const before = (await objects())[0];
      const pt = await screen(before, 1, 1);
      await drag(pt, { x: pt.x + 100, y: pt.y + 70 });
      pen = (await objects())[0];
      const sx = pen.w / before.w,
        sy = pen.h / before.h;
      expect(sx).toBeGreaterThan(1.4);
      expect(sy).toBeGreaterThan(1.4);
      for (let i = 0; i < before.points.length; i++)
        expect(pen.points[i]).toBeCloseTo(before.points[i] * (i % 2 ? sy : sx));
      const pixels = await coloredBounds('#1133cc');
      const end = await screen(pen, 1, 1);
      const shell = await page.locator('.canvas-shell').boundingBox();
      expect(pixels.maxX).toBeGreaterThan(end.x - shell.x - 6);
      expect(pixels.maxY).toBeGreaterThan(end.y - shell.y - 6);
      await peerMatches();
      await page.reload();
      await synced();
      expect((await objects())[0].points).toEqual(pen.points);
    },
  );
  let connector, wrapped;
  await check(
    'Saved connector bold/italic and left/right alignment visibly render and sync',
    async () => {
      await clear();
      await synced();
      await page.evaluate(() =>
        sessionStorage.setItem(`syncteam-template:${location.pathname.split('/').at(-1)}`, 'flow'),
      );
      await page.reload();
      await synced();
      await expect
        .poll(async () => (await objects()).filter((o) => o.type === 'connector').length)
        .toBe(3);
      await page.reload();
      await synced();
      const chart = await objects();
      connector = chart.find((o) => o.type === 'connector');
      const source = chart.find((o) => o.id === connector.fromId);
      const target = chart.find((o) => o.id === connector.toId);
      await page.keyboard.press('Control+a');
      await page.keyboard.down('Shift');
      for (const object of [source, target, connector]) {
        const p = await screen(object);
        await page.mouse.click(p.x, p.y);
      }
      await page.keyboard.up('Shift');
      await page.keyboard.press('Delete');
      expect(await objects()).toHaveLength(3);
      for (const [object, x, y] of [
        [target, 630, 234],
        [source, 180, 124],
      ]) {
        const p = await screen(object);
        await drag(p, { x: p.x + x - object.x, y: p.y + y - object.y });
      }
      const points = await page.evaluate(
        (id) => window.Konva.stages[0].findOne(`#${id}`).getChildren()[0].points(),
        connector.id,
      );
      const center = await screen({
        x: (points[0] + points.at(-2)) / 2,
        y: (points[1] + points.at(-1)) / 2,
        w: 0,
        h: 0,
      });
      await page.mouse.dblclick(center.x, center.y);
      await page.getByLabel('Edit object text').fill('Label');
      await page.getByLabel('Edit object text').press('Control+Enter');
      await page.getByLabel('Text color', { exact: true }).fill('#bb2277');
      await page.getByLabel('Text size').fill('24');
      await page.getByLabel('Text size').press('Tab');
      await btn('Bold').click();
      await btn('Italic').click();
      await btn('Align left').click();
      const left = await coloredBounds('#bb2277');
      expect(left.count).toBeGreaterThan(100);
      await btn('Align right').click();
      await expect
        .poll(async () => (await coloredBounds('#bb2277')).minX - left.minX)
        .toBeGreaterThan(45);
      connector = (await objects()).find((o) => o.id === connector.id);
      expect(connector).toMatchObject({ bold: true, italic: true, align: 'right', fontSize: 24 });
      await peerMatches();
      await page.getByLabel('Opacity').fill('0.45');
      await page.getByLabel('Routing', { exact: true }).selectOption('curved');
      await page.getByLabel('To anchor', { exact: true }).selectOption('bottom');
    },
  );
  await check(
    'SVG preserves specialized paths, curves, labels, opacity and measured wrapping',
    async () => {
      await page.keyboard.press('Escape');
      for (const [i, name] of ['Database', 'Document', 'Input / output'].entries())
        await draw(name, 320 + i * 230, 550, 170, 110, true);
      await draw('Rectangle', 980, 540, 180, 150);
      await page.mouse.dblclick(1070, 610);
      await page
        .getByLabel('Edit object text')
        .fill('A deliberately long label\nwith a second paragraph.');
      await page.getByLabel('Edit object text').press('Control+Enter');
      wrapped = (await objects()).at(-1);
      await page.getByLabel('Opacity').fill('1');
      await page.getByLabel('Text color', { exact: true }).fill('#118833');
      const canvasText = await coloredBounds('#118833');
      expect(canvasText.count).toBeGreaterThan(100);
      await btn('Pen').click();
      await page.mouse.move(350, 810);
      await page.mouse.down();
      for (const [x, y] of [
        [400, 800],
        [450, 820],
        [510, 880],
      ])
        await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.up();
      await btn('Select').click();
      await page.getByLabel('Opacity').fill('0.35');
      const exportedPen = (await objects()).at(-1);
      const svg = (await file('svg')).toString();
      await writeFile(resolve(dir, 'canvas.svg'), svg);
      const details = await page.evaluate(
        ({ svg, connector, wrapped, exportedPen }) => {
          const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
          const groups = [...doc.querySelectorAll('g[data-object-id]')];
          const edge = groups.find((g) => g.getAttribute('data-object-id') === connector.id),
            label = groups.find((g) => g.getAttribute('data-object-id') === wrapped.id),
            pen = groups.find((g) => g.getAttribute('data-object-id') === exportedPen.id);
          return {
            errors: doc.querySelectorAll('parsererror').length,
            edgeOpacity: edge.querySelector('path').getAttribute('opacity'),
            penOpacity: pen.querySelector('path').getAttribute('opacity'),
            penPath: pen.querySelector('path').getAttribute('d'),
            curve: edge.querySelector('path').getAttribute('d'),
            edgeText: edge.querySelector('text')?.textContent,
            bold: edge.querySelector('text')?.getAttribute('font-weight'),
            italic: edge.querySelector('text')?.getAttribute('font-style'),
            wrapped: [...label.querySelectorAll('text')].map((t) => t.textContent),
            paths: groups.filter((g) => g.querySelector('path')).length,
          };
        },
        { svg, connector, wrapped, exportedPen },
      );
      expect(details).toMatchObject({
        errors: 0,
        edgeOpacity: '0.45',
        edgeText: 'Label',
        bold: 'bold',
        italic: 'italic',
        penOpacity: '0.35',
      });
      expect(details.penPath).toMatch(/[QC]/);
      expect(details.curve).toContain(' C');
      expect(details.paths).toBeGreaterThanOrEqual(4);
      expect(details.wrapped.length).toBeGreaterThanOrEqual(3);
      expect(details.wrapped.join(' ').replace(/\s+/g, ' ').trim()).toBe(
        'A deliberately long label with a second paragraph.',
      );
      const raster = await page.evaluate(async (svg) => {
        const image = new Image();
        image.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let minX = canvas.width,
          minY = canvas.height,
          maxX = -1,
          maxY = -1;
        for (let y = 0; y < canvas.height; y++)
          for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4;
            if (
              Math.abs(data[i] - 17) < 3 &&
              Math.abs(data[i + 1] - 136) < 3 &&
              Math.abs(data[i + 2] - 51) < 3
            ) {
              minX = Math.min(minX, x);
              minY = Math.min(minY, y);
              maxX = Math.max(maxX, x);
              maxY = Math.max(maxY, y);
            }
          }
        const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
        const [vx, vy, vw, vh] = root.getAttribute('viewBox').split(' ').map(Number);
        return {
          png: canvas.toDataURL('image/png').split(',')[1],
          text: {
            minX: vx + (minX * vw) / canvas.width,
            minY: vy + (minY * vh) / canvas.height,
            maxX: vx + (maxX * vw) / canvas.width,
            maxY: vy + (maxY * vh) / canvas.height,
          },
        };
      }, svg);
      const view = await page
        .locator('.canvas-shell')
        .evaluate((el) => getComputedStyle(el).backgroundPosition.split(' ').map(parseFloat));
      const textOffsets = {};
      for (const [key, value] of Object.entries(raster.text)) {
        textOffsets[key] = value - (canvasText[key] - (key.endsWith('X') ? view[0] : view[1]));
        expect(Math.abs(textOffsets[key])).toBeLessThan(2);
      }
      await writeFile(
        resolve(dir, 'svg-text-comparison.json'),
        JSON.stringify({ textOffsets, details }, null, 2),
      );
      await writeFile(resolve(dir, 'svg-render.png'), Buffer.from(raster.png, 'base64'));
      await page.screenshot({ path: resolve(dir, 'canvas-render.png') });
      await peerMatches();
    },
  );
  await check('Fit includes actual backward-line and rotated-shape pixels', async () => {
    await clear();
    await draw('Line', 1100, 500, -760, -150, true);
    let rect = await draw('Rectangle', 500, 650, 200, 100);
    const top = await screen(rect, 0.5, 0);
    await drag({ x: top.x, y: top.y - 52 }, { x: top.x + 100, y: top.y + 10 });
    expect(Math.abs((await objects()).at(-1).rotation)).toBeGreaterThan(10);
    await btn('Fit to content').click();
    const bounds = await page
      .locator('.konvajs-content canvas')
      .first()
      .evaluate((c) => {
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let minX = c.width,
          minY = c.height,
          maxX = -1,
          maxY = -1;
        for (let y = 0; y < c.height; y++)
          for (let x = 0; x < c.width; x++)
            if (data[(y * c.width + x) * 4 + 3] > 25) {
              minX = Math.min(minX, x);
              minY = Math.min(minY, y);
              maxX = Math.max(maxX, x);
              maxY = Math.max(maxY, y);
            }
        return { minX, minY, maxX, maxY, width: c.width, height: c.height };
      });
    expect(bounds.minX).toBeGreaterThan(60);
    expect(bounds.minY).toBeGreaterThan(40);
    expect(bounds.maxX).toBeLessThan(bounds.width - 240);
    expect(bounds.maxY).toBeLessThan(bounds.height - 50);
    await page.screenshot({ path: resolve(dir, 'fit-content.png') });
  });
  expect(errors).toHaveLength(0);
  passed = true;
} catch (error) {
  results.push({ name: 'Failed check', passed: false, error: error.stack ?? error.message });
  console.error(error);
  process.exitCode = 1;
  await page.screenshot({ path: resolve(dir, 'failure.png') }).catch(() => {});
} finally {
  await writeFile(
    resolve(dir, 'results.json'),
    JSON.stringify({ date: new Date().toISOString(), base, passed, results, errors }, null, 2),
  );
  console.log(JSON.stringify({ passed, checks: results.length, errors }));
  await browser.close();
}
