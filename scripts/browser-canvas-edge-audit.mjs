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
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  permissions: ['clipboard-read', 'clipboard-write'],
});
const page = await context.newPage();
page.setDefaultTimeout(8000);
const results = [],
  errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const button = (name, p = page) => p.getByRole('button', { name, exact: true });
async function signup(p, name) {
  await p.goto(`${base}/signup`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Email address').fill(`edge-${name}-${Date.now()}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('canvas edge audit password');
  await button('Create your account', p).click();
  await expect(button('Create a new canvas', p)).toBeVisible();
}
async function objects() {
  await button('Export canvas').click();
  const pending = page.waitForEvent('download');
  await button('JSON · local backup').click();
  return JSON.parse(await readFile(await (await pending).path(), 'utf8')).objects;
}
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, status: 'passed' });
    console.log(`PASS ${name}`);
  } catch (e) {
    results.push({
      name,
      status: 'failed',
      details: e.message.replace(
        /data:image\/png;base64,[A-Za-z0-9+/=]+/g,
        '[canvas image omitted]',
      ),
    });
    console.log(`FAIL ${name}: ${e.message.slice(0, 250)}`);
  }
}
async function clear() {
  await page.keyboard.press('Escape');
  await button('Select').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
}
async function drag(x, y, dx, dy) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
}
async function draw(name, x = 350, y = 320, w = 160, h = 100, library = false) {
  if (library) {
    await button('Flowchart shapes').click();
    await page.locator('.shape-library').getByRole('button', { name, exact: true }).click();
  } else await button(name).click();
  await drag(x, y, w, h);
  return (await objects()).at(-1);
}
async function content() {
  await page.waitForTimeout(180);
  return page
    .locator('.konvajs-content canvas')
    .first()
    .evaluate((c) => c.toDataURL());
}
try {
  await signup(page, 'owner');
  await button('Create a new canvas').click();
  await expect(page.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 20000,
  });
  await check(
    'Choosing a drawing tool edits its default color without recoloring the old selection',
    async () => {
      const rect = await draw('Rectangle');
      await page.getByLabel('Custom fill color').fill('#ee7733');
      await button('Pen').click();
      await page.getByLabel('Custom stroke color').fill('#2255cc');
      expect((await objects()).find((o) => o.id === rect.id).fill).toBe('#ee7733');
      const pen = await draw('Pen', 430, 550, 200, 80);
      expect(pen.stroke).toBe('#2255cc');
      await button('Text').click();
      await page.getByLabel('Custom text color').fill('#228844');
      await page.mouse.click(750, 550);
      await page.getByLabel('Edit object text').fill('Chosen before typing');
      await page.getByLabel('Edit object text').press('Control+Enter');
      expect((await objects()).find((o) => o.type === 'text').textColor).toBe('#228844');
    },
  );
  await check('Multiple selected shapes resize and rotate', async () => {
    await clear();
    await draw('Rectangle');
    await draw('Ellipse', 700, 320);
    await page.keyboard.down('Shift');
    await page.mouse.click(420, 360);
    await page.keyboard.up('Shift');
    await drag(860, 420, 80, 50);
    let data = await objects();
    expect(data.every((o) => o.w > 175 && o.h > 110)).toBe(true);
    // The transformed group bounds are approximately x350..940, y320..470.
    await drag(645, 268, 100, 55);
    data = await objects();
    expect(data.every((o) => Math.abs(o.rotation) > 5)).toBe(true);
  });
  await check('Larger standalone text remains visible after changing font size', async () => {
    await clear();
    await button('Text').click();
    await page.mouse.click(420, 330);
    await page.getByLabel('Edit object text').fill('Large text');
    await page.getByLabel('Edit object text').press('Control+Enter');
    await page.getByLabel('Custom text color').fill('#bb2277');
    await page.getByLabel('Text size').fill('40');
    await page.getByLabel('Text size').press('Tab');
    await expect
      .poll(async () =>
        page
          .locator('.konvajs-content canvas')
          .first()
          .evaluate((c) => {
            const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            let count = 0;
            for (let i = 0; i < data.length; i += 4)
              if (
                Math.abs(data[i] - 187) < 3 &&
                Math.abs(data[i + 1] - 34) < 3 &&
                Math.abs(data[i + 2] - 119) < 3 &&
                data[i + 3] > 240
              )
                count++;
            return count;
          }),
      )
      .toBeGreaterThan(20);
  });
  await check('Line resize changes saved endpoints', async () => {
    await clear();
    const line = await draw('Line', 420, 330, 200, 120, true);
    await drag(620, 450, 80, 40);
    const after = (await objects())[0];
    expect(after.w).toBeGreaterThan(line.w + 30);
    expect(after.h).toBeGreaterThan(line.h + 15);
  });
  await check('Fit to content includes lines drawn backwards', async () => {
    try {
      await clear();
      const line = await draw('Line', 1100, 500, -760, -150, true);
      await button('Fit to content').click();
      const points = await page.locator('.canvas-shell').evaluate((el, o) => {
        const style = getComputedStyle(el),
          [vx, vy] = style.backgroundPosition.split(' ').map(parseFloat),
          scale = parseFloat(style.backgroundSize) / 20;
        return [
          [vx + o.x * scale, vy + o.y * scale],
          [vx + (o.x + o.w) * scale, vy + (o.y + o.h) * scale],
        ];
      }, line);
      expect(points.every(([x, y]) => x >= 0 && x <= 1440 && y >= 0 && y <= 924)).toBe(true);
    } finally {
      await page.reload();
      await expect(page.locator('.sync-status')).toContainText('All changes synced', {
        timeout: 20000,
      });
    }
  });
  await clear();
  await draw('Rectangle');
  await draw('Ellipse', 750, 320);
  await button('Arrow').click();
  await drag(420, 360, 400, 0);
  const edge = (await objects()).find((object) => object.type === 'arrow');
  const edgePoint = () =>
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
  await expect.poll(edgePoint).not.toBeNull();
  const point = await edgePoint();
  await page.mouse.dblclick(point.x, point.y);
  await page.getByLabel('Edit object text').fill('Connector label');
  await page.getByLabel('Edit object text').press('Control+Enter');
  await check('Arrow label bold/italic changes rendered text', async () => {
    const before = await content();
    await button('Bold').click();
    await button('Italic').click();
    const data = (await objects()).find((o) => o.type === 'arrow');
    expect(data.bold && data.italic).toBe(true);
    expect(await content()).not.toBe(before);
  });
  await check('Arrow label editing opens over the label', async () => {
    await page.mouse.dblclick(630, 353);
    const area = page.getByLabel('Edit object text');
    await expect(area).toBeVisible();
    const box = await area.boundingBox();
    expect(Math.abs(box.x + box.width / 2 - 630)).toBeLessThan(25);
    await area.press('Control+Enter');
  });
  if (await page.getByLabel('Edit object text').isVisible())
    await page.getByLabel('Edit object text').press('Control+Enter');
  await check('Copy and paste across canvases in one tab', async () => {
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await button('Back to canvases').click();
    await button('Create a new canvas').click();
    await expect(page.locator('.sync-status')).toContainText('All changes synced', {
      timeout: 20000,
    });
    await button('Select').click();
    await page.keyboard.press('Control+v');
    expect(await objects()).toHaveLength(3);
  });
  await check('Viewer cannot change canvas colors', async () => {
    await button('Share canvas').click();
    await page.getByLabel('Invite role').selectOption('viewer');
    await button('Copy link').click();
    const link = await page.getByLabel('Shareable invite link').inputValue();
    await button('Close dialog').click();
    const viewerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
      viewer = await viewerContext.newPage();
    viewer.setDefaultTimeout(8000);
    try {
      await signup(viewer, 'viewer');
      await viewer.goto(link);
      await expect(viewer.locator('.board-access')).toHaveText('View only');
      await expect(viewer.getByLabel('Custom fill color')).toBeDisabled();
      await expect(viewer.getByLabel('Stroke color', { exact: true })).toBeDisabled();
      await expect(button('Rectangle', viewer)).toBeDisabled();
    } finally {
      await viewerContext.close();
    }
  });
  await check('Keyboard shortcut help opens and closes', async () => {
    await button('Keyboard shortcuts').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await button('Close dialog').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  await page.screenshot({ path: resolve(dir, 'colors-desktop.png') });
} finally {
  const report = {
    date: new Date().toISOString(),
    base,
    results,
    errors,
    passed: results.filter((r) => r.status === 'passed').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
  await writeFile(resolve(dir, 'edge-results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, errors }));
  if (report.failed || errors.length) process.exitCode = 1;
  await browser.close();
}
