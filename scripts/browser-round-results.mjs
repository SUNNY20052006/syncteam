import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
const out = resolve(process.env.BROWSER_ARTIFACTS ?? 'docs/screenshots/round-results');
await mkdir(out, { recursive: true });
const report = {
  checks: [],
  errors: [],
  screenshots: [],
  scope:
    'Three isolated authenticated Chromium users, compiled HTTPS host and local MongoDB replica set. Native input, real shared timer and manual round endings. No deployment or external mail.',
};
const users = [];
let fixture, browser, game, boardId;
const button = (p, name) => p.getByRole('button', { name, exact: true });
async function check(name, fn) {
  await fn();
  report.checks.push(name);
  console.log('PASS ' + name);
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
}
async function shot(p, name) {
  await p.screenshot({ path: resolve(out, name), animations: 'disabled' });
  report.screenshots.push(name);
}
async function api(path, body, who = users[0], method) {
  const r = await fixture.https('/api/v1' + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { Authorization: 'Bearer ' + who.token },
    ...(body ? { body } : {}),
  });
  assert.ok(r.status >= 200 && r.status < 300, `${path}: ${r.status} ${r.body}`);
  return r.json();
}
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText(/All changes synced|Private round/, {
    timeout: 30000,
  });
}
async function point(p, x, y, secret = false) {
  return p.evaluate(
    ({ x, y, secret }) => {
      const root = secret
        ? document.querySelector('.private-drawing-area')
        : document.querySelector('.canvas-shell');
      const s = window.Konva.stages.find(
          (s) =>
            s.container()?.isConnected &&
            root.contains(s.container()) &&
            (secret || !s.container().closest('.private-drawing-area')),
        ),
        r = s.container().getBoundingClientRect();
      return { x: r.x + s.x() + x * s.scaleX(), y: r.y + s.y() + y * s.scaleY() };
    },
    { x, y, secret },
  );
}
async function path(p, a, b, secret = false) {
  a = await point(p, ...a, secret);
  b = await point(p, ...b, secret);
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move(b.x, b.y, { steps: 8 });
  await p.mouse.up();
}
async function click(p, x, y) {
  const a = await point(p, x, y);
  await p.mouse.click(a.x, a.y);
}
async function pen(p) {
  await button(p, 'Pen').click();
  if (await p.locator('.brush-menu').count()) await button(p, 'Normal brush').click();
}
async function create(mode, duration = 60, players = 2) {
  boardId = (await api('/boards', { title: 'Round results ' + mode })).board.id;
  for (const u of users.slice(1, players))
    await api(`/boards/${boardId}/members`, { email: u.email, role: 'editor' });
  game = (
    await api(`/boards/${boardId}/game-sessions`, {
      mode,
      prompt: 'A little ' + mode + ' creature',
      duration,
    })
  ).session;
  for (const u of users.slice(1, players))
    game = (
      await api(
        `/game-sessions/${game.id}/actions`,
        { action: 'join', revision: game.revision, requestId: crypto.randomUUID() },
        u,
      )
    ).session;
  for (const u of users.slice(0, players)) {
    await u.page.goto(`${fixture.origin}/board/${boardId}?panel=play&session=${game.id}`);
    await synced(u.page);
  }
  await button(users[0].page, 'Start round').click();
  for (const u of users.slice(0, players)) {
    await expect(u.page.getByRole('dialog')).toHaveCount(0);
    await expect(button(u.page, 'Playing')).toBeVisible();
    await expect(button(u.page, 'Playing')).toHaveCSS('background-color', 'rgb(255, 220, 88)');
  }
  game = (await api(`/game-sessions/${game.id}`)).session;
}
async function end(p) {
  await button(p, 'Game options').click();
  await button(p, 'End round').click();
}
async function result(p, secret = false) {
  await expect(p.getByLabel('Saved round result')).toBeVisible({ timeout: 20000 });
  await expect(p.getByLabel('Saved round result').locator('img')).toHaveCount(secret ? 2 : 1);
  await expect(p.locator('.game-area-label')).toHaveCount(0);
}
try {
  fixture = await productionFixture({
    port: 6943,
    deployment: 'compact',
    environment: { SYNC_PREVIEWS: '1', AUTH_RATE_LIMIT: '500', LOG_LEVEL: 'warn' },
  });
  process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
  process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
  browser = await chromium.launch({
    headless: true,
    downloadsPath: resolve('.tmp'),
    args: [
      ...browserArgs(),
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
    ],
  });
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
      page = await context.newPage(),
      email = `results-${Date.now()}-${i}@example.com`,
      password = 'results browser fixture password';
    page.on('pageerror', (e) => report.errors.push(e.message));
    const reg = await fixture.https('/api/v1/auth/register', {
      method: 'POST',
      body: { email, password, displayName: ['Alex', 'Jamie', 'Morgan'][i] },
    });
    assert.equal(reg.status, 201);
    const r = reg.json();
    users.push({ page, context, email, id: r.user.id, token: r.accessToken });
    await page.goto(fixture.origin + '/signin');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button(page, 'Sign in').click();
    await button(page, 'Create a new canvas').waitFor();
  }
  const [p, q, z] = users.map((u) => u.page);
  await check(
    'Manual secret ending reveals both drawings automatically and Playing is yellow',
    async () => {
      await create('secret-reveal');
      const privateBounds = () => p.locator('.private-drawing-area .konvajs-content').boundingBox();
      const desktopBounds = await privateBounds();
      await p.setViewportSize({ width: 390, height: 844 });
      const mobilePlaying = await button(p, 'Playing').boundingBox();
      assert.ok(
        mobilePlaying.x >= 0 && mobilePlaying.x + mobilePlaying.width <= 390,
        'Playing must stay inside the mobile header',
      );
      await p.setViewportSize({ width: 1440, height: 1000 });
      await expect
        .poll(async () => {
          const current = await privateBounds();
          return ['x', 'y', 'width', 'height'].every(
            (key) => Math.abs(current[key] - desktopBounds[key]) < 1,
          );
        })
        .toBe(true);
      await expect(p.locator('.private-drawing')).toContainText('Your drawing is private.');
      await expect(q.locator('.private-drawing')).toContainText('Your drawing is private.');
      await path(p, [100, 100], [250, 230], true);
      await path(q, [330, 120], [400, 260], true);
      await expect(q.locator('.private-drawing')).toContainText('Saved privately to the server');
      await end(p);
      await result(p, true);
      await result(q, true);
      await expect(p.getByLabel('Saved round result')).toContainText('Ended by the host');
      await shot(p, 'secret-manual-result.png');
      const r = await api(`/game-sessions/${game.id}/results/1`);
      assert.equal(r.objects.filter((o) => o.type === 'pen').length, 2);
    },
  );
  await check(
    'Round history stays on the canvas, enlarges old results and returns with Back',
    async () => {
      const frozen = await api(`/game-sessions/${game.id}/results/1`);
      await button(p, 'Back').click();
      await expect(p.getByLabel('Round results').locator('.round-result-card')).toHaveCount(1);
      const rail = await p.locator('.game-results-gallery').boundingBox(),
        controls = await p.locator('.canvas-games-controls').boundingBox();
      assert.ok(rail.x > controls.x + controls.width);
      await shot(p, 'results-history.png');
      await button(p, 'Another round').click();
      await button(p, 'Start round').click();
      await expect(p.locator('.private-drawing')).toContainText('Your drawing is private.');
      await path(p, [70, 70], [110, 180], true);
      await end(p);
      await result(p, true);
      await button(p, 'Back').click();
      await expect(p.locator('.round-result-card')).toHaveCount(2);
      await p.getByRole('button', { name: /View .*round 1$/ }).click();
      await result(p, true);
      assert.deepEqual((await api(`/game-sessions/${game.id}/results/1`)).objects, frozen.objects);
      await button(p, 'Back').click();
      await expect(p.getByRole('dialog', { name: 'Canvas games' })).toBeVisible();
    },
  );
  await check(
    'A real shared timer opens the complete result for both users and freezes it',
    async () => {
      await create('draw-together', 12);
      await pen(p);
      await pen(q);
      await path(p, [game.area.x + 100, game.area.y + 100], [game.area.x + 300, game.area.y + 300]);
      await path(q, [game.area.x + 500, game.area.y + 150], [game.area.x + 620, game.area.y + 280]);
      await synced(p);
      await synced(q);
      await result(p);
      await result(q);
      await expect(p.getByLabel('Saved round result')).toContainText('Time ran out');
      await shot(p, 'shared-timer-result.png');
      const old = await api(`/game-sessions/${game.id}/results/1`);
      assert.equal(old.objects.length, 2);
      await button(p, 'Close dialog').click();
      await button(p, 'Rectangle').click();
      await path(p, [game.area.x + 400, game.area.y + 400], [game.area.x + 470, game.area.y + 460]);
      await synced(p);
      assert.deepEqual((await api(`/game-sessions/${game.id}/results/1`)).objects, old.objects);
    },
  );
  await check('Doodle manual and final-turn endings open results for all three users', async () => {
    await create('pass-the-doodle', 60, 3);
    await pen(p);
    await path(p, [game.area.x + 100, game.area.y + 100], [game.area.x + 250, game.area.y + 250]);
    await synced(p);
    await end(p);
    for (const u of users) await result(u.page);
    await shot(p, 'doodle-manual-result.png');
    await button(p, 'Back').click();
    await button(p, 'Another round').click();
    await button(p, 'Start round').click();
    await expect(button(p, 'Playing')).toBeVisible();
    game = (await api(`/game-sessions/${game.id}`)).session;
    await pen(p);
    await path(p, [game.area.x + 110, game.area.y + 120], [game.area.x + 270, game.area.y + 230]);
    await synced(p);
    await button(p, 'Game options').click();
    await button(p, 'Pass to next player').click();
    await expect(q.locator('.round-permission')).toContainText('Your turn');
    await pen(q);
    await path(q, [game.area.x + 350, game.area.y + 130], [game.area.x + 460, game.area.y + 260]);
    await synced(q);
    await button(q, 'Game options').click();
    await button(q, 'Pass to next player').click();
    await expect(z.locator('.round-permission')).toContainText('Your turn');
    await pen(z);
    await path(z, [game.area.x + 570, game.area.y + 160], [game.area.x + 670, game.area.y + 310]);
    await synced(z);
    await button(z, 'Game options').click();
    await button(z, 'Pass to next player').click();
    for (const u of users) await result(u.page);
    await shot(p, 'doodle-all-turns-result.png');
    assert.equal((await api(`/game-sessions/${game.id}/results/2`)).objects.length, 3);
  });
  await check(
    'The pencil edits the saved sticker without inserting it, and Done returns to the drawer',
    async () => {
      // The game checks leave rooms cached on the compact host. Start the
      // sticker checks with an empty room cache, keeping the same room limit.
      await Promise.all(users.map((u) => u.page.goto(fixture.origin + '/dashboard')));
      await fixture.restartHost();
      boardId = (await api('/boards', { title: 'Sticker edit review' })).board.id;
      await p.goto(fixture.origin + '/board/' + boardId);
      await synced(p);
      await button(p, 'Rectangle').click();
      await path(p, [420, 230], [580, 350]);
      await synced(p);
      await button(p, 'Make sticker').click();
      await button(p, 'Add a sticker').click();
      await button(p, 'Save your drawing as a sticker').click();
      await p.getByLabel('Sticker name').fill('Editable keepsake');
      await button(p, 'Save selection as sticker').click();
      await expect(p.locator('.sticker-tile')).toHaveCount(1);
      const before = (await api(`/boards/${boardId}/preview`)).objects.length;
      await button(p, 'Edit sticker Editable keepsake').click();
      await expect(p.locator('.sticker-editor')).toBeVisible();
      await synced(p);
      await button(p, 'Ellipse').click();
      await path(p, [410, 260], [510, 350]);
      await synced(p);
      await shot(p, 'sticker-editor.png');
      await button(p, 'Done editing').click();
      await expect(p.getByRole('dialog', { name: 'Your sticker drawer' })).toBeVisible();
      assert.equal((await api(`/boards/${boardId}/preview`)).objects.length, before);
      const sticker = (await api('/stickers')).stickers.find((s) => s.name === 'Editable keepsake');
      assert.equal(sticker.objects.length, 2);
      await button(p, 'Insert Editable keepsake').click();
      await expect(p.getByRole('dialog')).toHaveCount(0);
      await synced(p);
      assert.equal((await api(`/boards/${boardId}/preview`)).objects.length, before + 2);
    },
  );
  await check(
    'Sharing opens a link panel with an independent permission button and works for a signed-in nonmember',
    async () => {
      await button(p, 'Your stickers').click();
      await button(p, 'Share sticker Editable keepsake').click();
      const popup = p.getByRole('dialog', { name: 'Share sticker', exact: true });
      await expect(popup).toBeVisible();
      await button(p, 'Allow sharing for signed-in users').click();
      await expect(button(p, 'Sharing enabled for signed-in users')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const url = await popup.getByLabel('Sticker link').inputValue();
      assert.ok(url.includes('/dashboard?sticker='));
      await shot(p, 'sticker-share-panel.png');
      await z.goto(url);
      await expect(z.getByRole('dialog', { name: 'Shared sticker' })).toBeVisible();
      await button(z, 'Add to my drawer').click();
      await expect(button(z, 'Saved to your drawer')).toBeDisabled();
      const original = (await api('/stickers')).stickers.find(
        (s) => s.name === 'Editable keepsake',
      );
      const mine = (await api('/stickers', undefined, users[2])).stickers.find(
        (s) => s.sourceStickerId === original.id,
      );
      assert.ok(mine);
      assert.notEqual(mine.assetBoardId, original.assetBoardId);
      await p.keyboard.press('Escape');
      await expect(p.getByRole('dialog', { name: 'Your sticker drawer' })).toBeVisible();
      await button(p, 'Close dialog').click();
    },
  );
  await check(
    'Reactions use a small anchored popup, animate for one second, settle and attach normally',
    async () => {
      await button(p, 'React to a drawing').click();
      const popup = p.getByRole('dialog', { name: 'Reactions', exact: true });
      await expect(popup).toBeVisible();
      const r = await popup.boundingBox();
      assert.ok(r.width <= 340 && r.height < 250);
      await expect(p.locator('.reaction-intro')).toHaveCount(1);
      const animations = await popup
        .locator('.reaction-art')
        .evaluateAll((icons) =>
          icons.map((icon) =>
            [...icon.querySelectorAll('*')].some(
              (el) => getComputedStyle(el).animationName !== 'none',
            ),
          ),
        );
      assert.deepEqual(animations, [true, true, true, true, true]);
      await p.waitForTimeout(1150);
      await expect(p.locator('.reaction-intro')).toHaveCount(0);
      await shot(p, 'reaction-popup.png');
      await button(p, 'heart').click();
      await expect(popup).toHaveCount(0);
      await click(p, 450, 270);
      await expect(p.locator('.reaction-badges button')).toHaveCount(1);
    },
  );
  await check(
    'Eraser keeps the eraser toolbox icon, square canvas cursor and adjustable size',
    async () => {
      await expect(button(p, 'Eraser').locator('.lucide-eraser')).toHaveCount(1);
      await button(p, 'Eraser').click();
      await p.getByLabel('Thickness', { exact: true }).fill('24');
      const at = await point(p, 510, 300);
      await p.mouse.move(at.x, at.y);
      await expect(p.locator('.eraser-outline')).toBeVisible();
      assert.ok((await p.locator('.eraser-outline').boundingBox()).width > 15);
      await shot(p, 'eraser-cursor.png');
    },
  );
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (e) {
  report.failure = e.stack;
  for (const [i, u] of users.entries())
    await u.page.screenshot({ path: resolve(out, 'failure-' + i + '.png') }).catch(() => {});
  throw e;
} finally {
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await fixture?.close();
}
