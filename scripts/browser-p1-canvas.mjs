import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.BASE_URL ?? 'http://localhost:5173';
const dir = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/p1-canvas-verification');
await mkdir(dir, { recursive: true });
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
const checks = [],
  errors = [];
for (const p of [page, peer]) p.on('pageerror', (e) => errors.push(e.message));
const button = (label, p = page) => p.getByRole('button', { name: label, exact: true });
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function signup(p, name) {
  await p.goto(`${base}/signup`);
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Email address').fill(`p1-${name}-${Date.now()}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('P1 isolated test passphrase');
  await button('Create your account', p).click();
  await expect(button('Create a new canvas', p)).toBeVisible();
}
async function synced(p = page) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 20000 });
}
async function objects(p = page) {
  await button('Export canvas', p).click();
  const download = p.waitForEvent('download');
  await button('JSON · local backup', p).click();
  return JSON.parse(await readFile(await (await download).path(), 'utf8')).objects;
}
async function point(o, p = page) {
  return p.evaluate((o) => {
    const stage = window.Konva.stages[0];
    const bounds = stage.content.getBoundingClientRect();
    return {
      x: bounds.left + stage.x() + (o.x + o.w / 2) * stage.scaleX(),
      y: bounds.top + stage.y() + (o.y + o.h / 2) * stage.scaleY(),
    };
  }, o);
}
async function drag(start, end, during) {
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  if (during) await during();
  await page.mouse.up();
}
async function draw(x, y, w = 160, h = 120) {
  await button('Rectangle').click();
  await drag({ x, y }, { x: x + w, y: y + h });
}
const hidden = async () => {
  await expect(page.locator('.toolbar')).toBeHidden();
  await expect(page.locator('.properties')).toBeHidden();
};
const panelsVisible = async () => {
  await expect(page.locator('.toolbar')).toBeVisible();
  await expect(page.locator('.properties')).toBeVisible();
};

let passed = false;
try {
  await Promise.all([signup(page, 'Owner'), signup(peer, 'Teammate')]);
  await button('Create a new canvas').click();
  await synced();
  const boardUrl = page.url();
  const boardId = new URL(boardUrl).pathname.split('/').at(-1);
  await button('Share canvas').click();
  await button('Copy link').click();
  const link = await page.getByLabel('Shareable invite link').inputValue();
  await button('Close dialog').click();
  await peer.goto(link);
  await synced(peer);

  await check(
    'The shape library auto-closes, and panels hide and return around a move or resize',
    async () => {
      await button('Flowchart shapes').click();
      await expect(page.locator('.shape-library')).toBeVisible();
      await page.mouse.click(980, 680);
      await expect(page.locator('.shape-library')).toHaveCount(0);
      await button('Flowchart shapes').click();
      await page
        .locator('.shape-library')
        .getByRole('button', { name: 'Process', exact: true })
        .click();
      await expect(page.locator('.shape-library')).toHaveCount(0);
      await drag({ x: 380, y: 300 }, { x: 540, y: 420 });
      await draw(740, 320);
      const [first] = await objects();
      const start = await point(first);
      await drag(start, { x: start.x + 30, y: start.y + 20 }, hidden);
      await panelsVisible();
      expect((await objects())[0].x).toBe(first.x + 30);
      const handle = await page.evaluate(() => {
        const stage = window.Konva.stages[0];
        const bounds = stage.content.getBoundingClientRect();
        const p = stage.findOne('.bottom-right').getAbsolutePosition();
        return { x: bounds.left + p.x, y: bounds.top + p.y };
      });
      await drag(handle, { x: handle.x + 40, y: handle.y + 30 }, hidden);
      await panelsVisible();
      const [changed] = await objects();
      expect(changed.w).toBeGreaterThan(first.w);
    },
  );

  await check(
    'Groups sync and reload, move as a unit, duplicate independently, and ungroup',
    async () => {
      const [first, second] = await objects();
      await page.keyboard.press('Escape');
      const a = await point(first),
        b = await point(second);
      await page.mouse.click(a.x, a.y);
      await page.keyboard.down('Shift');
      await page.mouse.click(b.x, b.y);
      await page.keyboard.up('Shift');
      await button('Group selected').click();
      const [groupedA, groupedB] = await objects();
      expect(groupedA.groupId).toBeTruthy();
      expect(groupedA.groupId).toBe(groupedB.groupId);
      await synced();
      await expect
        .poll(async () => (await objects(peer)).map((o) => o.groupId))
        .toEqual([groupedA.groupId, groupedA.groupId]);
      await page.reload();
      await synced();
      const start = await point(groupedA);
      await drag(start, { x: start.x + 20, y: start.y + 10 });
      expect((await objects()).map((o) => o.x)).toEqual([first.x + 20, second.x + 20]);
      await page.keyboard.press('Control+d');
      const copied = await objects();
      expect(copied).toHaveLength(4);
      expect(copied[2].groupId).toBeTruthy();
      expect(copied[2].groupId).toBe(copied[3].groupId);
      expect(copied[2].groupId).not.toBe(groupedA.groupId);
      await button('Undo').click();
      const [remaining] = await objects();
      const p = await point(remaining);
      await page.mouse.click(p.x, p.y);
      await button('Ungroup selected').click();
      expect((await objects()).map((o) => o.groupId)).toEqual([undefined, undefined]);
    },
  );

  await check(
    'Smart guides appear during a near alignment and snap the saved geometry',
    async () => {
      await button('Smart alignment guides').click();
      await page.keyboard.press('Escape');
      const [a, b] = await objects();
      const p = await point(a);
      await drag(p, { x: p.x + 15, y: p.y + b.y - a.y + 3 }, async () => {
        await expect
          .poll(() => page.evaluate(() => window.Konva.stages[0].find('.alignment-guide').length))
          .toBeGreaterThan(0);
      });
      expect((await objects())[0].y).toBeCloseTo(b.y);
      expect(
        await page.evaluate(() => window.Konva.stages[0].find('.alignment-guide').length),
      ).toBe(0);
    },
  );

  await check(
    'Teammates see editing separately from selection, and the label clears on finish',
    async () => {
      const [, shape] = await objects();
      const p = await point(shape);
      await page.mouse.dblclick(p.x, p.y);
      const input = page.getByLabel('Edit object text');
      await expect(input).toBeFocused();
      const label = () =>
        peer.evaluate(() => window.Konva.stages[0].findOne('.peer-editing-label')?.text());
      await expect.poll(label).toBe('Owner is editing');
      await input.fill('Checkpoint label');
      await input.press('Control+Enter');
      await expect.poll(label).toBeUndefined();
      await synced();
    },
  );

  await check(
    'An automatic checkpoint previews and restores across two editors, with local undo',
    async () => {
      const checkpoint = await objects();
      await Promise.all([
        button('Back to canvases').click(),
        button('Back to canvases', peer).click(),
      ]);
      const { accessToken } = await page.evaluate(async () => {
        const response = await fetch('/api/v1/auth/refresh', { method: 'POST' });
        if (!response.ok) throw new Error('Could not refresh the test session');
        return response.json();
      });
      await expect
        .poll(
          async () => {
            return page.evaluate(
              async ({ boardId, accessToken }) => {
                const response = await fetch(`/api/v1/boards/${boardId}/versions`, {
                  headers: { Authorization: `Bearer ${accessToken}` },
                });
                return (await response.json()).versions?.length ?? 0;
              },
              { boardId, accessToken },
            );
          },
          { timeout: 60000, intervals: [1500, 3000] },
        )
        .toBeGreaterThan(0);
      await Promise.all([page.goto(boardUrl), peer.goto(boardUrl)]);
      await Promise.all([synced(), synced(peer)]);
      await draw(920, 560, 125, 85);
      await synced();
      expect(await objects()).toHaveLength(3);
      await button('Version history').click();
      const preview = page.getByRole('img', { name: 'Preview of the selected canvas checkpoint' });
      await expect.poll(() => preview.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      await button('Restore checkpoint').click();
      const confirmRestore = page.getByRole('alertdialog', { name: 'Restore checkpoint?' });
      const history = page.locator('[role="dialog"][aria-label="Version history"]');
      await expect(history.locator('xpath=..')).toHaveJSProperty('inert', true);
      await page.keyboard.press('Escape');
      await expect(confirmRestore).toHaveCount(0);
      await expect(history).toBeVisible();
      await expect(history.locator('xpath=..')).toHaveJSProperty('inert', false);
      await expect(button('Restore checkpoint')).toBeFocused();
      await expect(page.locator('#root')).toHaveJSProperty('inert', true);
      await button('Restore checkpoint').click();
      await page
        .getByRole('alertdialog', { name: 'Restore checkpoint?' })
        .getByRole('button', { name: 'Restore checkpoint', exact: true })
        .click();
      await synced();
      await expect(page.locator('#root')).toHaveJSProperty('inert', false);
      expect(await objects()).toEqual(checkpoint);
      await expect.poll(() => objects(peer)).toEqual(checkpoint);
      await button('Undo').click();
      expect(await objects()).toHaveLength(3);
    },
  );

  expect(errors).toEqual([]);
  passed = true;
} finally {
  await writeFile(
    resolve(dir, 'results.json'),
    JSON.stringify({ passed, checks, errors }, null, 2),
  );
  await browser.close();
}
