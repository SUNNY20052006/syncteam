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
const engines = { chromium, firefox, webkit };
const requestedEngines = (process.env.BROWSER_ENGINES ?? 'chromium,firefox,webkit').split(',');
if (requestedEngines.some((name) => !engines[name])) throw new Error('Unknown browser engine');
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 60000 });
}
try {
  for (const name of requestedEngines) {
    const engine = engines[name];
    const record = {
      engine: name,
      checks: [],
      errors: [],
      networkFailures: [],
      browserEvents: [],
      phase: 'signup',
      passed: false,
    };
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
    page.on('pageerror', (e) => {
      record.errors.push(e.message);
      record.browserEvents.push({
        phase: record.phase,
        at: Date.now(),
        name: e.name,
        message: e.message,
        stack: e.stack,
      });
    });
    page.on('requestfailed', (request) =>
      record.networkFailures.push({
        phase: record.phase,
        at: Date.now(),
        path: new URL(request.url()).pathname,
        error: request.failure()?.errorText,
      }),
    );
    try {
      if (name === 'chromium') await context.route('**/*', (route) => route.continue());
      await page.goto(fixture.origin + '/signup');
      await page.getByLabel('Your name').fill(`Compatibility ${name}`);
      await page.getByLabel('Email address').fill(`compat-${name}-${Date.now()}@example.com`);
      await page.getByLabel('Password', { exact: true }).fill('compatibility fixture password');
      await button(page, 'Create your account').click();
      await expect(button(page, 'Create a new canvas')).toBeVisible();
      record.checks.push('Signup, secure cookie session and dashboard');
      const profile = page.getByRole('button', { name: /^Account menu for / });
      await profile.focus();
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('menuitem', { name: 'Account settings', exact: true }),
      ).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('menuitem', { name: 'Sign out', exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(profile).toBeFocused();
      record.checks.push('Account menu label, keyboard navigation and focus restoration');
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
      // Text entry can form a separate undo item from text-object creation when
      // an engine takes longer than the typing capture window. Use an explicit
      // drawing gesture so this check does not depend on browser typing speed.
      await button(page, 'Rectangle').click();
      await page.mouse.move(700, 350);
      await page.mouse.down();
      await page.mouse.move(850, 450, { steps: 8 });
      await page.mouse.up();
      await button(page, 'Select').click();
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '3');
      await button(page, 'Undo').click();
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '2');
      await button(page, 'Redo').click();
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '3');
      await button(page, 'Undo').click();
      await synced(page);
      await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '2');
      record.checks.push('Local undo and redo');
      const reloadRounds = Number(process.env.BROWSER_RELOAD_ROUNDS ?? 1);
      if (!Number.isInteger(reloadRounds) || reloadRounds < 1 || reloadRounds > 100)
        throw new Error('BROWSER_RELOAD_ROUNDS must be between 1 and 100');
      record.reloadRounds = reloadRounds;
      for (let i = 0; i < reloadRounds; i++) {
        record.phase = `reload-${i + 1}`;
        await page.reload();
        await synced(page);
        await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '2');
      }
      record.checks.push('Session and document reload');
      record.phase = 'dialog';
      const help = button(page, 'Keyboard shortcuts');
      await help.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'A few useful shortcuts' });
      const close = dialog.getByRole('button', { name: 'Close dialog', exact: true });
      await expect(close).toBeFocused();
      await expect(page.locator('#root')).toHaveJSProperty('inert', true);
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(close).toBeFocused();
      const canvasClass = await page.locator('.canvas-shell').getAttribute('class');
      await page.keyboard.press('r');
      await expect(page.locator('.canvas-shell')).toHaveAttribute('class', canvasClass);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('#root')).toHaveJSProperty('inert', false);
      await expect(help).toBeFocused();
      record.checks.push('Modal focus, Tab/Shift+Tab, background isolation, shortcuts and Escape');
      record.phase = 'export';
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
