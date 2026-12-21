import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';

const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/feature-work/image-recovery-browser');
await mkdir(out, { recursive: true });
const fixture = await productionFixture({
  port: 6743,
  deployment: 'compact',
  environment: { CANVAS_ASSET_GC_INTERVAL_MS: '60000' },
});
process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
  page = await context.newPage();
const result = {
  passed: false,
  checks: [],
  errors: [],
  scope:
    'Real production HTTPS browser and MongoDB. An abandoned, never-published upload is aged 40 days in an isolated database; the original browser later places its cached image offline and recovers it on reconnect.',
};
page.on('pageerror', (e) => result.errors.push(e.message));
try {
  await page.goto(fixture.origin + '/signup');
  await page.getByLabel('Your name').fill('Image recovery');
  await page.getByLabel('Email address').fill('image-recovery@example.com');
  await page.getByLabel('Password', { exact: true }).fill('image recovery fixture password');
  const registered = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/auth/register'),
  );
  await page.getByRole('button', { name: 'Create your account', exact: true }).click();
  const account = await (await registered).json();
  await page.getByRole('button', { name: 'Create a new canvas', exact: true }).click();
  await expect(page.locator('.sync-status')).toContainText('All changes synced');
  const board = new URL(page.url()).pathname.split('/').at(-1);
  const png = new PNG({ width: 20, height: 20 });
  png.data.fill(255);
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  await (
    await picker
  ).setFiles({ name: 'recovery.png', mimeType: 'image/png', buffer: PNG.sync.write(png) });
  await expect(page.getByRole('status').filter({ hasText: 'place the image' })).toBeVisible();
  await expect
    .poll(() => fixture.db.collection('canvas_images').countDocuments({ boardId: board }))
    .toBe(1);
  const original = await fixture.db.collection('canvas_images').findOne({ boardId: board });
  const bytes = Buffer.from(original.data.buffer),
    imageId = original.imageId;
  assert.ok(!original.readAt);
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  const old = new Date(Date.now() - 40 * 86400000);
  await fixture.db.collection('boards').updateOne({ id: board }, { $set: { editorLeases: [] } });
  await fixture.db
    .collection('canvas_images')
    .updateOne({ boardId: board }, { $set: { touchedAt: old, createdAt: old } });
  await expect
    .poll(
      () => fixture.db.collection('canvas_images').countDocuments({ boardId: board, imageId }),
      { timeout: 75000, intervals: [500] },
    )
    .toBe(0);
  assert.equal(
    (await fixture.db.collection('storage_usage').findOne({ _id: 'canvas-images' })).bytes,
    0,
  );
  result.checks.push(
    'The automatic maintenance job collected a 40-day abandoned upload transactionally and reclaimed its payload quota',
  );
  png.data.fill(0);
  const conflicting = await fixture.https(`/api/v1/boards/${board}/images/${imageId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${account.accessToken}`, 'Content-Type': 'image/png' },
    body: PNG.sync.write(png),
  });
  assert.equal(conflicting.status, 409);
  result.checks.push('A collected image ID still rejects different content');
  await page.mouse.click(500, 400);
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.Konva.stages[0].find('Image').some((n) => n.image()?.naturalWidth === 20),
      ),
    )
    .toBe(true);
  result.checks.push('The original cached bytes remain usable for placement while offline');
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 20000,
  });
  await expect
    .poll(
      () => fixture.db.collection('canvas_images').countDocuments({ boardId: board, imageId }),
      { timeout: 15000 },
    )
    .toBe(1);
  const restored = await fixture.https(`/api/v1/boards/${board}/images/${imageId}`, {
    headers: { Authorization: `Bearer ${account.accessToken}` },
  });
  assert.equal(restored.status, 200);
  assert.deepEqual(restored.body, bytes);
  assert.equal(
    (await fixture.db.collection('storage_usage').findOne({ _id: 'canvas-images' })).bytes,
    bytes.length,
  );
  result.checks.push(
    'Reconnect restores the exact cached payload through the immutable upload outbox and charges it once',
  );
  await page.reload();
  await expect(page.locator('.sync-status')).toContainText('All changes synced');
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.Konva.stages[0].find('Image').some((n) => n.image()?.naturalWidth === 20),
      ),
    )
    .toBe(true);
  await page.screenshot({ path: resolve(out, 'recovered-image.png') });
  result.checks.push('The recovered image and canvas survive a fresh reload');
  assert.equal(result.errors.length, 0);
  result.passed = true;
} catch (error) {
  result.errors.push(error.stack);
  process.exitCode = 1;
} finally {
  await browser.close();
  await fixture.close();
  await writeFile(resolve(out, 'results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
