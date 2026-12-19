import { chromium, firefox, webkit, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';

const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/browser-compatibility');
await mkdir(out, { recursive: true });
const fixture = await productionFixture({
  port: Number(process.env.PRODUCTION_TEST_PORT ?? 6043),
  deployment: process.env.PRODUCTION_TEST_DEPLOYMENT ?? 'distributed',
});
process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
// Firefox/WebKit cannot use Chromium's scoped DNS/SPKI flags. This test-only proxy
// maps exactly the private fixture authority. It never forwards outside the fixture.
const sockets = new Set();
const proxy = createServer((_req, res) => {
  res.writeHead(403);
  res.end();
});
proxy.on('connect', (req, client, head) => {
  if (req.url !== `${fixture.host}:${fixture.port}`) {
    client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  const upstream = connect(fixture.port, '127.0.0.1', () => {
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) upstream.write(head);
    client.pipe(upstream);
    upstream.pipe(client);
  });
  for (const socket of [client, upstream]) {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {
      client.destroy();
      upstream.destroy();
    });
  }
});
await new Promise((done) => proxy.listen(0, '127.0.0.1', done));
const results = {
  startedAt: new Date().toISOString(),
  scope:
    'Windows headless engines, isolated HTTPS; Firefox/WebKit trust the fixture certificate per test context only. Not physical Safari/Edge/mobile certification.',
  engines: [],
  passed: false,
};
const button = (p, name) => p.getByRole('button', { name, exact: true });
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 60000 });
}
try {
  for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
    const record = { engine: name, checks: [], errors: [], passed: false };
    results.engines.push(record);
    const browser = await engine.launch({
      headless: true,
      downloadsPath: resolve('.tmp'),
      ...(name === 'chromium'
        ? { args: browserArgs.call(null) }
        : { proxy: { server: `http://127.0.0.1:${proxy.address().port}` } }),
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      ...(name === 'chromium' ? {} : { ignoreHTTPSErrors: true }),
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => record.errors.push(e.message));
    try {
      if (name === 'chromium') await context.route('**/*', (route) => route.continue());
      await page.goto(fixture.origin + '/signup');
      await page.getByLabel('Your name').fill(`Compatibility ${name}`);
      await page.getByLabel('Email address').fill(`compat-${name}-${Date.now()}@example.com`);
      await page.getByLabel('Password', { exact: true }).fill('compatibility fixture password');
      await button(page, 'Create your account').click();
      await expect(button(page, 'Create a new canvas')).toBeVisible();
      record.checks.push('Signup, secure cookie session and dashboard');
      await button(page, 'Create a new canvas').click();
      await synced(page);
      await button(page, 'Rectangle').click();
      await page.mouse.move(400, 300);
      await page.mouse.down();
      await page.mouse.move(600, 430, { steps: 8 });
      await page.mouse.up();
      await button(page, 'Select').click();
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '1');
      record.checks.push('Canvas pointer drawing and durable sync');
      await button(page, 'Text').click();
      await page.mouse.click(500, 365);
      await page.getByLabel('Edit object text').fill(`Text on shape in ${name}`);
      await page.getByLabel('Edit object text').press('Control+Enter');
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '2');
      record.checks.push('Text placed directly over a shape');
      await button(page, 'Undo').click();
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '1');
      await button(page, 'Redo').click();
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '2');
      record.checks.push('Local undo and redo');
      await page.reload();
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '2');
      record.checks.push('Session and document reload');
      await button(page, 'Export canvas').click();
      const pending = page.waitForEvent('download');
      await button(page, 'SVG · entire canvas').click();
      await pending;
      record.checks.push('SVG download');
      await page.screenshot({ path: resolve(out, `${name}.png`) });
      expect(record.errors).toEqual([]);
      record.passed = true;
      console.log(`PASS ${name}: ${record.checks.length} checks`);
    } catch (error) {
      record.failure = error.stack;
      console.error(`${name}: ${error.stack}`);
      await page.screenshot({ path: resolve(out, `${name}-failure.png`) }).catch(() => {});
    } finally {
      await browser.close();
      await writeFile(resolve(out, 'results.json'), JSON.stringify(results, null, 2));
    }
  }
  results.passed = results.engines.every((r) => r.passed);
  results.finishedAt = new Date().toISOString();
  if (!results.passed) process.exitCode = 1;
} finally {
  await writeFile(resolve(out, 'results.json'), JSON.stringify(results, null, 2));
  for (const socket of sockets) socket.destroy();
  await new Promise((done) => proxy.close(done));
  await fixture.close();
}
