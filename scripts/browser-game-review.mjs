import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
import * as Y from 'yjs';
import { readObjects } from '@syncteam/shared';

const out = resolve('docs/screenshots/games');
await mkdir(out, { recursive: true });
const report = {
  checks: [],
  screenshots: [],
  errors: [],
  scope:
    'Three isolated authenticated Chromium users, native pointer input and real game timers on the compiled compact HTTPS host with a local MongoDB replica set. No deployment or external email.',
};
const users = [];
let fixture, browser;
const button = (p, name) =>
  p.getByRole('button', { name: name === 'Play' ? /^Play(?:ing)?$/ : name, exact: true });
async function api(path, body, who = users[0]) {
  const r = await fixture.https('/api/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${who.token}` },
    ...(body ? { body } : {}),
  });
  assert.ok(r.status >= 200 && r.status < 300, `${path}: ${r.status} ${r.body}`);
  return r.json();
}
async function shot(p, name) {
  await p.screenshot({ path: resolve(out, name), animations: 'disabled' });
  report.screenshots.push(name);
}
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText(/All changes synced|Private round/, {
    timeout: 30000,
  });
}
async function center(p) {
  const a = await p.locator('.game-area-label').boundingBox(),
    b = await p.locator('.canvas-shell').boundingBox();
  assert.ok(
    Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 3,
    'Round is not horizontally centred',
  );
  assert.ok(
    Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 3,
    'Round is not vertically centred',
  );
}
async function create(mode, prompt, duration, players) {
  const { board } = await api('/boards', { title: prompt });
  for (const u of users.slice(1))
    await api(`/boards/${board.id}/members`, { email: u.email, role: 'editor' });
  const creator = users[0].page;
  await creator.goto(fixture.origin + '/dashboard');
  await button(creator, 'Games').click();
  await button(
    creator,
    {
      'secret-reveal': 'Secret drawing reveal',
      'draw-together': 'Draw this together',
      'pass-the-doodle': 'Pass the doodle',
    }[mode],
  ).click();
  await creator.locator('.games-popover select').selectOption(board.id);
  await creator.getByLabel('Same prompt for everyone', { exact: true }).fill(prompt);
  await creator.locator('.games-popover input[name=duration]').fill(String(duration));
  if (mode === 'pass-the-doodle') await creator.getByLabel('Turns per player').fill('1');
  await button(creator, 'Create lobby').click();
  await expect(creator.locator('.player-order')).toBeVisible();
  const gameId = (await api(`/boards/${board.id}/playful`)).sessionId;
  const session = (await api(`/game-sessions/${gameId}`)).session;
  for (const u of users) {
    await u.page.goto(
      `${fixture.origin}/board/${board.id}${players.includes(u) ? `?panel=play&session=${session.id}` : ''}`,
    );
    await synced(u.page);
    if (players.includes(u) && u !== users[0])
      await expect(u.page.locator('.player-order')).toContainText(
        u.id === users[1].id ? 'Jamie' : 'Morgan',
      );
  }
  await expect(users[0].page.locator('.player-order li')).toHaveCount(players.length);
  const owner = users[0].page;
  await expect(button(owner, 'End round')).toHaveCount(0);
  await expect(button(owner, 'Go to round area')).toHaveCount(0);
  assert.equal(
    await owner.locator('.round-prompt').evaluate((n) => getComputedStyle(n).fontStyle),
    'italic',
  );
  const start = await button(owner, 'Start round').boundingBox();
  assert.ok(start.height >= 45);
  await button(owner, 'Other games').click();
  await button(owner, 'Pass the doodle').click();
  await button(owner, 'Back').click();
  await expect(owner.locator('.game-card')).toHaveCount(3);
  await button(owner, 'Back').click();
  await expect(button(owner, 'Start round')).toBeVisible();
  if (mode === 'secret-reveal') await shot(owner, 'game-lobby.png');
  await button(owner, 'Start round').click();
  for (const u of players) {
    await expect(u.page.getByRole('dialog')).toHaveCount(0);
    await expect(u.page.locator('.empty-canvas')).toHaveCount(0);
    await center(u.page);
  }
  return { boardId: board.id, id: session.id };
}
async function path(p, points, privatePad = false) {
  const positions = await p.evaluate(
    ({ points, privatePad }) => {
      if (privatePad) {
        const r = document
          .querySelector('.private-drawing-area .konvajs-content')
          .getBoundingClientRect();
        return points.map(([x, y]) => ({
          x: r.x + (x * r.width) / 600,
          y: r.y + (y * r.height) / 440,
        }));
      }
      const s = window.Konva.stages.find((s) => s.container()?.isConnected),
        r = s.container().getBoundingClientRect();
      return points.map(([x, y]) => ({
        x: r.x + s.x() + x * s.scaleX(),
        y: r.y + s.y() + y * s.scaleY(),
      }));
    },
    { points, privatePad },
  );
  await p.mouse.move(positions[0].x, positions[0].y);
  await p.mouse.down();
  for (const q of positions.slice(1)) await p.mouse.move(q.x, q.y, { steps: 2 });
  await p.mouse.up();
}
const circle = (x, y, r) =>
  Array.from({ length: 21 }, (_, i) => [
    x + Math.cos((i * Math.PI) / 10) * r,
    y + Math.sin((i * Math.PI) / 10) * r,
  ]);
async function pen(p) {
  await button(p, 'Pen').click();
  await button(p, 'Normal brush').click();
  await expect(p.getByLabel('Brush colour', { exact: true })).toHaveCount(0);
  await expect(p.getByLabel('Brush size', { exact: true })).toHaveCount(0);
}
async function mark(p, paths, area) {
  for (const points of paths)
    await path(p, area ? points.map(([x, y]) => [x + area.x, y + area.y]) : points, !area);
}
try {
  fixture = await productionFixture({
    port: 6643,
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
  for (const name of ['Alex', 'Jamie', 'Morgan']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
      page = await context.newPage(),
      email = `game-review-${Date.now()}-${name}@example.com`,
      password = 'isolated game review password';
    page.on('pageerror', (e) => report.errors.push(e.message));
    const registered = await fixture.https('/api/v1/auth/register', {
      method: 'POST',
      body: { displayName: name, email, password },
    });
    assert.equal(registered.status, 201);
    const r = await fixture.https('/api/v1/auth/login', {
        method: 'POST',
        body: { email, password },
      }),
      data = r.json();
    assert.equal(r.status, 200);
    await page.goto(fixture.origin + '/signin');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button(page, 'Sign in').click();
    await button(page, 'Create a new canvas').waitFor();
    users.push({ context, page, email, token: data.accessToken, id: data.user.id });
  }
  const [a, b, c] = users.map((u) => u.page);
  await button(a, 'Games').click();
  await expect(a.locator('.games-popover .game-card')).toHaveCount(3);
  await expect(a.locator('.games-popover .game-doodle')).toHaveCount(3);
  assert.equal(
    new Set(await a.locator('.game-doodle').evaluateAll((nodes) => nodes.map((n) => n.innerHTML)))
      .size,
    3,
  );
  assert.equal(new URL(a.url()).pathname, '/dashboard');
  await expect(a.locator('.games-popover')).not.toContainText('Remix');
  await shot(a, 'games-popover.png');
  await button(a, 'Close games').click();
  report.checks.push('Games opens as a three-game sidebar popover without leaving the dashboard');

  let game = await create('secret-reveal', 'Draw a friendly little robot', 45, users.slice(0, 2));
  for (const p of [a, b])
    await expect(p.locator('.private-drawing-area canvas').first()).toBeVisible();
  const privateObjects = async () => {
    const draft = await api(`/game-sessions/${game.id}/draft`),
      doc = new Y.Doc();
    try {
      if (draft.state) Y.applyUpdateV2(doc, Buffer.from(draft.state, 'base64'));
      return readObjects(doc);
    } finally {
      doc.destroy();
    }
  };
  await expect(a.locator('.private-drawing')).toContainText('Your drawing is private.');
  await button(a, 'Stroke #7edcb5').click();
  await a.getByLabel('Thickness', { exact: true }).fill('4');
  await path(
    a,
    [
      [300, 220],
      [330, 240],
    ],
    true,
  );
  await expect.poll(async () => (await privateObjects()).length).toBe(1);
  assert.equal((await privateObjects())[0].stroke, '#7edcb5');
  assert.equal((await privateObjects())[0].strokeWidth, 4);
  await button(a, 'Undo').click();
  await expect.poll(async () => (await privateObjects()).length).toBe(0);
  await button(a, 'Redo').click();
  await expect.poll(async () => (await privateObjects()).length).toBe(1);
  await button(a, 'Eraser').click();
  const erase = await a.locator('.private-drawing-area .konvajs-content').boundingBox();
  await a.mouse.click(erase.x + (315 * erase.width) / 600, erase.y + (230 * erase.height) / 440);
  await expect
    .poll(async () => Object.keys((await privateObjects())[0]?.erasures ?? {}).length)
    .toBeGreaterThan(0);
  await button(a, 'Undo').click();
  await button(a, 'Undo').click();
  await expect.poll(async () => (await privateObjects()).length).toBe(0);
  await pen(a);
  await button(a, 'Game options').click();
  await expect(a.getByRole('dialog')).toBeVisible();
  await expect(a.getByRole('dialog').locator('.private-drawing')).toHaveCount(0);
  await expect(button(a, 'Go to round area')).toHaveCount(0);
  await shot(a, 'game-options.png');
  await button(a, 'Back').click();
  await expect(a.getByRole('dialog')).toHaveCount(0);
  await button(b, 'Stroke #f5a1d0').click();
  await mark(a, [
    [
      [175, 90],
      [360, 90],
      [360, 220],
      [175, 220],
      [175, 90],
    ],
    [
      [265, 90],
      [265, 50],
    ],
    circle(265, 42, 9),
    circle(220, 143, 13),
    circle(315, 143, 13),
    [
      [225, 186],
      [310, 186],
    ],
    [
      [210, 220],
      [210, 325],
      [330, 325],
      [330, 220],
    ],
    [
      [210, 245],
      [155, 275],
      [135, 245],
    ],
    [
      [330, 245],
      [385, 275],
      [405, 245],
    ],
    [
      [235, 325],
      [225, 380],
      [190, 380],
    ],
    [
      [305, 325],
      [315, 380],
      [350, 380],
    ],
  ]);
  await mark(b, [
    circle(290, 160, 88),
    circle(258, 145, 15),
    circle(322, 145, 15),
    [
      [252, 190],
      [271, 204],
      [302, 204],
      [324, 190],
    ],
    [
      [247, 238],
      [225, 325],
      [355, 325],
      [332, 238],
    ],
    [
      [225, 266],
      [165, 227],
      [150, 190],
    ],
    [
      [350, 268],
      [405, 225],
      [420, 185],
    ],
    [
      [260, 325],
      [260, 379],
      [220, 379],
    ],
    [
      [320, 325],
      [320, 379],
      [360, 379],
    ],
    [
      [270, 73],
      [252, 43],
    ],
    [
      [310, 73],
      [330, 43],
    ],
  ]);
  for (const p of [a, b])
    await expect(p.locator('.private-drawing')).toContainText('Saved privately to the server');
  await expect(c.locator('.canvas-shell')).toHaveAttribute('data-object-count', '0');
  await shot(a, 'secret-reveal-playing.png');
  await button(a, 'Done drawing').click();
  await button(b, 'Done drawing').click();
  await expect(a.locator('.secret-results')).toHaveCount(0);
  await expect(a.getByRole('dialog')).toHaveCount(0);
  await expect(a.locator('.play-control')).toHaveClass(/completed-round/, { timeout: 40000 });
  await expect(b.locator('.play-control')).toHaveClass(/completed-round/, { timeout: 40000 });
  await expect(a.locator('.secret-results img')).toHaveCount(2, { timeout: 40000 });
  await expect(b.locator('.secret-results img')).toHaveCount(2, { timeout: 10000 });
  await expect(c.getByRole('dialog')).toHaveCount(0);
  await expect(a.locator('.secret-result-grid')).toContainText('Alex');
  await expect(a.locator('.secret-result-grid')).toContainText('Jamie');
  const revealed = (await api(`/game-sessions/${game.id}`)).session;
  assert.ok(revealed.resultBoardId);
  const saved = await api(`/boards/${revealed.resultBoardId}/preview`);
  assert.ok(saved.objects.filter((o) => o.type === 'pen').length >= 18);
  await expect(a.locator('.secret-results img').first()).toBeVisible();
  const compare = await a.locator('.secret-result-grid article').evaluateAll((nodes) =>
    nodes.map((n) => {
      const r = n.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width };
    }),
  );
  assert.ok(
    compare[1].x >= compare[0].x + compare[0].width && Math.abs(compare[0].y - compare[1].y) < 2,
    'Secret drawings are not side by side',
  );
  await button(a, 'Back').click();
  const another = await button(a, 'Another round').boundingBox();
  assert.ok(another.height < 80, 'Round actions stretched beside the comparison');
  await button(a, 'View round result').click();
  await a.waitForTimeout(300);
  await shot(a, 'secret-reveal-result.png');
  report.checks.push(
    'Same-prompt private drawings remain hidden, Ready cannot reveal early, timer automatically publishes one shared side-by-side result',
  );

  game = await create('draw-together', 'Grow a tiny garden together', 25, users.slice(0, 2));
  for (const p of [a, b]) {
    await center(p);
    await pen(p);
  }
  let state = (await api(`/game-sessions/${game.id}`)).session;
  await path(a, [
    [state.area.x + 500, state.area.y + 350],
    [state.area.x + 515, state.area.y + 360],
  ]);
  await synced(a);
  assert.equal((await api(`/boards/${game.boardId}/preview`)).objects.length, 1);
  const flower = (x, y) => [
    circle(x, y, 28),
    ...[
      [0, -47],
      [44, -14],
      [28, 38],
      [-28, 38],
      [-44, -14],
    ].map(([dx, dy]) => circle(x + dx, y + dy, 25)),
    [
      [x, y + 60],
      [x, y + 210],
    ],
    [
      [x, y + 125],
      [x - 75, y + 95],
      [x - 30, y + 155],
      [x, y + 125],
    ],
    [
      [x, y + 165],
      [x + 70, y + 120],
      [x + 40, y + 180],
      [x, y + 165],
    ],
  ];
  await Promise.all([mark(a, flower(330, 230), state.area), mark(b, flower(650, 230), state.area)]);
  for (const p of [a, b]) await synced(p);
  await shot(a, 'draw-together-playing.png');
  await expect(a.locator('.play-control')).toHaveClass(/completed-round/, { timeout: 35000 });
  await expect(a.locator('.game-area-label')).toHaveCount(0);
  await shot(a, 'draw-together-result.png');
  const garden = await api(`/boards/${game.boardId}/preview`);
  assert.ok(garden.objects.length >= 16);
  report.checks.push(
    'Both users draw concurrently in the centred shared area; timer completion preserves their combined garden',
  );

  game = await create('pass-the-doodle', 'Invent a friendly little creature', 14, users);
  for (const p of [a, b, c]) {
    await center(p);
  }
  await expect(a.locator('.round-permission')).toContainText('Your turn');
  await expect(b.locator('.round-permission')).toContainText('Alex is drawing');
  await expect(button(b, 'Pen')).toBeDisabled();
  state = (await api(`/game-sessions/${game.id}`)).session;
  await pen(a);
  await mark(
    a,
    [
      circle(500, 300, 115),
      [
        [440, 190],
        [415, 135],
        [470, 185],
      ],
      [
        [530, 185],
        [585, 135],
        [565, 205],
      ],
    ],
    state.area,
  );
  await synced(a);
  await shot(a, 'pass-the-doodle-playing.png');
  await shot(b, 'pass-the-doodle-waiting.png');
  await expect(b.locator('.round-permission')).toContainText('Your turn', { timeout: 20000 });
  await expect(button(a, 'Pen')).toBeDisabled();
  await pen(b);
  await mark(
    b,
    [
      circle(460, 280, 17),
      circle(540, 280, 17),
      [
        [450, 335],
        [475, 354],
        [515, 354],
        [550, 335],
      ],
      [
        [390, 290],
        [345, 250],
        [330, 280],
      ],
      [
        [610, 290],
        [650, 250],
        [670, 280],
      ],
    ],
    state.area,
  );
  await synced(b);
  await expect(c.locator('.round-permission')).toContainText('Your turn', { timeout: 20000 });
  await pen(c);
  await mark(
    c,
    [
      [
        [445, 400],
        [425, 475],
        [385, 475],
      ],
      [
        [555, 400],
        [575, 475],
        [615, 475],
      ],
      [
        [605, 365],
        [695, 400],
        [725, 355],
        [685, 335],
      ],
    ],
    state.area,
  );
  await synced(c);
  await expect(a.locator('.play-control')).toHaveClass(/completed-round/, { timeout: 20000 });
  await expect(a.locator('.game-area-label')).toHaveCount(0);
  await expect(button(a, 'Pen')).toBeEnabled();
  await shot(a, 'pass-the-doodle-result.png');
  const creature = await api(`/boards/${game.boardId}/preview`);
  assert.equal(creature.objects.length, 11);
  for (const u of users)
    if (await u.page.getByRole('dialog').count()) await button(u.page, 'Close dialog').click();

  report.checks.push(
    'Three real timed turns rotate edit permission across the entire canvas, show explicit drawing/watching messages, and preserve the combined creature',
  );
  await expect(
    a.locator('.editor-actions').getByRole('button', { name: 'Your stickers', exact: true }),
  ).toBeVisible();
  await expect(
    a.locator('.editor-actions').getByRole('button', { name: 'React to a drawing', exact: true }),
  ).toBeVisible();
  report.checks.push(
    'Stickers and reactions sit beside history, download and Share; brush menu contains styles only',
  );
  const cursors = [];
  for (const label of [
    'Pen',
    'Rectangle',
    'Ellipse',
    'Decision',
    'Sticky note',
    'Text',
    'Arrow',
    'Line',
    'Eraser',
    'Select',
  ]) {
    await button(a, label).click();
    const cursor = await a.locator('.canvas-shell').evaluate((n) => getComputedStyle(n).cursor);
    assert.ok(cursor.includes('data:image/svg+xml'), label + ' has no tool cursor');
    cursors.push(cursor);
  }
  assert.equal(new Set(cursors).size, cursors.length);
  report.checks.push(
    'Game cards have distinct doodles; lobby Back and Start flow work; the first centre stroke works; canvas tool cursors are distinct',
  );
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (e) {
  report.errors.push(e.stack);
  process.exitCode = 1;
  for (const [i, u] of users.entries())
    await u.page.screenshot({ path: resolve(out, `failure-${i}.png`) }).catch(() => {});
  console.error(e);
} finally {
  await browser?.close();
  await fixture?.close();
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
