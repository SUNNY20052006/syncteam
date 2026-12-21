import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { browserArgs } from './browser-options.mjs';

const base = process.env.BASE_URL ?? 'http://localhost:5173';
const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/dashboard-templates');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ downloadsPath: resolve('.tmp'), args: browserArgs() });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
const page = await context.newPage();
const errors = [],
  checks = [];
page.on('pageerror', (error) => errors.push(error.message));
const button = (name) => page.getByRole('button', { name, exact: true });
const feature = () => page.locator('.template-section').getAttribute('data-featured-template');
const next = { brainstorm: 'flow', flow: 'sprint', sprint: 'brainstorm' };
const synced = () =>
  expect(page.locator('.sync-status')).toContainText('All changes synced', { timeout: 30000 });
async function backup() {
  await button('Export canvas').click();
  const download = page.waitForEvent('download');
  await button('JSON · local backup').click();
  return JSON.parse(await readFile(await (await download).path(), 'utf8')).objects;
}
async function back(expected) {
  await button('Back to dashboard').click();
  await expect(page.locator('.template-section')).toHaveAttribute(
    'data-featured-template',
    expected,
  );
}
const email = `templates-${Date.now()}@example.com`,
  password = 'isolated template test password';
let passed = false;
try {
  await page.goto(base + '/signup');
  await page.getByLabel('Your name').fill('Template review');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button('Create your account').click();
  await expect(page.locator('.template-section')).toHaveAttribute(
    'data-featured-template',
    'brainstorm',
  );
  const ids = [];
  for (const [kind, name, count] of [
    ['brainstorm', 'Brainstorm', 4],
    ['flow', 'Flowchart', 9],
    ['sprint', 'Sprint planning', 13],
  ]) {
    expect(await feature()).toBe(kind);
    await page.getByTitle(`Create ${name} canvas`, { exact: true }).click();
    await expect(page.locator('.canvas-shell')).toHaveAttribute(
      'data-object-count',
      String(count),
      { timeout: 30000 },
    );
    await synced();
    const objects = await backup();
    ids.push(new URL(page.url()).pathname);
    expect(new Set(objects.map((o) => o.id)).size).toBe(count);
    if (kind === 'brainstorm') {
      expect(objects.filter((o) => o.type === 'sticky')).toHaveLength(3);
      expect(objects.map((o) => o.text).join(' ')).toContain('What are we');
    } else if (kind === 'flow') {
      const connectors = objects.filter((o) => o.type === 'connector');
      expect(connectors).toHaveLength(3);
      for (const connector of connectors) {
        expect(objects.some((o) => o.id === connector.fromId)).toBe(true);
        expect(objects.some((o) => o.id === connector.toId)).toBe(true);
      }
    } else {
      const text = objects.map((o) => o.text);
      for (const label of [
        'To do',
        'Doing',
        'Done',
        'Define the goal',
        'Pick a first step',
        'Build a small version',
        'Ask for feedback',
        'Share the result',
        'Celebrate the win',
      ])
        expect(text).toContain(label);
      expect(objects.filter((o) => o.type === 'sticky')).toHaveLength(6);
      const note = objects.find((o) => o.text === 'Define the goal');
      const point = await page.evaluate((id) => {
        const stage = window.Konva.stages[0],
          bounds = stage.findOne(`#${id}`).getClientRect(),
          canvas = stage.container().getBoundingClientRect();
        return {
          x: canvas.x + bounds.x + bounds.width / 2,
          y: canvas.y + bounds.y + bounds.height / 2,
        };
      }, note.id);
      await page.mouse.dblclick(point.x, point.y);
      await page.getByLabel('Edit object text').fill('Ship the first milestone');
      await page.getByLabel('Edit object text').press('Control+Enter');
      await synced();
      expect((await backup()).find((o) => o.id === note.id).text).toBe('Ship the first milestone');
      await button('Rectangle').click();
      await page.mouse.move(1000, 660);
      await page.mouse.down();
      await page.mouse.move(1130, 740, { steps: 6 });
      await page.mouse.up();
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '14');
      await button('Undo').click();
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '13');
      await button('Redo').click();
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '14');
      await synced();
      await page.screenshot({ path: resolve(out, 'sprint-edited.png') });
    }
    await page.reload();
    await synced();
    const restored = await backup();
    expect(restored).toHaveLength(kind === 'sprint' ? 14 : count);
    for (const object of objects) expect(restored.some((o) => o.id === object.id)).toBe(true);
    if (kind === 'sprint')
      expect(restored.map((o) => o.text)).toContain('Ship the first milestone');
    await back(next[kind]);
    await expect(page.locator('.board-card')).toHaveCount(ids.length);
    const latest = page.locator('.board-card').first();
    await expect(latest.locator('.board-thumbnail img')).toBeVisible();
    await latest.locator('.board-thumbnail img').evaluate((img) => img.decode());
    checks.push(
      `${name} creates distinct editable objects, journals and reloads without duplicate seeding, creates a thumbnail, and advances the next dashboard spotlight`,
    );
  }
  let before = await feature();
  await page.getByTitle('Create Flowchart canvas', { exact: true }).click();
  await synced();
  await page.goBack();
  await expect(page.locator('.template-section')).toHaveAttribute(
    'data-featured-template',
    next[before],
  );
  before = await feature();
  await page.reload();
  await expect(page.locator('.template-section')).toHaveAttribute(
    'data-featured-template',
    next[before],
  );
  before = await feature();
  await page.getByRole('button', { name: /^Account menu for / }).click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await button('Sign in').click();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button('Sign in').click();
  await expect(page.locator('.template-section')).toHaveAttribute(
    'data-featured-template',
    next[before],
  );
  checks.push(
    'Browser Back, reload and subsequent password sign-in each advance exactly once using the same account’s saved rotation',
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width, height] of [
    [1440, 960],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.move(0, 0);
    await page.screenshot({ path: resolve(out, `dashboard-${width}.png`), fullPage: true });
    const current = await feature();
    for (const [label, state] of [
      ['Recently opened', 'recent'],
      ['Archived', 'archived'],
    ]) {
      await button(label).click();
      await page.evaluate(() => scrollTo(0, 0));
      await page.evaluate(() => document.activeElement?.blur());
      expect(await feature()).toBe(current);
      await page.screenshot({
        path: resolve(out, `dashboard-${state}-${width}.png`),
        fullPage: true,
      });
    }
    await page.getByRole('button', { name: /^All canvases/ }).click();
  }
  await expect(page.locator('.sidebar-account')).toHaveCount(0);
  await expect(
    page.locator('.dashboard-heading').getByRole('button', { name: 'Create a new canvas' }),
  ).toHaveCount(1);
  expect(errors).toEqual([]);
  passed = true;
} finally {
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify({ passed, checks, errors }, null, 2),
  );
  for (const check of checks) console.log('PASS ' + check);
  await browser.close();
}
