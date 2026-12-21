import { chromium, firefox, webkit, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { browserArgs } from './browser-options.mjs';

const engineName = process.env.BROWSER_ENGINE ?? 'chromium';
const engine = { chromium, firefox, webkit }[engineName];
if (!engine) throw Error('Unknown browser engine');
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/dashboard-layout');
await mkdir(out, { recursive: true });
const sockets = new Set();
let proxy;
if (engineName !== 'chromium' && process.env.BROWSER_TEST_HOST) {
  const target = new URL(base);
  proxy = createServer((_request, response) => {
    response.writeHead(403);
    response.end();
  });
  proxy.on('connect', (request, client, head) => {
    if (request.url !== target.host) {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = connect(Number(target.port) || 443, '127.0.0.1', () => {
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
}
const browser = await engine.launch({
  downloadsPath: resolve('.tmp'),
  ...(engineName === 'chromium'
    ? { args: browserArgs() }
    : proxy
      ? { proxy: { server: `http://127.0.0.1:${proxy.address().port}` } }
      : {}),
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  // Keep WebKit's injected logout failure on the page's intercepted request path.
  ...(engineName === 'webkit' ? { serviceWorkers: 'block' } : {}),
  ...(proxy ? { ignoreHTTPSErrors: true } : {}),
});
const page = await context.newPage(),
  errors = [],
  checks = [],
  cardSizes = [];
let logoutRequests = 0;
page.on('request', (request) => {
  if (request.url().endsWith('/api/v1/auth/logout')) logoutRequests++;
});
page.on('pageerror', (error) => errors.push(error.message));
const button = (name) => page.getByRole('button', { name, exact: true });
const viewport = page.locator('.canvas-carousel');
const pageCount = page.getByRole('status', { name: 'Canvas page', exact: true });
const x = () => viewport.evaluate((element) => element.scrollLeft);
const step = () =>
  viewport.evaluate(
    (element) =>
      element.firstElementChild.getBoundingClientRect().width +
      parseFloat(getComputedStyle(element).columnGap),
  );
const maximum = () => viewport.evaluate((element) => element.scrollWidth - element.clientWidth);
async function at(position) {
  await expect
    .poll(async () => Math.abs((await x()) - position), { timeout: 10000 })
    .toBeLessThan(2);
}
async function reset() {
  await viewport.evaluate((element) => (element.scrollLeft = 0));
  await at(0);
}
async function alignedCards() {
  const positions = await page.evaluate(() => {
    const heading = document.querySelector('.boards-heading h2').getBoundingClientRect();
    const feature = document.querySelector('.template-feature').getBoundingClientRect();
    const cards = [...document.querySelectorAll('.board-page:first-child .board-card')].map(
      (card) => card.getBoundingClientRect().toJSON(),
    );
    return { heading: heading.x, feature: feature.x, cards };
  });
  expect(Math.abs(positions.cards[0].x - positions.heading)).toBeLessThan(2);
  expect(Math.abs(positions.cards[0].x - positions.feature)).toBeLessThan(2);
  const opticalEdge = await page.evaluate(() => {
    const shelf = document.querySelector('.canvas-carousel').getBoundingClientRect();
    const template = [...document.querySelectorAll('.template-option')]
      .at(-1)
      .getBoundingClientRect();
    return shelf.right - template.right;
  });
  expect(opticalEdge).toBeGreaterThanOrEqual(4);
  expect(opticalEdge).toBeLessThanOrEqual(8);
  const columns = positions.cards.length / 2;
  for (let i = 0; i < columns; i++)
    expect(Math.abs(positions.cards[i].x - positions.cards[i + columns].x)).toBeLessThan(2);
}
async function synced() {
  await expect(page.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 30000,
  });
}
async function cardScale(selector) {
  const sizes = await page
    .locator(selector)
    .first()
    .evaluate((card) => {
      const dashboard = card.closest('.dashboard');
      const width = dashboard.style.width;
      // Freeze available width when scaling changes the need for a page scrollbar.
      dashboard.style.width = `${dashboard.getBoundingClientRect().width}px`;
      const measure = () => {
        const { width, height } = card.getBoundingClientRect();
        return { width, height };
      };
      dashboard.style.setProperty('--dashboard-card-scale', '1');
      const full = measure();
      dashboard.style.removeProperty('--dashboard-card-scale');
      const compact = measure();
      dashboard.style.width = width;
      return { full, compact };
    });
  cardSizes.push({ selector, viewport: page.viewportSize(), ...sizes });
  // Fractional zoom rounds borders and text metrics to device pixels.
  for (const dimension of ['width', 'height'])
    expect(
      Math.abs(sizes.compact[dimension] - sizes.full[dimension] * 0.9),
      JSON.stringify({ selector, dimension, ...sizes }),
    ).toBeLessThan(3);
}
async function visibleCards() {
  return viewport.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return [...element.querySelectorAll('.board-card')]
      .filter((card) => {
        const r = card.getBoundingClientRect();
        return r.left >= box.left && r.right <= box.right && r.width > 0;
      })
      .map((card) => card.querySelector('.board-name').textContent);
  });
}
async function creationFirst() {
  await expect(page.locator('.new-board-card')).toHaveCount(0);
  await expect(button('Create a new canvas')).toHaveCount(1);
  await expect(
    page.locator('.dashboard-heading').getByRole('button', { name: 'Create a new canvas' }),
  ).toBeVisible();
  await expect(button('Create a new canvas')).toHaveCSS('background-color', 'rgb(255, 220, 88)');
  await expect(button('Create a new canvas').locator('svg')).toHaveCount(1);
}
const featured = () => page.locator('.template-section').getAttribute('data-featured-template');
async function rotated(action) {
  const before = await featured();
  await action();
  await expect(page.locator('.template-section')).toHaveAttribute(
    'data-featured-template',
    { brainstorm: 'flow', flow: 'sprint', sprint: 'brainstorm' }[before],
  );
}
async function edgePeeks(left, right) {
  const edges = await viewport.evaluate((element) => {
    const box = element.getBoundingClientRect(),
      style = getComputedStyle(element);
    const cards = [...element.querySelectorAll('.board-card')].map((card) =>
      card.getBoundingClientRect(),
    );
    return {
      left: cards.filter((card) => card.left < box.left && card.right > box.left + 2).length,
      right: cards.filter((card) => card.right > box.right && card.left < box.right - 2).length,
      fadeLeft: style.getPropertyValue('--canvas-fade-left').trim(),
      fadeRight: style.getPropertyValue('--canvas-fade-right').trim(),
      previous: element.dataset.previous,
      next: element.dataset.next,
      mask: style.maskImage || style.webkitMaskImage,
      scrollbar: style.scrollbarWidth,
      webkitScrollbar: getComputedStyle(element, '::-webkit-scrollbar').display,
    };
  });
  expect(edges.left).toBe(left);
  expect(edges.right).toBe(right);
  expect(edges.previous).toBe(String(left > 0));
  expect(edges.next).toBe(String(right > 0));
  expect(edges.mask).toContain('linear-gradient');
  expect(edges.scrollbar === 'none' || edges.webkitScrollbar === 'none').toBe(true);
  expect(edges.fadeLeft !== '0px').toBe(left > 0);
  expect(edges.fadeRight !== '0px').toBe(right > 0);
}
async function sideTemplateHover(capture = false) {
  for (const alternative of await page.locator('.template-option').all()) {
    await page.mouse.move(0, 0);
    await alternative.scrollIntoViewIfNeeded();
    await page.waitForTimeout(260);
    const offset = () =>
      alternative.evaluate(
        (element) =>
          element.querySelector('.template-art').getBoundingClientRect().y -
          element.getBoundingClientRect().y,
      );
    const before = await offset();
    await alternative.hover();
    await page.waitForTimeout(260);
    const lift = before - (await offset());
    expect(lift).toBeGreaterThan(0);
    expect(lift).toBeLessThanOrEqual(8);
    expect(
      await alternative.evaluate((element) => {
        const card = element.getBoundingClientRect();
        return [...element.querySelectorAll('.template-art, .template-art :is(rect, text, path)')]
          .filter((node) => !node.closest('defs'))
          .every((node) => {
            const art = node.getBoundingClientRect();
            return (
              art.top >= card.top + 1 &&
              art.bottom <= card.bottom - 1 &&
              art.left >= card.left + 1 &&
              art.right <= card.right - 1
            );
          });
      }),
    ).toBe(true);
    if (capture)
      await alternative.screenshot({
        path: resolve(
          out,
          `side-template-${await alternative.getAttribute('data-template')}-hover.png`,
        ),
      });
  }
}
async function armSlides() {
  return page.evaluate(() => {
    window.__dashboardSlides = 0;
    window.__dashboardTransitions = [];
    const native =
      window.__dashboardNativeTransition ?? document.startViewTransition?.bind(document);
    window.__dashboardNativeTransition = native;
    if (native)
      document.startViewTransition = (callback) => {
        window.__dashboardSlides++;
        const transition = native(callback);
        window.__dashboardTransitions.push(transition);
        return transition;
      };
    return !!native;
  });
}
async function slide(action, backward = false, screenshot) {
  const supported = await armSlides();
  await action();
  if (!supported) return;
  await expect.poll(() => page.evaluate(() => window.__dashboardTransitions.length)).toBe(1);
  const frames = await page.evaluate(async () => {
    await window.__dashboardTransitions[0].ready;
    const animations = document
      .getAnimations()
      .filter((animation) => animation.animationName?.startsWith('auth-slide-'));
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = 210;
    }
    await new Promise((done) => requestAnimationFrame(done));
    return ['old', 'new'].map((which) => {
      const style = getComputedStyle(document.documentElement, `::view-transition-${which}(root)`);
      return {
        which,
        x: new DOMMatrix(style.transform).m41,
        opacity: style.opacity,
        duration: style.animationDuration,
      };
    });
  });
  expect(frames.map((frame) => frame.opacity)).toEqual(['1', '1']);
  expect(frames.map((frame) => frame.duration)).toEqual(['0.42s', '0.42s']);
  if (backward) {
    expect(frames[0].x).toBeGreaterThan(50);
    expect(frames[1].x).toBeLessThan(-10);
  } else {
    expect(frames[0].x).toBeLessThan(-50);
    expect(frames[1].x).toBeGreaterThan(10);
  }
  if (screenshot) await page.screenshot({ path: resolve(out, screenshot) });
  await page.evaluate(async () => {
    document
      .getAnimations()
      .filter((animation) => animation.animationName?.startsWith('auth-slide-'))
      .forEach((animation) => animation.finish());
    await window.__dashboardTransitions[0].finished;
  });
  await expect.poll(() => page.locator('html').getAttribute('data-auth-slide')).toBeNull();
}
let passed = false;
try {
  await page.goto(base);
  for (const entry of ['Sign up', 'Sign in']) {
    await slide(() => button(entry).click());
    await slide(
      () => button('Back to SyncTeam home').click(),
      true,
      `${entry === 'Sign up' ? 'signup' : 'signin'}-home-midpoint.png`,
    );
    await expect(page).toHaveURL(base + '/');
    await slide(() => button(entry).click());
    await slide(() => page.goBack(), true);
    await expect(page).toHaveURL(base + '/');
    await slide(() => page.goForward());
    await slide(() => button('Back to SyncTeam home').click(), true);
  }
  checks.push(
    'Sign-in/sign-up home controls and browser Back reverse to the landing page; Forward reopens the form',
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await armSlides();
  await button('Sign in').click();
  await button('Back to SyncTeam home').click();
  expect(await page.evaluate(() => window.__dashboardSlides)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  checks.push('Reduced motion keeps auth entry and home-return navigation immediate');
  await page.goto(base + '/signup');
  await page.getByLabel('Your name').fill('Dashboard review');
  await page.getByLabel('Email address').fill(`shelf-${engineName}-${Date.now()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('isolated dashboard test password');
  const registration = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/auth/register') && response.request().method() === 'POST',
  );
  await button('Create your account').click();
  const credentials = await (await registration).json();
  await expect(button('Create a new canvas')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your workspace', exact: true })).toBeVisible();
  await expect(page.locator('[data-template]')).toHaveCount(3);
  await expect(page.locator('.template-feature')).toHaveCount(1);
  await expect(page.locator('.template-option')).toHaveCount(2);
  await expect(page.locator('.template-section')).toHaveAttribute(
    'data-featured-template',
    'brainstorm',
  );
  await creationFirst();
  await expect(page.locator('.dashboard')).toHaveCSS('background-color', 'rgb(246, 240, 226)');
  await expect(page.locator('.sidebar')).toHaveCSS('background-color', 'rgb(250, 247, 239)');
  expect(
    await page
      .locator('.template-section')
      .evaluate(
        (e) =>
          e.compareDocumentPosition(document.querySelector('.boards-section')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
  ).toBeTruthy();
  await expect(page.locator('.boards-empty')).toBeVisible();
  await page.screenshot({ path: resolve(out, 'dashboard-empty.png'), fullPage: true });
  checks.push(
    'One featured template and two alternatives precede Your canvases; one top-right New canvas action, warm workspace and unchanged paper sidebar',
  );
  const profile = page.getByRole('button', { name: /^Account menu for / });
  await expect(page.locator('.sidebar-account')).toHaveCount(0);
  for (const [width, height] of [
    [1440, 1000],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(profile).toBeInViewport();
    const bounds = await profile.boundingBox();
    expect(bounds.y + bounds.height).toBeGreaterThanOrEqual(height - 32);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(height);
    await profile.click();
    await expect(page.getByRole('menu', { name: 'Account menu' })).toBeInViewport();
    await expect(
      page.getByRole('menuitem', { name: 'Account settings', exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page.screenshot({ path: resolve(out, `sidebar-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await profile.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Account settings', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Sign out', exact: true })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('menuitem', { name: 'Account settings', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(profile).toBeFocused();
  await expect(page.getByRole('menu', { name: 'Account menu' })).toHaveCount(0);
  expect(logoutRequests).toBe(0);
  await profile.click();
  await page.getByRole('menuitem', { name: 'Account settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
  await button('Back to workspace').click();
  await expect(page.locator('.template-section')).toHaveAttribute('data-featured-template', 'flow');
  await expect(page).toHaveURL(base + '/dashboard');
  await profile.click();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menu', { name: 'Account menu' })).toHaveCount(0);
  expect(logoutRequests).toBe(0);
  checks.push(
    'The avatar opens an account menu without logout; keyboard focus, arrows, Home, Escape, Tab and Account settings work',
  );

  await rotated(async () => {
    await slide(() => page.getByTitle('Create Flowchart canvas', { exact: true }).click());
    await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '9', {
      timeout: 30000,
    });
    await synced();
    await slide(() => button('Back to canvases').click(), true, 'canvas-back-midpoint.png');
    await expect(page).toHaveURL(base + '/dashboard');
  });
  await expect(page.locator('.board-card')).toHaveCount(1);
  checks.push(
    'Canvas back button moves the canvas right and dashboard in from the left at the same 420-ms timing',
  );
  if (!process.env.DASHBOARD_NAVIGATION_ONLY) {
    await cardScale('.board-card');
    checks.push('Saved-canvas cards retain their 90% scale');
    const headers = { Authorization: `Bearer ${credentials.accessToken}` };
    for (const group of ['A', 'B'])
      for (let i = 1; i <= (group === 'B' ? 7 : 6); i++) {
        const status = await page.evaluate(
          async ({ headers, title }) => {
            const result = await fetch('/api/v1/boards', {
              method: 'POST',
              headers: { ...headers, 'Content-Type': 'application/json' },
              body: JSON.stringify({ title }),
            });
            return result.status;
          },
          { headers, title: `Group ${group} ${String(i).padStart(2, '0')}` },
        );
        expect(status).toBe(201);
      }
    await rotated(() => page.reload());
    await expect(page.locator('.board-card')).toHaveCount(14);
    await expect(page.locator('.board-page')).toHaveCount(3);
    await expect(page.locator('.board-thumbnail[data-empty="true"]').first()).toBeVisible();
    const drawnCover = page.getByRole('button', { name: 'Open The next big thing', exact: true });
    const blankCover = page
      .locator('.board-cover:has(.board-thumbnail[data-empty="true"])')
      .first();
    const sizes = await Promise.all([blankCover.boundingBox(), drawnCover.boundingBox()]);
    expect(sizes[0].height).toBeLessThan(sizes[1].height * 0.75);
    const readable = await page
      .locator('.board-card')
      .first()
      .evaluate((card) => {
        const zoom = Number(getComputedStyle(card).zoom);
        return ['.board-name', '.board-meta small'].map(
          (selector) => parseFloat(getComputedStyle(card.querySelector(selector)).fontSize) * zoom,
        );
      });
    expect(readable[0]).toBeGreaterThanOrEqual(15);
    expect(readable[0]).toBeLessThanOrEqual(16);
    expect(readable[1]).toBeGreaterThanOrEqual(12);
    expect(readable[1]).toBeLessThanOrEqual(13);
    await expect(page.getByLabel('Search canvases')).toHaveCSS('font-size', '14px');
    checks.push(
      'Saved titles render at 15.75px, metadata at 12.6px and search at 14px; blank covers are shallower than drawing previews',
    );
    await creationFirst();
    expect((await visibleCards()).length).toBe(6);
    await expect(page.locator('.board-name').first()).toHaveText('Group B 07');
    await expect(button('Previous canvases')).toBeDisabled();
    await expect(button('Next canvases')).toBeEnabled();
    await expect(pageCount).toHaveText('1 of 3');
    await expect(pageCount).toHaveCSS('color', 'rgb(86, 86, 80)');
    await expect(pageCount).toHaveCSS('font-size', '14px');
    await expect(pageCount).toHaveCSS('font-weight', '600');
    expect(await pageCount.evaluate((element) => getComputedStyle(element).fontFamily)).toBe(
      await page
        .locator('.boards-heading h2')
        .evaluate((element) => getComputedStyle(element).fontFamily),
    );
    const countBounds = await pageCount.boundingBox();
    expect(countBounds.x + countBounds.width).toBeLessThan(
      (await button('Previous canvases').boundingBox()).x,
    );
    await alignedCards();
    await edgePeeks(0, 2);
    await page.screenshot({ path: resolve(out, 'canvas-peeks-first.png'), fullPage: true });
    const width = await step();
    await button('Next canvases').click();
    await at(width);
    await expect(pageCount).toHaveText('2 of 3');
    expect((await visibleCards()).length).toBe(6);
    await edgePeeks(2, 2);
    await page.screenshot({ path: resolve(out, 'canvas-peeks-middle.png'), fullPage: true });
    const secondPageTitle = (await visibleCards())[0];
    await button(`Options for ${secondPageTitle}`).click();
    const secondPageMenu = await page.locator('.board-menu').boundingBox();
    expect(secondPageMenu.x).toBeGreaterThan(235);
    expect(secondPageMenu.x + secondPageMenu.width).toBeLessThan(1441);
    await page.keyboard.press('Escape');
    await expect(page.locator('.board-menu')).toHaveCount(0);
    await button('Next canvases').click();
    await at(await maximum());
    await expect(pageCount).toHaveText('3 of 3');
    expect((await visibleCards()).length).toBe(2);
    await edgePeeks(2, 0);
    await page.screenshot({ path: resolve(out, 'canvas-peeks-last.png'), fullPage: true });
    await expect(button('Next canvases')).toBeDisabled();
    await button('Previous canvases').click();
    await at(width);
    await button('Previous canvases').click();
    await at(0);
    await expect(pageCount).toHaveText('1 of 3');
    checks.push(
      'Fourteen saved canvases fill six, six and two slots across three pages, newest first; blank creation stays in the heading',
    );
    checks.push(
      'Two real adjacent cards peek through faded edges on the first/middle/last pages; the scrollbar is hidden while arrow paging remains exact',
    );

    await page.setViewportSize({ width: 1440, height: 700 });
    await reset();
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('.board-cover').first().hover();
    const beforeDown = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 140);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(beforeDown + 20);
    await at(0);
    const beforeUp = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, -100);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(beforeUp - 20);
    await at(0);
    await page.locator('.board-cover').first().hover();
    // Start a separate gesture after Firefox's native wheel-target transaction expires.
    if (engineName === 'firefox') await page.waitForTimeout(1700);
    await page.mouse.wheel(120, 0);
    await expect.poll(x).toBeGreaterThan(50);
    expect(await x()).toBeLessThan(width - 100);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await reset();
    const area = await viewport.boundingBox();
    await page.mouse.move(area.x + area.width * 0.65, area.y + 70);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * 0.35, area.y + 70, { steps: 10 });
    await page.mouse.up();
    await expect.poll(x).toBeGreaterThan(100);
    await expect(page).toHaveURL(base + '/dashboard');
    await viewport.focus();
    await page.keyboard.press('End');
    await at(await maximum());
    await expect(pageCount).toHaveText('3 of 3');
    await page.keyboard.press('Home');
    await at(0);
    await expect(pageCount).toHaveText('1 of 3');
    await viewport.evaluate(
      (element) =>
        (element.scrollLeft = element.firstElementChild.getBoundingClientRect().width * 0.75),
    );
    await expect(pageCount).toHaveText('2 of 3');
    await reset();
    checks.push(
      'Vertical wheel input scrolls the document in both directions without moving the shelf; horizontal trackpad wheel, mouse drag and keyboard navigation remain continuous',
    );

    const search = page.getByLabel('Search canvases');
    const stableFeature = await featured();
    await search.fill('Group B');
    await expect(pageCount).toHaveText('1 of 2');
    await button('Next canvases').click();
    await at(await maximum());
    await expect(pageCount).toHaveText('2 of 2');
    await writeFile(
      resolve(out, 'two-page-layout.json'),
      JSON.stringify(
        await viewport.evaluate((element) => ({
          left: element.scrollLeft,
          width: element.clientWidth,
          scrollWidth: element.scrollWidth,
          bounds: element.getBoundingClientRect().toJSON(),
          pages: [...element.children].map((p) => p.getBoundingClientRect().toJSON()),
          cards: [...element.querySelectorAll('.board-card')].map((card) => ({
            title: card.querySelector('.board-name').textContent,
            ...card.getBoundingClientRect().toJSON(),
          })),
        })),
        null,
        2,
      ),
    );
    expect((await visibleCards()).length).toBe(1);
    await page.screenshot({ path: resolve(out, 'canvas-two-pages.png'), fullPage: true });
    await search.fill('Group A');
    await expect(page.locator('.board-card')).toHaveCount(6);
    await expect(page.locator('.canvas-page-actions')).toHaveCount(0);
    await expect(pageCount).toHaveCount(0);
    await edgePeeks(0, 0);
    await search.fill('Group A 01');
    await expect(page.locator('.board-card')).toHaveCount(1);
    await expect(page.locator('.canvas-page-actions')).toHaveCount(0);
    await edgePeeks(0, 0);
    await search.fill('Nothing matches');
    await expect(page.locator('.board-card')).toHaveCount(0);
    await expect(page.locator('.boards-empty')).toContainText('No canvases match');
    await expect(page.locator('.canvas-page-actions')).toHaveCount(0);
    await creationFirst();
    await page.locator('.boards-empty').getByRole('button', { name: 'Clear search' }).click();
    await expect(page.locator('.board-card')).toHaveCount(14);
    await expect(pageCount).toHaveText('1 of 3');
    expect(await featured()).toBe(stableFeature);
    await search.fill('Group B 01');
    const canvasOptions = button('Options for Group B 01');
    await canvasOptions.focus();
    await page.keyboard.press('Enter');
    await expect(button('Rename')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button('Archive')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Move to workspace')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(button('Archive')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(button('Rename')).toBeFocused();
    await page.keyboard.press('End');
    await expect(button('Delete canvas')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(button('Rename')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(canvasOptions).toBeFocused();
    await expect(page.locator('.board-menu')).toHaveCount(0);
    await page.keyboard.press('ArrowUp');
    await expect(button('Delete canvas')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.board-menu')).toHaveCount(0);
    await canvasOptions.focus();
    await page.keyboard.press('ArrowDown');
    await expect(button('Rename')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('.board-menu')).toHaveCount(0);
    await canvasOptions.click();
    await search.focus();
    await expect(page.locator('.board-menu')).toHaveCount(0);
    checks.push(
      'Canvas options receive focus on keyboard opening; Tab, Shift+Tab, arrows, Home/End, Escape and outside focus preserve navigation and dismiss correctly',
    );
    await canvasOptions.click();
    expect(
      await page
        .locator('.board-menu')
        .evaluate((element) => element.parentElement === document.body),
    ).toBe(true);
    const menu = await page.locator('.board-menu').boundingBox();
    expect(menu.x).toBeGreaterThan(235);
    expect(menu.y + menu.height).toBeLessThan(1001);
    await button('Rename').click();
    await page.getByLabel('Canvas name').fill('Group B renamed');
    await button('Save name').click();
    await search.fill('Group B renamed');
    await expect(button('Open Group B renamed')).toBeVisible();
    await button('Options for Group B renamed').click();
    await button('Archive').click();
    await expect(page.locator('.boards-section')).toBeFocused();
    await button('Archived').click();
    await search.fill('');
    await expect(page.locator('.board-card')).toHaveCount(1);
    await button('Options for Group B renamed').click();
    await button('Unarchive').click();
    await expect(page.locator('.boards-section')).toBeFocused();
    await page.getByRole('button', { name: /^All canvases/ }).click();
    await expect(page.locator('.board-card')).toHaveCount(14);
    checks.push(
      'Search resets paging without rotating templates; empty results offer Clear search; portalled menus rename/archive/unarchive through real APIs',
    );

    await search.fill('The next big thing');
    const card = page.locator('.board-card');
    await card.scrollIntoViewIfNeeded();
    const image = card.locator('img');
    await expect(image).toBeVisible();
    const subject = await image.evaluate(async (img) => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++)
          if (
            pixels[(y * canvas.width + x) * 4 + 3] > 40 &&
            [
              [126, 220, 181],
              [245, 161, 208],
              [255, 220, 88],
              [222, 242, 233],
            ].some((color) =>
              color.every(
                (value, channel) =>
                  Math.abs(pixels[(y * canvas.width + x) * 4 + channel] - value) < 4,
              ),
            )
          )
            return y;
      throw Error('Thumbnail contains no artwork');
    });
    await card.locator('.board-cover').hover();
    await page.waitForTimeout(260);
    const subjectTop = await image.evaluate((img, y) => {
      const box = img.getBoundingClientRect(),
        scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
      return box.y + (box.height - img.naturalHeight * scale) / 2 + y * scale;
    }, subject);
    const cardTop = (await card.boundingBox()).y;
    expect(subjectTop).toBeLessThan(cardTop - 2);
    await expect(card).toHaveCSS('box-shadow', 'rgb(23, 23, 21) 6px 6px 0px 0px');
    await page.screenshot({ path: resolve(out, 'canvas-peek.png') });
    for (let visit = 0; visit < 3; visit++) {
      const feature = page.locator('.template-feature');
      await feature.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(260);
      await feature.hover();
      await page.waitForTimeout(260);
      await expect(feature).toHaveCSS('box-shadow', 'rgb(23, 23, 21) 6px 6px 0px 0px');
      expect(
        await feature.evaluate((el) =>
          [...el.querySelectorAll('.template-object,.template-column')].some(
            (node) => node.getBoundingClientRect().top < el.getBoundingClientRect().top,
          ),
        ),
      ).toBe(true);
      await expect(feature.locator('.template-line')).not.toBeEmpty();
      await page.screenshot({ path: resolve(out, 'template-' + (await featured()) + '.png') });
      await sideTemplateHover(true);
      await rotated(() => page.reload());
    }
    checks.push(
      'All three spotlight variants rotate with their own pun and foreground peek; both side templates lift subtly while all artwork stays inside their cards',
    );

    await search.fill('');
    await page.evaluate(() => scrollTo(0, 0));
    for (const [width, height, size] of [
      [1440, 1000, 6],
      [1024, 768, 6],
      [768, 900, 4],
      [390, 844, 2],
      [320, 568, 2],
    ]) {
      await page.setViewportSize({ width, height });
      await reset();
      await page.waitForTimeout(260);
      await creationFirst();
      await expect(pageCount).toHaveText(`1 of ${Math.ceil(14 / size)}`);
      if (width > 600) await alignedCards();
      await expect.poll(async () => (await visibleCards()).length).toBe(size);
      await edgePeeks(0, 2);
      const pageWidth = await step();
      await button('Next canvases').click();
      await at(pageWidth);
      await expect(pageCount).toHaveText(`2 of ${Math.ceil(14 / size)}`);
      await edgePeeks(2, 2);
      await reset();
      await expect(pageCount).toHaveText(`1 of ${Math.ceil(14 / size)}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await cardScale('.board-card');
      await sideTemplateHover();
      await page.screenshot({ path: resolve(out, `dashboard-${width}.png`), fullPage: true });
      await profile.click();
      await expect(page.getByRole('menu', { name: 'Account menu' })).toBeInViewport();
      await expect(page.getByRole('menuitem', { name: 'Sign out', exact: true })).toBeVisible();
      expect(
        await page.getByRole('menu', { name: 'Account menu' }).evaluate((panel) =>
          [...panel.querySelectorAll('[role="menuitem"]')].every((item) => {
            const rect = item.getBoundingClientRect();
            return [rect.left + 8, rect.right - 8].every((x) =>
              [rect.top + 8, rect.bottom - 8].every((y) =>
                item.contains(document.elementFromPoint(x, y)),
              ),
            );
          }),
        ),
      ).toBe(true);
      if (width === 390 || width === 1440)
        await page.screenshot({ path: resolve(out, `profile-${width}.png`) });
      await page.keyboard.press('Escape');
    }
    checks.push(
      'Desktop/tablet/phone layouts show at most two readable rows, with no document-wide horizontal overflow',
    );
    checks.push(
      'Desktop/tablet card columns align with the heading and template; muted page counts sit left of the arrows and update for arrow, continuous and keyboard scrolling, filtering and responsive page sizes',
    );
    if (engineName === 'chromium') {
      await viewport.scrollIntoViewIfNeeded();
      const touch = await context.newCDPSession(page);
      await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      const box = await viewport.boundingBox();
      const start = box.x + box.width * 0.8,
        end = box.x + box.width * 0.2,
        y = box.y + 70;
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: start, y }],
      });
      for (let i = 1; i <= 12; i++) {
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: start + ((end - start) * i) / 12, y }],
        });
        await new Promise((done) => setTimeout(done, 16));
      }
      await new Promise((done) => setTimeout(done, 150));
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(x).toBeGreaterThan(50);
      await expect(page).toHaveURL(base + '/dashboard');
      await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await touch.detach();
      checks.push(
        'A native Chromium touch swipe scrolls the phone carousel without opening a canvas',
      );
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await reset();
  await slide(() => page.locator('.board-cover').first().click());
  await synced();
  await page.setViewportSize({ width: 390, height: 844 });
  await slide(() => button('Back to dashboard').click(), true, 'dashboard-logo-midpoint.png');
  await expect(page).toHaveURL(base + '/dashboard');
  checks.push('The SyncTeam logo performs the same reverse slide on the phone layout');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await slide(() => page.locator('.board-cover').first().click());
  await synced();
  await slide(() => page.goBack(), true);
  await expect(page).toHaveURL(base + '/dashboard');
  await slide(() => page.goForward());
  await synced();
  await slide(() => button('Back to canvases').click(), true);
  checks.push(
    'Browser Back reverses the slide; browser Forward restores the incoming canvas direction',
  );
  const canInterrupt = await armSlides();
  await page.locator('.board-cover').first().click();
  if (canInterrupt)
    await page.evaluate(async () => {
      await window.__dashboardTransitions[0].ready;
      document
        .getAnimations()
        .filter((animation) => animation.animationName?.startsWith('auth-slide-'))
        .forEach((animation) => animation.pause());
    });
  await page.goBack();
  await expect(page).toHaveURL(base + '/dashboard');
  if (canInterrupt)
    await page.evaluate(async () => {
      await Promise.allSettled(
        window.__dashboardTransitions.map((transition) => transition.finished),
      );
    });
  await expect.poll(() => page.locator('html').getAttribute('data-auth-slide')).toBeNull();
  checks.push(
    'Browser Back during an unfinished opening leaves the dashboard visible and clears transition state',
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await armSlides();
  await page.locator('.board-cover').first().hover();
  await expect(page.locator('.board-card').first()).toHaveCSS('transform', 'none');
  await page.locator('.board-cover').first().click();
  await synced();
  expect(await page.evaluate(() => window.__dashboardSlides)).toBe(0);
  await button('Back to dashboard').click();
  await expect(page).toHaveURL(base + '/dashboard');
  expect(await page.evaluate(() => window.__dashboardSlides)).toBe(0);
  await expect(page.locator('.board-card')).toHaveCount(
    process.env.DASHBOARD_NAVIGATION_ONLY ? 1 : 14,
  );
  const countBeforeCreation = await page.locator('.board-card').count();
  await button('Create a new canvas').click();
  await synced();
  await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '0');
  await button('Back to dashboard').click();
  await expect(page).toHaveURL(base + '/dashboard');
  await expect(page.locator('.board-card')).toHaveCount(countBeforeCreation + 1);
  await creationFirst();
  await expect(page.locator('.board-name').first()).toHaveText('Untitled canvas');
  await page.reload();
  await expect(page.locator('.board-card')).toHaveCount(countBeforeCreation + 1);
  await expect(button('Create a new canvas')).toBeVisible();
  await creationFirst();
  await expect(page.locator('.board-name').first()).toHaveText('Untitled canvas');
  checks.push(
    'The top-right New canvas action opens an empty canvas; the new saved canvas is first and survives reload',
  );
  await button('Open The next big thing').click();
  await synced();
  await button('Rectangle').click();
  await page.mouse.move(440, 350);
  await page.mouse.down();
  await page.mouse.move(580, 440, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '10');
  await synced();
  await button('Back to dashboard').click();
  await expect(page.locator('.board-name').first()).toHaveText('The next big thing');
  await creationFirst();
  await page.reload();
  await expect(page.locator('.board-name').first()).toHaveText('The next big thing');
  checks.push(
    'Editing an older canvas durably moves it into the first saved-card slot, including after reload',
  );
  expect(errors).toEqual([]);
  checks.push(
    'Template creation and saved-card opening reuse the page slide; reduced motion suppresses slides and hover movement',
  );
  expect(logoutRequests).toBe(0);
  const failedLogout = (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 'UNAVAILABLE', message: 'Sign-out service is temporarily unavailable.' },
      }),
    });
  await page.route('**/api/v1/auth/logout', failedLogout);
  await profile.click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('menu', { name: 'Account menu' }).getByRole('alert')).toContainText(
    'temporarily unavailable',
  );
  await expect(page.getByRole('menuitem', { name: 'Sign out', exact: true })).toBeEnabled();
  await expect(page).toHaveURL(base + '/dashboard');
  expect(logoutRequests).toBe(1);
  await page.unroute('**/api/v1/auth/logout', failedLogout);
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(base + '/');
  expect(logoutRequests).toBe(2);
  await page.goto(base + '/dashboard');
  await expect(page.getByRole('heading', { name: 'Welcome back.', exact: true })).toBeVisible();
  checks.push(
    'Opening the profile never logs out; failed explicit logout remains retryable, and successful retry revokes the session and protects private routes',
  );
  passed = true;
} finally {
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify({ passed, engine: engineName, checks, cardSizes, errors }, null, 2),
  );
  for (const check of checks) console.log(`PASS ${check}`);
  await browser.close();
  for (const socket of sockets) socket.destroy();
  if (proxy) await new Promise((done) => proxy.close(done));
}
