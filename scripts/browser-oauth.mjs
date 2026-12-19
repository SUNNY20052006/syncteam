import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { chromium, expect } from '@playwright/test';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';

const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/oauth-connections/browser');
await mkdir(out, { recursive: true });
const fixture = await productionFixture({
  port: 6543,
  deployment: 'compact',
  oauthMocks: true,
  environment: { REQUIRE_EMAIL_VERIFICATION: '1', AUTH_RATE_LIMIT: '500' },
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
    // Seed a verified password account; email-code delivery has its own browser suite.
    const label = provider === 'google' ? 'Google' : 'GitHub';
    const email = `${provider}-fixture@example.com`,
      password = 'isolated OAuth linking password';
    const userId = randomUUID(),
      passwordHash = await bcrypt.hash(password, 12);
    await fixture.db.collection('users').insertOne({
      id: userId,
      email,
      passwordHash,
      displayName: `${label} password account`,
      avatarColor: '#7edcb5',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      createdAt: new Date(),
    });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    currentPage = page;
    page.on('pageerror', (e) => result.errors.push(e.message));
    let cancelled = false;
    let linkRequests = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes(`/auth/oauth/${provider}/link`))
        linkRequests++;
    });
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
    await page.goto(fixture.origin + '/signin');
    const pixelIcon = await page
      .getByRole('link', { name: `Continue with ${label}`, exact: true })
      .locator('.provider-icon')
      .innerHTML();
    // A matching email alone must not silently merge or take over a local account.
    await page.getByRole('link', { name: `Continue with ${label}`, exact: true }).click();
    await page.getByRole('link', { name: 'Continue to fixture provider' }).click();
    await page.getByRole('link', { name: 'Authorize fixture account' }).click();
    await expect(page.getByRole('alert')).toContainText('Sign in with your password');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'Create a new canvas', exact: true }).click();
    await expect(page.locator('.canvas-shell')).toBeVisible();
    await expect(page.locator('.sync-status')).toContainText('All changes synced');
    const canvasPath = new URL(page.url()).pathname;
    await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
    await page.mouse.move(440, 350);
    await page.mouse.down();
    await page.mouse.move(580, 440, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '1');
    await expect(page.locator('.sync-status')).toContainText('All changes synced');
    result.checks.push(
      `${label}: matching email requires explicit linking; a real password session creates and saves an existing canvas`,
    );
    await page.goto(fixture.origin + '/account');
    const linkButton = page.getByRole('button', { name: `Link ${label}`, exact: true });
    await expect(linkButton).toBeEnabled();
    assert.equal(await linkButton.locator('.provider-icon').innerHTML(), pixelIcon);
    cancelled = true;
    await linkButton.click();
    await page.getByRole('link', { name: 'Authorize fixture account' }).click();
    await expect(page).toHaveURL(fixture.origin + '/account?oauthError=cancelled');
    await expect(page.getByRole('alert')).toContainText('Account linking was cancelled');
    await expect(linkButton).toBeEnabled();
    assert.equal(
      await fixture.db.collection('oauth_identities').countDocuments({ userId, provider }),
      0,
    );
    result.checks.push(
      `${label}: cancelled linking returns to Account settings without a false linked state`,
    );
    cancelled = false;
    await linkButton.click();
    await page.getByRole('link', { name: 'Authorize fixture account' }).click();
    await expect(page).toHaveURL(fixture.origin + '/account');
    const linkedButton = page.getByRole('button', { name: `${label} linked`, exact: true });
    await expect(linkedButton).toBeDisabled();
    await expect(linkedButton).toHaveCSS('background-color', 'rgb(236, 233, 225)');
    await expect(linkedButton.locator('.provider-icon')).toHaveCSS('filter', 'grayscale(1)');
    assert.equal(await linkedButton.locator('.provider-icon').innerHTML(), pixelIcon);
    const identity = await fixture.db.collection('oauth_identities').findOne({ userId, provider });
    assert.equal(identity.userId, userId);
    assert.equal(identity.subject, provider === 'google' ? 'fixture-google-subject' : '987654321');
    const beforeClick = linkRequests,
      box = await linkedButton.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(linkRequests, beforeClick);
    for (const [width, height, name] of [
      [1440, 1000, 'desktop'],
      [390, 844, 'mobile'],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(linkedButton).toBeInViewport();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({
        path: resolve(out, `${provider}-linked-${name}.png`),
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.reload();
    await expect(linkedButton).toBeDisabled();
    result.checks.push(
      `${label}: MongoDB stores the existing user mapping; linked controls are gray, disabled and use identical pixel icons on desktop and phone, including reload`,
    );
    const failedConnections = (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Connections temporarily unavailable.' } }),
      });
    await page.route('**/api/v1/auth/oauth/connections', failedConnections);
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('temporarily unavailable');
    await expect(page.getByRole('button', { name: `Link ${label}`, exact: true })).toHaveCount(0);
    await page.unroute('**/api/v1/auth/oauth/connections', failedConnections);
    await page.getByRole('button', { name: 'Retry sign-in methods', exact: true }).click();
    await expect(linkedButton).toBeDisabled();
    result.checks.push(
      `${label}: connection-load failures fail closed and retry restores authoritative linked state`,
    );
    async function signout() {
      await page.getByRole('button', { name: 'Back to workspace', exact: true }).click();
      await page.getByRole('button', { name: /^Account menu for / }).click();
      await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
      await expect(page).toHaveURL(fixture.origin + '/');
    }
    await signout();
    await fixture.restartHost();
    await page.goto(fixture.origin + '/signin?next=' + encodeURIComponent(canvasPath));
    await page.getByRole('link', { name: `Continue with ${label}`, exact: true }).click();
    await page.getByRole('link', { name: 'Continue to fixture provider' }).click();
    await page.getByRole('link', { name: 'Authorize fixture account' }).click();
    await expect(page).toHaveURL(fixture.origin + canvasPath);
    await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '1');
    await expect(page.locator('.sync-status')).toContainText('All changes synced');
    assert.ok(!new URL(page.url()).searchParams.has('token'));
    const cookies = await context.cookies(fixture.origin + '/api/v1/auth/refresh');
    assert.ok(cookies.some((c) => c.name === 'refresh' && c.secure && c.httpOnly));
    const signedUser = await page.evaluate(async () => {
      const response = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!response.ok) throw Error('Provider session did not refresh');
      return (await response.json()).user;
    });
    assert.equal(signedUser.id, userId);
    assert.equal(await fixture.db.collection('users').countDocuments({ email }), 1);
    assert.equal(
      await fixture.db.collection('oauth_identities').countDocuments({ userId, provider }),
      1,
    );
    await page.reload();
    await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '1');
    result.checks.push(
      `${label}: after server restart, provider login restores the same user ID, owned canvas and saved drawing with secure cookies; no duplicate user`,
    );
    await page.goto(fixture.origin + '/account');
    await expect(linkedButton).toBeDisabled();
    await signout();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'Open Untitled canvas', exact: true }).click();
    await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '1');
    assert.equal(
      (await fixture.db.collection('users').findOne({ id: userId })).passwordHash,
      passwordHash,
    );
    result.checks.push(
      `${label}: original password login remains valid and opens the same saved canvas`,
    );
    await page.goto(fixture.origin + '/account');
    await expect(linkedButton).toBeDisabled();
    await signout();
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
