import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';

const out = resolve('.cache/feature-work/oauth-browser');
await mkdir(out, { recursive: true });
const fixture = await productionFixture({
  port: 6543,
  deployment: 'compact',
  oauthMocks: true,
  environment: { REQUIRE_EMAIL_VERIFICATION: '1' },
});
process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const result = {
  passed: false,
  checks: [],
  errors: [],
  scope:
    'Real browser, HTTPS compact host, cookie sessions and MongoDB. Provider authorization pages and token/profile responses are isolated mocks; no real Google/GitHub account or email is contacted.',
};
let currentPage;
try {
  for (const provider of ['google', 'github']) {
    const context = await browser.newContext();
    const page = await context.newPage();
    currentPage = page;
    page.on('pageerror', (e) => result.errors.push(e.message));
    let cancelled = false;
    // Browser routing does not intercept the second request in an HTTP
    // redirect chain. Preserve the real start response's cookie and expose its
    // Location as a link, then navigate to the isolated provider as a new request.
    await page.route(/\/api\/v1\/auth\/oauth\/(google|github)\/start\?/, async (route) => {
      const requestUrl = new URL(route.request().url());
      const started = await fixture.https(requestUrl.pathname + requestUrl.search, {
        headers: { Cookie: route.request().headers().cookie ?? '', Accept: 'text/html' },
      });
      assert.equal(started.status, 302);
      const headers = {
        ...Object.fromEntries(
          Object.entries(started.headers).map(([key, value]) => [
            key,
            Array.isArray(value) ? value.join('\n') : String(value),
          ]),
        ),
        'content-type': 'text/html',
      };
      delete headers['content-length'];
      delete headers.location;
      await route.fulfill({
        status: 200,
        headers,
        body: `<!doctype html><a href="${started.headers.location.replaceAll('&', '&amp;')}">Continue to fixture provider</a>`,
      });
    });
    await page.route(
      provider === 'google'
        ? 'https://accounts.google.com/o/oauth2/v2/auth**'
        : 'https://github.com/login/oauth/authorize**',
      async (route) => {
        const auth = new URL(route.request().url());
        assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
        assert.ok(!auth.searchParams.has('client_secret'));
        const callback = new URL(auth.searchParams.get('redirect_uri'));
        assert.equal(callback.origin, fixture.origin);
        callback.searchParams.set('state', auth.searchParams.get('state'));
        if (cancelled) callback.searchParams.set('error', 'access_denied');
        else
          callback.searchParams.set('code', `fixture-${auth.searchParams.get('code_challenge')}`);
        await route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>Isolated provider</title><a href="${callback.href.replaceAll('&', '&amp;')}">Authorize fixture account</a>`,
        });
      },
    );
    const label = provider === 'google' ? 'Google' : 'GitHub';
    await page.goto(fixture.origin + '/signin?next=%2Fcreate');
    await page.getByRole('link', { name: `Continue with ${label}`, exact: true }).click();
    await page.getByRole('link', { name: 'Continue to fixture provider' }).click();
    await page.getByRole('link', { name: 'Authorize fixture account' }).click();
    await expect(page.locator('.canvas-shell')).toBeVisible();
    await expect(page.locator('.sync-status')).toContainText('All changes synced');
    assert.ok(!new URL(page.url()).searchParams.has('token'));
    result.checks.push(
      `${label}: PKCE callback opens the requested canvas with a verified account and no session token in the URL`,
    );
    const cookies = await context.cookies(fixture.origin + '/api/v1/auth/refresh');
    assert.ok(cookies.some((c) => c.name === 'refresh' && c.secure && c.httpOnly));
    await page.reload();
    await expect(page.locator('.canvas-shell')).toBeVisible();
    result.checks.push(`${label}: secure HttpOnly session survives reload`);
    await page.goto(fixture.origin + '/account');
    await expect(page.getByRole('button', { name: `Link ${label}`, exact: true })).toBeVisible();
    await page.getByRole('button', { name: `Link ${label}`, exact: true }).click();
    await page.getByRole('link', { name: 'Authorize fixture account' }).click();
    await expect(page).toHaveURL(fixture.origin + '/account');
    result.checks.push(
      `${label}: explicit authenticated account linking returns to account settings`,
    );
    // Use this context's existing provider interception, but a signed-out app.
    await page.evaluate(async () => {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
    });
    cancelled = true;
    await page.goto(fixture.origin + '/signin');
    await page.getByRole('link', { name: `Continue with ${label}`, exact: true }).click();
    await page.getByRole('link', { name: 'Continue to fixture provider' }).click();
    await page.getByRole('link', { name: 'Authorize fixture account' }).click();
    await expect(page.getByRole('alert')).toContainText('Sign-in was cancelled');
    result.checks.push(`${label}: provider cancellation returns a usable sign-in error`);
    await page.screenshot({ path: resolve(out, `${provider}.png`) });
    await context.close();
  }
  assert.equal(result.errors.length, 0);
  result.passed = true;
} catch (error) {
  if (currentPage) {
    const url = new URL(currentPage.url());
    result.page = { origin: url.origin, path: url.pathname };
    result.body = await currentPage
      .locator('body')
      .innerText()
      .then((text) => text.slice(0, 1000))
      .catch(() => '');
    await currentPage.screenshot({ path: resolve(out, 'failure.png') }).catch(() => {});
  }
  result.errors.push(error.stack);
  process.exitCode = 1;
} finally {
  await browser.close();
  await fixture.close();
  await writeFile(resolve(out, 'results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
