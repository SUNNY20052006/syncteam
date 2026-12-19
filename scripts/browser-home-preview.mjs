import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { browserArgs } from './browser-options.mjs';

const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/home-preview-verification');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: browserArgs(), downloadsPath: resolve('.tmp') });
const deadline = setTimeout(() => {
  void browser.close();
}, 120000);
deadline.unref();
const report = { passed: false, checks: [], errors: [] };
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const origin = process.env.BASE_URL ?? 'http://localhost:5173';
const writes = [];
page.on('pageerror', (error) => report.errors.push(error.message));
page.on('request', (request) => {
  if (request.method() !== 'GET' && /\/api\/(boards|assets)/.test(request.url()))
    writes.push(request.url());
});
const object = (p, id) => p.locator(`[data-preview-id="${id}"]`);
const geometry = (locator) =>
  locator.evaluate((element) =>
    Object.fromEntries(
      ['left', 'top', 'width', 'height'].map((key) => [key, parseFloat(element.style[key])]),
    ),
  );
async function drag(p, locator, dx, dy) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 12 });
  await p.mouse.up();
}
const close = (actual, expected, label) => {
  if (Math.abs(actual - expected) > 2)
    throw new Error(`${label}: expected ${expected}, received ${actual}`);
};
try {
  await page.goto(origin);
  const preview = page.getByRole('group', { name: 'Interactive SyncTeam canvas preview' });
  await expect(preview).toBeVisible();
  await expect(page.locator('.home-preview-object')).toHaveCount(6);
  await expect(page.locator('.home-preview-object.is-selected')).toHaveCount(0);
  await expect(page.locator('.preview-resize-handle')).toHaveCount(0);
  await expect(preview.locator('.preview-topbar')).toContainText('Our next big thing');
  const initial = await geometry(object(page, 'plan'));
  const labels = await page.locator('.preview-object-body').allTextContents();
  const colors = await page
    .locator('.preview-object-body')
    .evaluateAll((items) => items.map((item) => getComputedStyle(item).backgroundColor));
  const before = await object(page, 'plan').boundingBox();
  const arrows = await page
    .locator('.preview-flow-lines > path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')));
  await drag(page, object(page, 'plan').locator('.preview-object-body'), 32, -20);
  const moved = await object(page, 'plan').boundingBox();
  close(moved.x - before.x, 32, '90%-scale drag x');
  close(moved.y - before.y, -20, '90%-scale drag y');
  const movedArrows = await page
    .locator('.preview-flow-lines > path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')));
  if (JSON.stringify(arrows) === JSON.stringify(movedArrows))
    throw new Error('Connectors did not follow the shape');
  report.checks.push('Select and move a shape at 90% page scale; connected arrows follow');

  await drag(page, object(page, 'plan').locator('.handle-se'), 30, 18);
  const resized = await object(page, 'plan').boundingBox();
  close(resized.width - moved.width, 30, 'resize width');
  close(resized.height - moved.height, 18, 'resize height');
  for (const [corner, dx, dy] of [
    ['nw', -8, -8],
    ['ne', 8, -8],
    ['sw', -8, 8],
    ['se', 8, 8],
  ]) {
    await object(page, 'note').locator('.preview-object-body').click();
    const prior = await geometry(object(page, 'note'));
    await drag(page, object(page, 'note').locator(`.handle-${corner}`), dx, dy);
    const next = await geometry(object(page, 'note'));
    if (next.width <= prior.width || next.height <= prior.height)
      throw new Error(`${corner} handle did not resize the note`);
  }
  for (const id of ['title', 'idea', 'plan', 'try', 'note', 'next']) {
    await object(page, id).locator('.preview-object-body').click();
    await expect(object(page, id).locator('.preview-object-body')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(object(page, id).locator('.preview-resize-handle')).toHaveCount(4);
  }
  report.checks.push(
    'Resizing changes actual dimensions; all four corners work; all six existing objects are selectable',
  );

  await object(page, 'plan').locator('.preview-object-body').focus();
  const keyboardBefore = await geometry(object(page, 'plan'));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const keyboardAfter = await geometry(object(page, 'plan'));
  close(((keyboardAfter.left - keyboardBefore.left) * 620) / 100, 8, 'keyboard move');
  close(((keyboardAfter.height - keyboardBefore.height) * 400) / 100, 8, 'keyboard resize');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText('Cannot edit this');
  await object(page, 'note').locator('.preview-object-body').dblclick();
  await expect(preview.locator('input, textarea, [contenteditable="true"]')).toHaveCount(0);
  await expect(page.locator('.home-preview-object')).toHaveCount(6);
  if (
    JSON.stringify(labels) !==
    JSON.stringify(await page.locator('.preview-object-body').allTextContents())
  )
    throw new Error('Preview text changed');
  if (
    JSON.stringify(colors) !==
    JSON.stringify(
      await page
        .locator('.preview-object-body')
        .evaluateAll((items) => items.map((item) => getComputedStyle(item).backgroundColor)),
    )
  )
    throw new Error('Preview colors changed');
  if (writes.length) throw new Error('Preview wrote to the board/asset API');
  report.checks.push(
    'Keyboard move/resize works; delete, typing and double-click cannot add/delete/edit text or change colors; no board writes',
  );

  const board = await page.locator('.preview-board').boundingBox();
  for (const [targetX, targetY] of [
    [board.x + board.width + 8, board.y + board.height + 8],
    [board.x - 8, board.y - 8],
  ]) {
    const current = await object(page, 'plan').boundingBox();
    await drag(
      page,
      object(page, 'plan').locator('.preview-object-body'),
      targetX - current.x - current.width / 2,
      targetY - current.y - current.height / 2,
    );
    const result = await geometry(object(page, 'plan'));
    if (
      result.left < 0 ||
      result.top < 0 ||
      result.left + result.width > 100.01 ||
      result.top + result.height > 100.01
    )
      throw new Error('Dragging escaped the preview');
  }
  const handle = await object(page, 'plan').locator('.handle-se').boundingBox();
  await drag(
    page,
    object(page, 'plan').locator('.handle-se'),
    board.x - handle.x - handle.width / 2,
    board.y - handle.y - handle.height / 2,
  );
  const minimum = await geometry(object(page, 'plan'));
  close((minimum.width * 620) / 100, 76, 'minimum width');
  close((minimum.height * 400) / 100, 48, 'minimum height');
  report.checks.push(
    'Dragging remains inside the preview; oversized shrink gestures stop at the minimum size',
  );

  for (const width of [320, 390, 768, 1024, 1440, 1895]) {
    await page.setViewportSize({ width, height: 1000 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error(`Page overflow at ${width}`);
  }
  const targets = await page
    .locator('a[href^="#"]')
    .evaluateAll((links) => links.every((link) => !!document.getElementById(link.hash.slice(1))));
  if (!targets) throw new Error('Product navigation has a missing target');
  await page.getByRole('link', { name: 'Try the preview', exact: true }).click();
  await expect(preview).toBeInViewport();
  await page.reload();
  await expect(preview).toBeVisible();
  if (JSON.stringify(initial) !== JSON.stringify(await geometry(object(page, 'plan'))))
    throw new Error('Reload did not reset the local preview');
  report.checks.push(
    '320–1895px layouts fit; product links work; closing CTA returns to the demo; reload resets preview edits',
  );

  await page.locator('.home-ribbons').scrollIntoViewIfNeeded();
  const positions = () =>
    page
      .locator('.home-ribbon-track')
      .evaluateAll((tracks) =>
        tracks.map((track) => new DOMMatrixReadOnly(getComputedStyle(track).transform).m41),
      );
  for (const motion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion: motion });
    const beforeMotion = await positions();
    await page.waitForTimeout(250);
    const afterMotion = await positions();
    if (!(afterMotion[0] < beforeMotion[0] && afterMotion[1] > beforeMotion[1]))
      throw new Error(`Ribbons stopped with motion preference ${motion}`);
  }
  await expect(page.getByRole('button', { name: /Pause ribbons|Resume ribbons/ })).toHaveCount(0);
  await expect(page.locator('.home-visual-note')).toHaveCount(0);
  report.checks.push(
    'Both ribbons keep moving without a pause control, including reduced-motion mode; bottom preview caption removed',
  );

  const touchContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const touchPage = await touchContext.newPage();
  touchPage.on('pageerror', (error) => report.errors.push(error.message));
  await touchPage.goto(origin);
  await object(touchPage, 'plan').scrollIntoViewIfNeeded();
  const session = await touchContext.newCDPSession(touchPage);
  async function touchDrag(locator, dx, dy) {
    const box = await locator.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + dx, y: y + dy }],
    });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  const touchBefore = await object(touchPage, 'plan').boundingBox();
  await touchDrag(object(touchPage, 'plan').locator('.preview-object-body'), 20, 12);
  const touchAfter = await object(touchPage, 'plan').boundingBox();
  close(touchAfter.x - touchBefore.x, 20, 'touch drag x');
  close(touchAfter.y - touchBefore.y, 12, 'touch drag y');
  await touchDrag(object(touchPage, 'plan').locator('.handle-se'), 12, 8);
  const touchResized = await object(touchPage, 'plan').boundingBox();
  close(touchResized.width - touchAfter.width, 12, 'touch resize width');
  close(touchResized.height - touchAfter.height, 8, 'touch resize height');
  await touchContext.close();
  report.checks.push('Native touch events select, drag and resize on the 390px mobile preview');
  if (report.errors.length) throw new Error(report.errors.join('\n'));
  report.passed = true;
} catch (error) {
  await page.screenshot({ path: resolve(out, 'failure.png'), fullPage: true }).catch(() => {});
  throw error;
} finally {
  clearTimeout(deadline);
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify(report, null, 2));
