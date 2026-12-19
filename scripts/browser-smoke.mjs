import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const artifacts = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/verification');
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const deadline = setTimeout(() => {
  console.error('Browser verification exceeded two minutes.');
  void browser.close();
}, 120000);
deadline.unref();
const a = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  permissions: ['clipboard-read', 'clipboard-write'],
});
const b = await browser.newContext({ viewport: { width: 1440, height: 960 } });
const page = await a.newPage(),
  other = await b.newPage();
const errors = [];
for (const p of [page, other])
  p.on('pageerror', (e) => {
    errors.push(e.stack ?? e.message);
    console.error(e.stack ?? e.message);
  });
const run = Date.now();
const results = [];
async function signup(p, name) {
  if (!(await p.getByLabel('Your name').count())) {
    if (new URL(p.url()).pathname === '/')
      await p.getByRole('button', { name: 'Sign up', exact: true }).click();
    else await p.getByRole('button', { name: 'Create an account', exact: true }).click();
  }
  await p.getByLabel('Your name').fill(name);
  await p
    .getByLabel('Email address')
    .fill(`${name.toLowerCase().replaceAll(' ', '-')}+${run}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('syncteam browser test password');
  await p.getByRole('button', { name: 'Create your account' }).click();
}
try {
  await page.goto(process.env.BASE_URL ?? 'http://localhost:5173');
  await page.screenshot({ path: resolve(artifacts, 'auth.png'), fullPage: true });
  await signup(page, 'Browser Owner');
  await expect(page.getByRole('region', { name: 'Canvas templates' })).toBeVisible();
  await expect(page.locator('.welcome')).toHaveCount(0);
  await page.screenshot({ path: resolve(artifacts, 'dashboard.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: resolve(artifacts, 'dashboard-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 960 });
  results.push('Account registration and dashboard');
  await page.getByRole('button', { name: 'Create Flowchart canvas', exact: true }).click();
  await expect(page.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 20000,
  });
  await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '9', {
    timeout: 20000,
  });
  await page.getByRole('button', { name: 'Share canvas', exact: true }).click();
  await page.getByRole('button', { name: 'Copy link', exact: true }).click();
  const invite = await page.getByLabel('Shareable invite link').inputValue();
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await other.goto(invite);
  await signup(other, 'Browser Teammate');
  await expect(other.locator('.canvas-shell')).toHaveAttribute('data-object-count', '9', {
    timeout: 20000,
  });
  await expect(page.locator('.presence-avatars .avatar')).toHaveCount(2);
  results.push('Invite acceptance and two-user presence');
  await page.getByRole('button', { name: 'Sticky note', exact: true }).click();
  await page.mouse.click(760, 610);
  await page.getByLabel('Edit object text').fill('Written together. Saved automatically.');
  await page.getByLabel('Edit object text').press('Control+Enter');
  await expect(other.locator('.canvas-shell')).toHaveAttribute('data-object-count', '10');
  await expect(page.locator('.sync-status')).toContainText('All changes synced');
  results.push('Canvas edit delivered to another browser');
  await b.setOffline(true);
  await expect(other.locator('.sync-status')).toContainText('Offline', { timeout: 10000 });
  await other.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await other.mouse.move(700, 720);
  await other.mouse.down();
  await other.mouse.move(890, 810, { steps: 8 });
  await other.mouse.up();
  await expect(other.locator('.canvas-shell')).toHaveAttribute('data-object-count', '11');
  await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '10');
  if (process.env.TEST_OFFLINE_RELOAD === '1') {
    await other.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await other.reload();
    await expect(other.locator('.canvas-shell')).toHaveAttribute('data-object-count', '11', {
      timeout: 15000,
    });
    results.push('Offline refresh restores the app shell and unsynced IndexedDB edits');
  }
  // Refresh with the network disabled verifies that the app shell and IndexedDB survive offline.
  // The Vite development server has no service worker, so refresh persistence is checked on reconnect.
  await b.setOffline(false);
  await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '11', {
    timeout: 15000,
  });
  await expect(other.locator('.sync-status')).toContainText('All changes synced');
  results.push('Offline editing and automatic reconnect convergence');
  await other.reload();
  await expect(other.locator('.canvas-shell')).toHaveAttribute('data-object-count', '11', {
    timeout: 15000,
  });
  results.push('Reload restores durable board');
  await b.setOffline(true);
  await expect(other.locator('.sync-status')).toContainText('Offline');
  await other.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await other.mouse.move(1000, 500);
  await other.mouse.down();
  await other.mouse.move(1140, 580, { steps: 5 });
  await other.mouse.up();
  await expect(other.locator('.canvas-shell')).toHaveAttribute('data-object-count', '12');
  await page.getByRole('button', { name: 'Share canvas', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Browser Teammate', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Remove Browser Teammate', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await b.setOffline(false);
  await expect(other.locator('.sync-status')).toContainText('Local copy retained', {
    timeout: 15000,
  });
  await expect(other.locator('.toast')).toContainText('Export your local copy');
  await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '11');
  await other.getByRole('button', { name: 'Export canvas', exact: true }).click();
  const downloadPromise = other.waitForEvent('download');
  await other.getByRole('button', { name: 'JSON · local backup', exact: true }).click();
  const localCopy = resolve(artifacts, 'revoked-local-copy.json');
  await (await downloadPromise).saveAs(localCopy);
  if (JSON.parse(await readFile(localCopy, 'utf8')).objects.length !== 12)
    throw new Error('Revoked local copy lost an offline object');
  results.push('Revoked offline access rejects upload and preserves an exportable local copy');
  await page.screenshot({ path: resolve(artifacts, 'canvas.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: resolve(artifacts, 'canvas-mobile.png'), fullPage: true });
  await expect(page.getByRole('button', { name: 'Share canvas', exact: true })).toBeVisible();
  if (errors.length) throw new Error(`Browser errors: ${errors.join('; ')}`);
  results.push('Mobile canvas layout and zero uncaught browser errors');
  await writeFile(
    resolve(artifacts, 'browser-results.json'),
    JSON.stringify({ passed: true, results, errors }, null, 2),
  );
  console.log(JSON.stringify({ passed: true, results, artifacts }, null, 2));
} catch (error) {
  console.error(
    'Offline diagnostics:',
    await other
      .evaluate(async () => ({
        url: location.href,
        title: document.title,
        html: document.documentElement.outerHTML.slice(0, 1800),
        controller: !!navigator.serviceWorker?.controller,
        caches: await Promise.all(
          (await caches.keys()).map(async (key) => ({
            key,
            urls: (await (await caches.open(key)).keys()).map((r) => r.url),
          })),
        ),
      }))
      .catch((e) => e.message),
  );
  await page
    .screenshot({ path: resolve(artifacts, 'failure-owner.png'), fullPage: true })
    .catch(() => {});
  await other
    .screenshot({ path: resolve(artifacts, 'failure-teammate.png'), fullPage: true })
    .catch(() => {});
  console.error(error);
  console.error('Browser errors:', errors);
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  await browser.close();
}
