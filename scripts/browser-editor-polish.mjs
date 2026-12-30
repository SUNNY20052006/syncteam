import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import * as Y from 'yjs';
import { readObjects, boardBounds } from '@syncteam/shared';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
const out = resolve('.cache/editor-polish-browser');
await mkdir(out, { recursive: true });
const report = {
  checks: [],
  errors: [],
  scope:
    'Two isolated Chromium accounts against the compiled HTTPS host and local MongoDB replica set. No hosted deployment.',
};
let fixture, browser;
const users = [];
const button = (p, name) =>
  p.getByRole('button', { name: name === 'Play' ? /^Play(?:ing)?$/ : name, exact: true });
async function check(name, fn) {
  if (
    process.env.EDITOR_POLISH_PRIVATE_ONLY === '1' &&
    !/Secret rounds|Completed rounds/.test(name)
  )
    return;
  await fn();
  report.checks.push(name);
  console.log('PASS ' + name);
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
}
async function api(path, body, who = users[0]) {
  const r = await fixture.https('/api/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + who.token },
    ...(body ? { body } : {}),
  });
  assert.ok(r.status >= 200 && r.status < 300, `${path}: ${r.status} ${r.body}`);
  return r.json();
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
          (!secret ? !s.container().closest('.private-drawing-area') : true),
      );
      const r = s.container().getBoundingClientRect();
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
  await p.mouse.move(b.x, b.y, { steps: 6 });
  await p.mouse.up();
}
async function click(p, x, y, secret = false) {
  const a = await point(p, x, y, secret);
  await p.mouse.click(a.x, a.y);
}
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText(/All changes synced|Private round/, {
    timeout: 30000,
  });
}
async function alpha(p, x, y) {
  return p.evaluate(
    ({ x, y }) => {
      const s = window.Konva.stages.find(
        (s) => s.container()?.isConnected && !s.container().closest('.private-drawing-area'),
      );
      return s
        .toCanvas({ pixelRatio: 1 })
        .getContext('2d')
        .getImageData(Math.round(s.x() + x * s.scaleX()), Math.round(s.y() + y * s.scaleY()), 1, 1)
        .data[3];
    },
    { x, y },
  );
}
let boardId, gameId;
try {
  fixture = await productionFixture({
    port: 6843,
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
  for (let i = 0; i < 2; i++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
      page = await context.newPage(),
      email = `polish-${Date.now()}-${i}@example.com`,
      password = 'polish fixture password';
    page.on('pageerror', (e) => report.errors.push(e.message));
    const reg = await fixture.https('/api/v1/auth/register', {
      method: 'POST',
      body: { email, password, displayName: 'Sketcher ' + i },
    });
    assert.equal(reg.status, 201);
    const data = reg.json();
    users.push({ page, context, email, token: data.accessToken, id: data.user.id });
    await page.goto(fixture.origin + '/signin');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button(page, 'Sign in').click();
    await button(page, 'Create a new canvas').waitFor();
  }
  const p = users[0].page,
    q = users[1].page;
  boardId = (await api('/boards', { title: 'Editor polish review' })).board.id;
  await api(`/boards/${boardId}/members`, { email: users[1].email, role: 'editor' });
  for (const u of users) {
    await u.page.goto(fixture.origin + '/board/' + boardId);
    await synced(u.page);
  }
  await check(
    'Square area eraser cuts only its swept region, including overlapping cuts, and syncs with local undo',
    async () => {
      await button(p, 'Rectangle').click();
      await path(p, [420, 230], [620, 390]);
      await synced(p);
      assert.equal(await alpha(p, 470, 280), 255);
      await button(p, 'Eraser').click();
      await p.getByLabel('Thickness', { exact: true }).fill('24');
      await path(p, [480, 300], [560, 300]);
      await synced(p);
      assert.equal(await alpha(p, 520, 300), 0);
      assert.equal(await alpha(p, 450, 270), 255);
      await path(p, [520, 285], [520, 320]);
      await synced(p);
      assert.equal(await alpha(p, 520, 300), 0, 'Overlapping cuts must not repaint erased pixels');
      await expect.poll(() => alpha(q, 520, 300)).toBe(0);
      await button(p, 'Undo').click();
      await button(p, 'Undo').click();
      await synced(p);
      assert.equal(await alpha(p, 520, 300), 255);
      await button(p, 'Redo').click();
      await synced(p);
      assert.equal(await alpha(p, 520, 300), 0);
      await p.reload();
      await synced(p);
      assert.equal(await alpha(p, 520, 300), 0);
      await p.screenshot({ path: resolve(out, 'region-eraser.png') });
      await button(p, 'Line').click();
      await p.getByLabel('Thickness', { exact: true }).fill('10');
      await path(p, [450, 550], [650, 550]);
      await synced(p);
      assert.equal(await alpha(p, 520, 550), 255);
      await button(p, 'Eraser').click();
      await p.getByLabel('Thickness', { exact: true }).fill('24');
      await path(p, [520, 530], [520, 570]);
      await synced(p);
      assert.equal(await alpha(p, 520, 550), 0);
      assert.equal(await alpha(p, 480, 550), 255);
    },
  );
  await check('Enter finalizes text and sticky notes; Shift+Enter inserts a newline', async () => {
    for (const name of ['Text', 'Sticky note']) {
      await button(p, name).click();
      await click(p, 720, name === 'Text' ? 270 : 420);
      const input = p.getByLabel('Edit object text');
      await input.fill('First');
      await input.press('Shift+Enter');
      await input.pressSequentially('Second');
      await expect(input).toHaveValue('First\nSecond');
      await input.press('Enter');
      await expect(input).toHaveCount(0);
    }
    await synced(p);
  });
  await check(
    'Compact sticker drawer inserts grouped copies at the current viewport center',
    async () => {
      await button(p, 'Select').click();
      await click(p, 450, 265);
      await button(p, 'Make sticker').click();
      await expect(p.getByLabel('Sticker name')).toHaveCount(0);
      await button(p, 'Add a sticker').click();
      await p.screenshot({ path: resolve(out, 'sticker-add-options.png') });
      await button(p, 'Save your drawing as a sticker').click();
      await p.getByLabel('Sticker name').fill('Cut-out square');
      await button(p, 'Save selection as sticker').click();
      await expect(p.locator('.sticker-tile')).toHaveCount(1);
      const tile = await p.locator('.sticker-tile').boundingBox(),
        plus = await p.locator('.sticker-add').boundingBox();
      assert.ok(Math.abs(tile.height - plus.height) < 2);
      await p.screenshot({ path: resolve(out, 'sticker-drawer.png') });
      await button(p, 'Close dialog').click();
      await button(p, 'Zoom in').click();
      await button(p, 'Pan').click();
      await path(p, [400, 600], [500, 640]);
      const before = (await api(`/boards/${boardId}/preview`)).objects.map((o) => o.id);
      const center = await p.evaluate(() => {
        const s = window.Konva.stages.find((s) => s.container()?.isConnected);
        return {
          x: (s.width() / 2 - s.x()) / s.scaleX(),
          y: (s.height() / 2 - s.y()) / s.scaleY(),
        };
      });
      await button(p, 'Your stickers').click();
      await button(p, 'Insert Cut-out square').click();
      await expect(p.getByRole('dialog')).toHaveCount(0);
      await synced(p);
      const inserted = (await api(`/boards/${boardId}/preview`)).objects.filter(
          (o) => !before.includes(o.id),
        ),
        b = boardBounds(inserted);
      report.center = { center, b, insertedCount: inserted.length };

      assert.ok(Math.abs(b.x + b.w / 2 - center.x) < 1);
      assert.ok(Math.abs(b.y + b.h / 2 - center.y) < 1);
      await button(p, 'Your stickers').click();
      await button(p, 'Insert Cut-out square').click();
      await expect(p.getByRole('dialog')).toHaveCount(0);
      await synced(p);
      const after = (await api(`/boards/${boardId}/preview`)).objects;
      assert.ok(after.length > before.length + inserted.length);
      assert.ok(after.at(-1).groupId);
    },
  );
  await check('Minimap shows real artwork, text, brush paths and eraser masks', async () => {
    await button(p, 'Show minimap').click();
    const href = await p.locator('.canvas-minimap image').getAttribute('href'),
      svg = decodeURIComponent(href.split(',').slice(1).join(','));
    assert.ok(svg.includes('<mask'));
    assert.ok(svg.includes('First'));
    assert.ok(svg.includes('<rect'));
    const pixels = await p.evaluate(async (svg) => {
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      const nodes = [...doc.querySelectorAll('[data-object-id]')];
      for (const node of nodes.slice(1)) node.remove();
      const root = doc.documentElement;
      root.setAttribute('viewBox', '400 200 260 220');
      root.setAttribute('width', '260');
      root.setAttribute('height', '220');
      const image = new Image();
      image.src =
        'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(doc));
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 260;
      canvas.height = 220;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [ctx.getImageData(120, 100, 1, 1).data[3], ctx.getImageData(50, 70, 1, 1).data[3]];
    }, svg);
    assert.deepEqual(
      pixels,
      [0, 255],
      'SVG must preserve erased transparency and surviving artwork',
    );
    await p.screenshot({ path: resolve(out, 'stickers-minimap.png') });
    await button(p, 'Show minimap').click();
  });
  await check(
    'Secret rounds support every drawing shape, text, notes, connectors, selection and region erasing while hiding drafts',
    async () => {
      const game = (
        await api(`/boards/${boardId}/game-sessions`, {
          mode: 'secret-reveal',
          prompt: 'A curious robot',
          duration: 120,
        })
      ).session;
      gameId = game.id;
      await api(
        `/game-sessions/${gameId}/actions`,
        { action: 'join', revision: game.revision, requestId: crypto.randomUUID() },
        users[1],
      );
      for (const u of users) {
        await u.page.goto(`${fixture.origin}/board/${boardId}?panel=play&session=${gameId}`);
        await synced(u.page);
      }
      await button(p, 'Start round').click();
      await expect(p.locator('.private-drawing')).toContainText('Your drawing is private.');
      await expect(button(p, 'Image')).toBeDisabled();
      for (const name of ['Rectangle', 'Ellipse', 'Decision']) {
        await expect(button(p, name)).toBeEnabled();
        await button(p, name).click();
        await path(p, [60, 60], [160, 130], true);
      }
      await button(p, 'Flowchart shapes').click();
      await expect(p.getByLabel('Flowchart shapes menu')).toBeVisible();
      const shapeButtons = p.locator('.shape-library button');
      const names = await shapeButtons.evaluateAll((bs) =>
        bs.map(
          (b) => b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent.trim(),
        ),
      );
      report.shapeMenu = names;
      await button(p, 'Close flowchart shapes').click();
      for (const name of [
        'Start / end',
        'Input / output',
        'Database',
        'Document',
        'Triangle',
        'Rounded',
      ]) {
        await button(p, 'Flowchart shapes').click();
        await p
          .getByLabel('Flowchart shapes menu')
          .getByRole('button', { name, exact: true })
          .click();
        await path(p, [420, 50], [520, 130], true);
      }
      await button(p, 'Line').click();
      await path(p, [360, 310], [470, 350], true);
      for (const name of ['Highlighter', 'Laser pointer']) {
        await button(p, 'More canvas tools').click();
        await button(p, name).click();
        await path(p, [100, 200], [200, 210], true);
      }

      // Direct toolbar shortcuts must remain active on the private surface too.
      await button(p, 'Text').click();
      await click(p, 200, 70, true);
      const input = p.getByLabel('Edit private object text');
      await input.fill('Private robot');
      await input.press('Enter');
      await expect(input).toHaveCount(0);
      await button(p, 'Sticky note').click();
      await click(p, 300, 200, true);
      await p.getByLabel('Edit private object text').fill('Still hidden');
      await p.getByLabel('Edit private object text').press('Enter');
      await button(p, 'Arrow').click();
      await path(p, [160, 95], [300, 240], true);
      await button(p, 'Pen').click();
      if (await p.locator('.brush-menu').count()) await button(p, 'Normal brush').click();
      await path(p, [90, 300], [240, 330], true);
      await button(p, 'Eraser').click();
      await p.getByLabel('Thickness', { exact: true }).fill('18');
      await path(p, [150, 300], [150, 345], true);
      const draft = async () => {
        const r = await api(`/game-sessions/${gameId}/draft`),
          d = new Y.Doc();
        try {
          if (r.state) Y.applyUpdateV2(d, Buffer.from(r.state, 'base64'));
          return readObjects(d);
        } finally {
          d.destroy();
        }
      };
      await expect
        .poll(
          async () =>
            Object.keys((await draft()).find((o) => o.type === 'pen')?.erasures ?? {}).length,
        )
        .toBeGreaterThan(0);
      const privateObjects = await draft();
      for (const kind of [
        'rectangle',
        'ellipse',
        'diamond',
        'text',
        'sticky',
        'arrow',
        'pen',
        'terminal',
        'input',
        'database',
        'document',
        'triangle',
        'rounded',
        'line',
      ])
        assert.ok(
          privateObjects.some((o) => o.type === kind),
          kind + ' not saved',
        );
      const publicObjects = (await api(`/boards/${boardId}/preview`)).objects;
      assert.ok(!publicObjects.some((o) => o.text === 'Private robot'));
      await button(p, 'Show minimap').click();
      await expect
        .poll(async () =>
          decodeURIComponent(await p.locator('.canvas-minimap image').getAttribute('href')),
        )
        .toContain('Private robot');
      await p.screenshot({ path: resolve(out, 'secret-tools.png') });
      await button(p, 'Show minimap').click();
    },
  );
  await check(
    'Completed rounds tuck into Play, remove the boundary, restore editing and reopen with Another round highlighted',
    async () => {
      await fixture.db
        .collection('game_sessions')
        .updateOne({ _id: gameId }, { $set: { endAt: Date.now() - 1 } });
      await api(`/game-sessions/${gameId}`);
      await expect(p.locator('.play-control')).toHaveClass(/completed-round/, { timeout: 10000 });
      await expect(p.locator('.game-area-label')).toHaveCount(0);
      await expect(p.locator('.round-bar')).toHaveCount(0);
      await expect(p.getByLabel('Saved round result')).toBeVisible();
      await expect(p.locator('.secret-results img')).toHaveCount(2);
      await button(p, 'Back').click();
      await expect(button(p, 'Another round')).toHaveClass(/start-round/);
      await expect(button(p, 'Other games')).toHaveClass(/button/);
      await p.waitForTimeout(850);
      await expect(p.locator('.round-completion-fold')).toHaveCSS('visibility', 'hidden');
      await p.screenshot({ path: resolve(out, 'completed-round.png') });
    },
  );
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (e) {
  report.failure = e.stack;
  for (const [i, u] of users.entries()) {
    await u.page.screenshot({ path: resolve(out, 'failure-' + i + '.png') }).catch(() => {});
  }
  await writeFile(
    resolve(out, 'failure-dom.txt'),
    await users[0].page.locator('body').ariaSnapshot(),
  ).catch(() => {});
  throw e;
} finally {
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await fixture?.close();
}
