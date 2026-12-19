import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { browserArgs } from './browser-options.mjs';

const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/canvas-layers');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: browserArgs(), downloadsPath: resolve('.tmp') });
const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const peerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const owner = await ownerContext.newPage(),
  peer = await peerContext.newPage();
const errors = [],
  checks = [];
for (const page of [owner, peer]) page.on('pageerror', (error) => errors.push(error.message));
const button = (name, page = owner) => page.getByRole('button', { name, exact: true });
const synced = (page = owner) =>
  expect(page.locator('.sync-status')).toContainText('All changes synced', { timeout: 30000 });
async function signup(page, name) {
  await page.goto(`${process.env.BASE_URL ?? 'http://localhost:5173'}/signup`);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email address').fill(`layer-${name}-${Date.now()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('isolated layer browser test password');
  await button('Create your account', page).click();
  await expect(button('Create a new canvas', page)).toBeVisible();
}
async function objects(page = owner) {
  await button('Export canvas', page).click();
  const pending = page.waitForEvent('download');
  await button('JSON · local backup', page).click();
  return JSON.parse(await readFile(await (await pending).path(), 'utf8')).objects;
}
const renderedOrder = (page) =>
  page.evaluate(
    () =>
      window.Konva?.stages?.[0]
        ?.find('Group')
        .map((node) => node.id())
        .filter(Boolean) ?? [],
  );
async function order(expected) {
  for (const page of [owner, peer]) {
    await expect.poll(() => renderedOrder(page), { timeout: 15000 }).toEqual(expected);
    await synced(page);
  }
}
const pixel = (page) =>
  page
    .locator('.konvajs-content canvas')
    .first()
    .evaluate((canvas) => {
      const rect = canvas.getBoundingClientRect(),
        ratio = canvas.width / rect.width;
      return [
        ...canvas
          .getContext('2d')
          .getImageData(
            Math.floor((420 - rect.x) * ratio),
            Math.floor((380 - rect.y) * ratio),
            1,
            1,
          ).data,
      ].slice(0, 3);
    });
async function visibleColor(expected) {
  for (const page of [owner, peer]) await expect.poll(() => pixel(page)).toEqual(expected);
}
async function draw(x, y, color, count) {
  await button('Rectangle').click();
  await owner.mouse.move(x, y);
  await owner.mouse.down();
  await owner.mouse.move(x + 240, y + 180, { steps: 8 });
  await owner.mouse.up();
  await button(`Fill ${color}`).click();
  await expect(owner.locator('.canvas-shell')).toHaveAttribute('data-object-count', String(count));
  await synced();
  return (await objects()).at(-1).id;
}
let passed = false;
try {
  await Promise.all([signup(owner, 'Owner'), signup(peer, 'Peer')]);
  await button('Create a new canvas').click();
  await synced();
  await button('Share canvas').click();
  await button('Copy link').click();
  const invite = await owner.getByLabel('Shareable invite link').inputValue();
  await button('Close dialog').click();
  await peer.goto(invite);
  await synced(peer);
  const bottom = await draw(300, 260, '#7edcb5', 1);
  const middle = await draw(340, 300, '#ffdc58', 2);
  const top = await draw(380, 340, '#f5a1d0', 3);
  await order([bottom, middle, top]);
  await visibleColor([245, 161, 208]);

  await button('Send backward').click();
  await order([bottom, top, middle]);
  await visibleColor([255, 220, 88]);
  await button('Bring forward').click();
  await order([bottom, middle, top]);
  await visibleColor([245, 161, 208]);
  checks.push(
    'Three overlapping objects: backward crosses only the middle layer; forward restores it; actual pixels and two browsers agree',
  );

  await button('Select').click();
  await owner.mouse.click(320, 280);
  await button('Bring forward').click();
  await order([middle, bottom, top]);
  await visibleColor([245, 161, 208]);
  await button('Bring forward').click();
  await order([middle, top, bottom]);
  await visibleColor([126, 220, 181]);
  await button('Undo').click();
  await order([middle, bottom, top]);
  await button('Undo').click();
  await order([bottom, middle, top]);
  await button('Redo').click();
  await order([middle, bottom, top]);
  await button('Redo').click();
  await order([middle, top, bottom]);
  checks.push(
    'Forward takes two clicks to cross two layers; each click has its own undo/redo step',
  );

  await button('Bring forward').click();
  await order([middle, top, bottom]);
  await button('Send backward').click();
  await order([middle, bottom, top]);
  await button('Send backward').click();
  await order([bottom, middle, top]);
  await button('Send backward').click();
  await order([bottom, middle, top]);
  checks.push(
    'Boundary clicks keep the current stack; repeated backward clicks move one layer at a time',
  );

  await owner.keyboard.down('Shift');
  await owner.mouse.click(600, 500);
  await owner.keyboard.up('Shift');
  await button('Bring forward').click();
  await order([middle, bottom, top]);
  await button('Send backward').click();
  await order([bottom, top, middle]);
  checks.push(
    'Multiple selected objects preserve their relative order while crossing adjacent unselected layers',
  );
  const expected = [bottom, top, middle];
  expect((await objects()).map((object) => object.id)).toEqual(expected);
  expect((await objects(peer)).map((object) => object.id)).toEqual(expected);
  await owner.screenshot({ path: resolve(out, 'overlapping-layers.png') });
  await Promise.all([owner.reload(), peer.reload()]);
  await order(expected);
  expect((await objects()).map((object) => object.id)).toEqual(expected);
  checks.push('Exported order and durable reload retain exactly the same stack on both accounts');
  expect(errors).toEqual([]);
  passed = true;
  for (const check of checks) console.log(`PASS ${check}`);
} finally {
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify({ passed, checks, errors }, null, 2),
  );
  await browser.close();
}
