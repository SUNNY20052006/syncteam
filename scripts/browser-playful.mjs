import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import * as Y from 'yjs';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
const out = resolve('.cache/playful-browser');
await mkdir(out, { recursive: true });
const report = {
  checks: [],
  errors: [],
  scope:
    'Four isolated browser contexts against the compiled compact HTTPS host and an isolated local replica set. No hosted deployment or external mail.',
};
let fixture, browser;
const users = [];
const button = (p, name) =>
  p.getByRole('button', { name: name === 'Play' ? /^Play(?:ing)?$/ : name, exact: true });
async function check(name, fn) {
  await fn();
  report.checks.push(name);
  console.log('PASS ' + name);
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
}
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText(/All changes synced|Private round/, {
    timeout: 30000,
  });
}
async function exported(p, format = 'json') {
  await button(p, 'Export canvas').click();
  const pending = p.waitForEvent('download');
  await button(
    p,
    { json: 'JSON · local backup', svg: 'SVG · entire canvas', png: 'PNG · entire canvas' }[format],
  ).click();
  return readFile(await (await pending).path());
}
async function objects(p) {
  return JSON.parse(String(await exported(p))).objects;
}
async function count(n) {
  for (const u of users) {
    await expect(u.page.locator('.canvas-shell')).toHaveAttribute('data-object-count', String(n));
    await synced(u.page);
  }
}
async function point(p, x, y) {
  return p.evaluate(
    ({ x, y }) => {
      const s = window.Konva.stages.find((s) => s.container()?.isConnected),
        r = s.container().getBoundingClientRect();
      return { x: r.x + s.x() + x * s.scaleX(), y: r.y + s.y() + y * s.scaleY() };
    },
    { x, y },
  );
}
async function stroke(p, x, y) {
  const a = await point(p, x, y),
    b = await point(p, x + 70, y + 40);
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move(b.x, b.y, { steps: 8 });
  await p.mouse.up();
}
async function close(p) {
  if (await p.getByRole('button', { name: 'Close reactions', exact: true }).count())
    await button(p, 'Close reactions').click();
  else await button(p, 'Close dialog').click();
  await expect(p.getByRole('dialog')).toHaveCount(0);
}
async function api(path, body, method = 'POST', who = users[0]) {
  const r = await fixture.https('/api/v1' + path, {
    method,
    headers: { Authorization: `Bearer ${who.token}` },
    ...(body ? { body } : {}),
  });
  assert.ok(r.status >= 200 && r.status < 300, `${method} ${path}: ${r.status} ${r.body}`);
  return r.json();
}
let boardId, original;
try {
  fixture = await productionFixture({
    port: 6543,
    deployment: 'compact',
    environment: {
      SYNC_PREVIEWS: '1',
      SYNC_PREVIEW_AUTH_CACHE: '1',
      SYNC_CPU_BUDGET: '0.25',
      AUTH_RATE_LIMIT: '500',
      LOG_LEVEL: 'warn',
    },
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
      '--disable-backgrounding-occluded-windows',
    ],
  });
  for (let i = 0; i < 4; i++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
      page = await context.newPage(),
      email = `playful-${Date.now()}-${i}@example.com`,
      password = 'playful browser test password';
    page.on('pageerror', (e) => report.errors.push(e.message));
    await page.goto(fixture.origin + '/signup');
    await page.getByLabel('Your name').fill(`Player ${i + 1}`);
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button(page, 'Create your account').click();
    await button(page, 'Create a new canvas').waitFor();
    const r = await fixture.https('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    assert.equal(r.status, 200);
    const data = r.json();
    users.push({ context, page, email, token: data.accessToken, id: data.user.id });
  }
  boardId = (await api('/boards', { title: 'Playful acceptance' })).board.id;
  for (const u of users.slice(1))
    await api(`/boards/${boardId}/members`, { email: u.email, role: 'editor' });
  for (const u of users) {
    await u.page.goto(`${fixture.origin}/board/${boardId}`);
    await synced(u.page);
  }
  if (process.env.PLAYFUL_TIMER_ONLY !== '1') {
    await check(
      'Four editors draw four different brushes, with matching reloads and exports',
      async () => {
        const kinds = ['Chalk', 'Neon', 'Rainbow', 'Pixel'];
        for (let i = 0; i < 4; i++) {
          const p = users[i].page;
          await button(p, 'Pen').click();
          await button(p, `${kinds[i]} brush`).click();
          await stroke(p, 350 + i * 140, 200 + i * 85);
        }
        await count(4);
        original = await objects(users[0].page);
        assert.deepEqual(
          original.map((o) => o.brush.kind).sort(),
          kinds.map((x) => x.toLowerCase()).sort(),
        );
        for (const u of users) {
          await u.page.reload();
          await synced(u.page);
          assert.deepEqual(await objects(u.page), original);
        }
        const svg = String(await exported(users[0].page, 'svg'));
        for (const kind of kinds) assert.ok(svg.includes(`data-brush="${kind.toLowerCase()}"`));
        assert.ok((await exported(users[0].page, 'png')).length > 1000);
        await users[0].page.screenshot({ path: resolve(out, 'four-brushes.png') });
      },
    );
    await check(
      'Brush picker deep links, browser Back and local undo preserve other editors’ work',
      async () => {
        const p = users[0].page;
        await button(p, 'Pen').click();
        await button(p, 'Chalk brush').click();
        await stroke(p, 400, 650);
        await count(5);
        await p.keyboard.press('Control+z');
        await count(4);
        await p.keyboard.press('Control+Shift+z');
        await count(5);
        await p.keyboard.press('Control+z');
        await count(4);
        await button(p, 'Play').click();
        await expect(p.getByRole('dialog')).toBeVisible();
        await p.goBack();
        await expect(p.getByRole('dialog')).toHaveCount(0);
        assert.equal(new URL(p.url()).pathname, `/board/${boardId}`);
      },
    );
    await check('Styled strokes resize their geometry and preserve local undo', async () => {
      const p = users[0].page,
        o = original[0];
      await button(p, 'Select').click();
      const at = await point(p, o.x + 35, o.y + 20);
      await p.mouse.click(at.x, at.y);
      const handle = await p.evaluate(() => {
        const s = window.Konva.stages.find((s) => s.container()?.isConnected),
          n = s.findOne('.bottom-right'),
          r = s.container().getBoundingClientRect();
        if (!n) throw Error('Missing resize handle');
        const a = n.getAbsolutePosition();
        return { x: r.x + a.x, y: r.y + a.y };
      });
      await p.mouse.move(handle.x, handle.y);
      await p.mouse.down();
      await p.mouse.move(handle.x + 35, handle.y + 25, { steps: 5 });
      await p.mouse.up();
      await synced(p);
      const changed = (await objects(p)).find((n) => n.id === o.id);
      assert.ok(changed.w > o.w + 10);
      assert.deepEqual(changed.brush, o.brush);
      assert.ok(changed.points.at(-2) > o.points.at(-2));
      await p.keyboard.press('Control+z');
      await synced(p);
      assert.deepEqual(
        (await objects(p)).find((n) => n.id === o.id),
        o,
      );
    });
    await check('Offline brush drawing survives reload and rejoins the shared canvas', async () => {
      const { page: p, context } = users[3];
      await button(p, 'Pen').click();
      await button(p, 'Pixel brush').click();
      await context.setOffline(true);
      await stroke(p, 400, 650);
      await expect(p.locator('.canvas-shell')).toHaveAttribute('data-object-count', '5');
      await p.reload();
      await expect(p.locator('.canvas-shell')).toHaveAttribute('data-object-count', '5');
      const offline = await objects(p);
      assert.ok(offline.some((o) => o.x >= 399 && o.y >= 649 && o.brush?.kind === 'pixel'));
      await context.setOffline(false);
      await count(5);
      await button(p, 'Select').click();
      const at = await point(p, 435, 670);
      await p.mouse.click(at.x, at.y);
      await p.keyboard.press('Delete');
      await count(4);
    });
    await check('Reactions attach, group, withdraw and follow moved artwork', async () => {
      for (const u of users.slice(0, 2)) {
        const p = u.page;
        await button(p, 'React to a drawing').click();
        await button(p, 'heart').click();
        await expect(p.getByRole('dialog')).toHaveCount(0);
        const a = await point(p, original[0].x + 35, original[0].y + 20);
        await p.mouse.click(a.x, a.y);
      }
      for (const u of users)
        await expect(u.page.locator('.reaction-badges button')).toContainText('2');
      const p = users[0].page,
        before = await p.locator('.reaction-badges button').boundingBox();
      await button(p, 'Select').click();
      const a = await point(p, original[0].x + 15, original[0].y + 8);
      await p.mouse.move(a.x, a.y);
      await p.mouse.down();
      await p.mouse.move(a.x + 45, a.y + 30, { steps: 6 });
      await p.mouse.up();
      await synced(p);
      const after = await p.locator('.reaction-badges button').boundingBox();
      assert.ok(after.x > before.x + 25);
      await p.locator('.reaction-badges button').click();
      for (const u of users)
        await expect(u.page.locator('.reaction-badges button')).not.toContainText('2');
    });
    let sticker;
    await check(
      'Sticker creation, authorized sharing, insertion, credit and library deletion',
      async () => {
        const p = users[0].page;
        await button(p, 'Share canvas').click();
        await p.getByLabel('Allow members to save sticker copies with creator credit.').check();
        await close(p);
        await button(p, 'Select').click();
        const a = await point(p, original[1].x + 35, original[1].y + 20);
        await p.mouse.click(a.x, a.y);
        await button(p, 'Make sticker').click();
        await button(p, 'Add a sticker').click();
        await button(p, 'Save your drawing as a sticker').click();
        await p.getByLabel('Sticker name').fill('A neon keepsake');
        await p.getByLabel('Allow sharing', { exact: true }).check();
        await button(p, 'Save selection as sticker').click();
        await expect(p.locator('.sticker-list article')).toContainText('A neon keepsake');
        sticker = (await api('/stickers', null, 'GET')).stickers[0];
        await close(p);
        const q = users[1].page;
        await q.goto(`${fixture.origin}/board/${boardId}?panel=stickers&sticker=${sticker.id}`);
        await button(q, 'Add a sticker').click();
        await button(q, 'Use a shared sticker ID').click();
        await button(q, 'Find shared sticker').click();
        await button(q, 'Insert A neon keepsake').click();
        await count(5);
        await expect(q.locator('.creation-credits')).toContainText('Creator credits');
        await p.goto(`${fixture.origin}/board/${boardId}?panel=stickers`);
        await button(p, 'Remove from library').click();
        await expect(p.locator('.sticker-list article')).toHaveCount(0);
        await close(p);
        await count(5);
      },
    );
    let game;
    await check(
      'Draw Together lobby, four-player joining, authoritative pause/resume and saved rounds',
      async () => {
        const p = users[0].page;
        await button(p, 'Play').click();
        await button(p, 'Draw this together').click();
        await p.getByLabel('Same prompt for everyone').fill('A café for ghosts');
        await button(p, 'Create lobby').click();
        await expect(p.locator('.player-order')).toBeVisible();
        await expect(p.getByRole('dialog')).toContainText('lobby');
        game = (await api(`/boards/${boardId}/playful`, null, 'GET')).sessionId;
        for (const u of users.slice(1)) {
          await u.page.goto(`${fixture.origin}/board/${boardId}?panel=play&session=${game}`);
          await expect
            .poll(async () =>
              (await api(`/game-sessions/${game}`, null, 'GET', u)).session.participants.includes(
                u.id,
              ),
            )
            .toBe(true);
          await close(u.page);
        }
        await expect(p.locator('.player-order li')).toHaveCount(4);
        await button(p, 'Start round').click();
        await expect(p.getByRole('dialog')).toHaveCount(0);
        await button(p, 'Game options').click();
        await button(p, 'Pause').click();
        await expect(p.getByRole('dialog')).toContainText('paused');
        await button(p, 'Resume').click();
        await expect(p.getByRole('dialog')).toHaveCount(0);
        await button(p, 'Pen').click();
        await button(p, 'Pixel brush').click();
        const state = (await api(`/game-sessions/${game}`, null, 'GET')).session;
        await stroke(p, state.area.x + 300, state.area.y + 300);
        await count(6);
        await button(p, 'Play').click();
        await button(p, 'End round').click();
        for (const u of users) {
          await expect(u.page.getByLabel('Saved round result')).toBeVisible({ timeout: 20000 });
          await expect(u.page.getByLabel('Saved round result').locator('img')).toHaveCount(1);
          await close(u.page);
        }
      },
    );
    await check(
      'Secret Reveal keeps private recovery and reveals side by side only after the timer',
      async () => {
        const p = users[0].page;
        await button(p, 'Play').click();
        await button(p, 'Other games').click();
        await button(p, 'Secret drawing reveal').click();
        await p.getByLabel('Seconds', { exact: true }).fill('30');
        await button(p, 'Create lobby').click();
        await expect(p.locator('.player-order')).toBeVisible();
        game = (await api(`/boards/${boardId}/playful`, null, 'GET')).sessionId;
        const q = users[1].page;
        await q.goto(`${fixture.origin}/board/${boardId}?panel=play&session=${game}`);
        await expect
          .poll(async () =>
            (
              await api(`/game-sessions/${game}`, null, 'GET', users[1])
            ).session.participants.includes(users[1].id),
          )
          .toBe(true);
        await expect(p.locator('.player-order li')).toHaveCount(2);
        await button(p, 'Start round').click();
        await expect(p.locator('.private-drawing-area canvas').first()).toBeVisible();
        for (const page of [p, q]) {
          const area = await page.locator('.private-drawing-area').boundingBox();
          await expect(page.locator('.private-drawing')).toContainText('Your drawing is private.');
          await page.mouse.move(area.x + 60, area.y + 60);
          await page.mouse.down();
          await page.mouse.move(area.x + 140, area.y + 110, { steps: 120 });
          await page.mouse.up();
          await expect(page.locator('.private-drawing')).toContainText(
            'Saved privately to the server',
          );
        }
        const stored = await api(`/game-sessions/${game}/draft`, null, 'GET'),
          privateDoc = new Y.Doc();
        Y.applyUpdateV2(privateDoc, Buffer.from(stored.state, 'base64'));
        assert.ok([...privateDoc.getMap('objects').values()][0].get('points') instanceof Y.Array);
        privateDoc.destroy();
        report.privateStreaming = true;
        const before = await objects(users[2].page);
        assert.equal(before.length, 6);
        await button(p, 'Done drawing').click();
        await button(q, 'Done drawing').click();
        await expect(p.getByRole('dialog')).toHaveCount(0);
        await expect(p.locator('.play-control')).toHaveClass(/completed-round/, { timeout: 40000 });
        await expect(p.locator('.secret-results img')).toHaveCount(2, { timeout: 40000 });
        const completed = (await api('/game-sessions/' + game, null, 'GET')).session;
        await p.goto(fixture.origin + '/board/' + completed.resultBoardId);
        await synced(p);
        await expect(p.locator('.canvas-shell')).toHaveAttribute('data-object-count', '4');
        await p.screenshot({ path: resolve(out, 'secret-reveal.png') });
        await p.goto(`${fixture.origin}/board/${boardId}`);
        await synced(p);
      },
    );
    await check(
      'Pass the Doodle orders players, advances turns and pauses a disconnected active player',
      async () => {
        const p = users[0].page;
        await button(p, 'Play').click();
        await button(p, 'Other games').click();
        await button(p, 'Pass the doodle').click();
        await p.getByLabel('Turns per player').fill('1');
        await button(p, 'Create lobby').click();
        await expect(p.locator('.player-order')).toBeVisible();
        game = (await api(`/boards/${boardId}/playful`, null, 'GET')).sessionId;
        const q = users[1].page;
        await q.goto(`${fixture.origin}/board/${boardId}?panel=play&session=${game}`);
        await expect
          .poll(async () =>
            (
              await api(`/game-sessions/${game}`, null, 'GET', users[1])
            ).session.participants.includes(users[1].id),
          )
          .toBe(true);
        await expect(p.locator('.player-order li')).toHaveCount(2);
        await button(p, 'Start round').click();
        await expect(p.getByRole('dialog')).toHaveCount(0);
        await button(p, 'Game options').click();
        await button(p, 'Pass to next player').click();
        await expect(q.locator('.round-permission')).toContainText('Your turn');
        await q.goto(fixture.origin + '/dashboard');
        await expect(p.getByRole('dialog')).toContainText('paused');
        await button(p, 'Skip turn').click();
        await expect(p.getByLabel('Saved round result')).toBeVisible();
        await close(p);
      },
    );
    await check(
      'Games uses a three-game dashboard popover and mobile panels keep actions within the viewport',
      async () => {
        const p = users[0].page;
        await button(p, 'Back to dashboard').click();
        await button(p, 'Games').click();
        await expect(p.locator('.games-popover .game-card')).toHaveCount(3);
        assert.equal(new URL(p.url()).pathname, '/dashboard');
        await p.screenshot({ path: resolve(out, 'games.png') });
        await button(p, 'Close games').click();
        await p.setViewportSize({ width: 390, height: 844 });
        await p.goto(`${fixture.origin}/board/${boardId}?panel=reactions`);
        await expect(p.getByRole('dialog')).toBeVisible();
        const bounds = await p.getByRole('dialog').boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 391);
        for (const label of ['Your stickers', 'React to a drawing']) {
          const action = await p.getByRole('button', { name: label, exact: true }).boundingBox();
          assert.ok(
            action && action.x >= 0 && action.x + action.width <= 391,
            `${label} overflows the mobile canvas header`,
          );
        }
        await p.screenshot({ path: resolve(out, 'mobile-reactions.png') });
        await close(p);
        await p.setViewportSize({ width: 1440, height: 1000 });
      },
    );
  }
  await check(
    'Expired secret timers remain server-authoritative without a request loop',
    async () => {
      const p = users[0].page;
      await button(p, 'Play').click();
      if (await button(p, 'Other games').count()) await button(p, 'Other games').click();
      await button(p, 'Secret drawing reveal').click();
      await p.getByLabel('Seconds', { exact: true }).fill('10');
      await button(p, 'Create lobby').click();
      await expect(p.locator('.player-order')).toBeVisible();
      const id = (await api(`/boards/${boardId}/playful`, null, 'GET')).sessionId;
      let reads = 0;
      const listener = (request) => {
        if (
          request.method() === 'GET' &&
          new URL(request.url()).pathname === `/api/v1/game-sessions/${id}`
        )
          reads++;
      };
      p.on('request', listener);
      await button(p, 'Start round').click();
      // Check private canvas keyboard and pointer routing.
      {
        await expect(p.getByRole('dialog')).toHaveCount(0);
        await expect(p.locator('.private-drawing')).toContainText('Your drawing is private.');
        await p.locator('.private-drawing').focus();
        await p.keyboard.press('e');
        await expect(button(p, 'Eraser')).toHaveClass(/active/);
        await p.keyboard.press('p');
        await expect(button(p, 'Pen')).toHaveClass(/active/);
        await button(p, 'Pen').click();
        await button(p, 'Normal brush').click();
        const region = await p.locator('.private-drawing-area').boundingBox();
        await p.mouse.move(region.x + region.width / 2, region.y + region.height / 2);
        await p.mouse.down();
        await p.mouse.move(region.x + region.width / 2 + 12, region.y + region.height / 2 + 8);
        await p.mouse.up();
        await expect(p.locator('.brush-picker-content')).toHaveCount(0);
        report.privateShortcuts = true;
      }
      await expect(p.locator('.play-control')).toHaveClass(/completed-round/, { timeout: 15000 });
      await expect(p.locator('.secret-results')).toBeVisible({ timeout: 15000 });
      await p.waitForTimeout(2500);
      p.off('request', listener);
      assert.ok(reads <= 12, `A completed timer issued ${reads} session reads`);
      report.expiredTimerReads = reads;
      await expect(p.getByLabel('Saved round result')).toBeVisible();
      await close(p);
    },
  );
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (e) {
  report.errors.push(e.stack);
  process.exitCode = 1;
  for (let i = 0; i < users.length; i++)
    await users[i].page.screenshot({ path: resolve(out, `failure-${i}.png`) }).catch(() => {});
  console.error(e);
} finally {
  await browser?.close();
  await fixture?.close();
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      { passed: report.passed, checks: report.checks.length, errors: report.errors },
      null,
      2,
    ),
  );
}
