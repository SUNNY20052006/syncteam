import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect as baseExpect } from '@playwright/test';
const expect = baseExpect.configure({ timeout: process.env.TEST_HOST_CPU_CORES ? 30000 : 5000 });
import * as Y from 'yjs';
import { FUNNY_DRAWING_PROMPTS, readObjects } from '@syncteam/shared';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';

const out = resolve(process.env.BROWSER_ARTIFACTS ?? 'docs/screenshots/playable-games');
await mkdir(out, { recursive: true });
const report = {
  checks: [],
  errors: [],
  screenshots: [],
  http: [],
  privateSaveDelayMs: Number(process.env.TEST_PRIVATE_SAVE_DELAY_MS ?? 0),
  privateSaveMaximum: {},
  gameResources: [],
  scope:
    'Three separate signed-in Chromium users, real game invitation links, native pointer input, a compiled HTTPS host and an isolated MongoDB replica set. No API pre-joining, shortened deadlines, deployment or external mail.',
};
const users = [];
const networkMeasurements = [];
let fixture, browser, game, boardId;
const button = (p, name) => p.getByRole('button', { name, exact: true });
async function api(path, body, who = users[0]) {
  const r = await fixture.https('/api/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + who.token },
    ...(body ? { body } : {}),
  });
  assert.ok(r.status >= 200 && r.status < 300, `${path}: ${r.status} ${r.body}`);
  return r.json();
}
async function check(name, fn) {
  const rows = [];
  const sample = async () => {
    const r = await fetch(`http://127.0.0.1:${fixture.port + 10}/metrics`, {
      headers: { Authorization: `Bearer ${fixture.env.HOST_METRICS_TOKEN}` },
    });
    assert.equal(r.status, 200);
    const text = await r.text(),
      value = (key) =>
        Number(
          text
            .split('\n')
            .find((l) => l.startsWith(key + ' '))
            ?.split(' ')
            .at(-1),
        );
    rows.push({
      at: performance.now(),
      cpu: value('process_cpu_seconds_total'),
      rss: value('process_resident_memory_bytes'),
    });
  };
  await sample();
  const timer = setInterval(() => void sample().catch((e) => report.errors.push(e.message)), 2000);
  try {
    await fn();
  } finally {
    clearInterval(timer);
    await sample();
    report.gameResources.push({
      name,
      samples: rows.length,
      averageCpuCores: (rows.at(-1).cpu - rows[0].cpu) / ((rows.at(-1).at - rows[0].at) / 1000),
      peakRssMiB: Math.max(...rows.map((r) => r.rss)) / 1024 ** 2,
    });
  }
  report.checks.push(name);
  console.log('PASS ' + name);
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
}
async function shot(p, file) {
  await p.screenshot({ path: resolve(out, file), animations: 'disabled' });
  report.screenshots.push(file);
}
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText(/All changes synced|Private round/, {
    timeout: 30000,
  });
}
async function create(mode, duration, turns = 3) {
  const p = users[0].page;
  await p.goto(fixture.origin + '/dashboard');
  await button(p, 'Games').click();
  await button(
    p,
    {
      'secret-reveal': 'Secret drawing reveal',
      'draw-together': 'Draw this together',
      'pass-the-doodle': 'Pass the doodle',
    }[mode],
  ).click();
  assert.ok(
    FUNNY_DRAWING_PROMPTS.includes(await p.getByLabel('Same prompt for everyone').inputValue()),
  );
  await p.locator('input[name=duration]').fill(String(duration));
  if (mode === 'pass-the-doodle') await p.getByLabel('Turns per player').fill(String(turns));
  await button(p, 'Create lobby').click();
  await expect(p.locator('.player-order li')).toHaveCount(1);
  boardId = new URL(p.url()).pathname.split('/').at(-1);
  game = (await api('/game-sessions/' + new URL(p.url()).searchParams.get('session'))).session;
}
async function invite(who) {
  const { url } = await api(`/boards/${boardId}/game-invitations`, {
    sessionId: game.id,
    role: 'editor',
  });
  await who.page.goto(url);
  await expect(who.page).toHaveURL(new RegExp('/board/' + boardId), { timeout: 20000 });
  await expect
    .poll(
      async () =>
        (await api('/game-sessions/' + game.id, undefined, who)).session.participants.includes(
          who.id,
        ),
      { timeout: 20000 },
    )
    .toBe(true);
  game = (await api('/game-sessions/' + game.id)).session;
}
async function start(players) {
  await button(users[0].page, 'Start round').click();
  for (const u of players) {
    await expect(u.page.getByRole('dialog')).toHaveCount(0);
    await expect(button(u.page, 'Playing')).toBeVisible();
  }
  game = (await api('/game-sessions/' + game.id)).session;
}
async function pen(p, color) {
  await button(p, 'Pen').click();
  if (await p.locator('.brush-menu').count()) await button(p, 'Normal brush').click();
  await button(p, 'Stroke ' + color).click();
}
async function draw(p, points, secret = false) {
  const positions = await p.evaluate(
    ({ points, secret }) => {
      if (secret) {
        const r = document
          .querySelector('.private-drawing-area .konvajs-content')
          .getBoundingClientRect();
        return points.map(([x, y]) => ({
          x: r.x + (x * r.width) / 600,
          y: r.y + (y * r.height) / 440,
        }));
      }
      const s = window.Konva.stages.find(
          (s) => s.container()?.isConnected && !s.container().closest('.private-drawing-area'),
        ),
        r = s.container().getBoundingClientRect();
      return points.map(([x, y]) => ({
        x: r.x + s.x() + x * s.scaleX(),
        y: r.y + s.y() + y * s.scaleY(),
      }));
    },
    { points, secret },
  );
  await p.mouse.move(positions[0].x, positions[0].y);
  await p.mouse.down();
  for (const q of positions.slice(1)) await p.mouse.move(q.x, q.y, { steps: 3 });
  await p.mouse.up();
}
async function privateObjects(who) {
  const r = await api(`/game-sessions/${game.id}/draft`, undefined, who),
    d = new Y.Doc();
  try {
    if (r.state) Y.applyUpdateV2(d, Buffer.from(r.state, 'base64'));
    return readObjects(d);
  } finally {
    d.destroy();
  }
}
async function result(players, images) {
  for (const u of players) {
    await expect(u.page.getByLabel('Saved round result')).toBeVisible({ timeout: 25000 });
    await expect(u.page.getByLabel('Saved round result').locator('img')).toHaveCount(images);
    await expect(u.page.locator('.game-area-label')).toHaveCount(0);
  }
}

try {
  fixture = await productionFixture({
    port: 7443,
    deployment: 'compact',
    environment: {
      SYNC_PREVIEWS: '1',
      SYNC_PREVIEW_AUTH_CACHE: '1',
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
      email = `playable-${Date.now()}-${name}@example.com`,
      password = 'playable games fixture password';
    page.on('pageerror', (e) => report.errors.push(e.message));
    const privateSaves = new Set();
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/draft')) {
        privateSaves.add(request);
        report.privateSaveMaximum[name] = Math.max(
          report.privateSaveMaximum[name] ?? 0,
          privateSaves.size,
        );
      }
    });
    page.on('requestfinished', (request) => privateSaves.delete(request));
    page.on('requestfailed', (request) => privateSaves.delete(request));
    if (report.privateSaveDelayMs)
      await page.route('**/game-sessions/*/draft', async (route) => {
        if (route.request().method() === 'POST')
          await new Promise((done) => setTimeout(done, report.privateSaveDelayMs));
        await route.continue();
      });
    page.on('response', (response) => {
      const request = response.request(),
        path = new URL(response.url()).pathname;
      if (!path.includes('/game-sessions/')) return;
      const kind =
        path.endsWith('/draft') && request.method() === 'POST'
          ? 'draft-save'
          : path.endsWith('/actions')
            ? 'game-action'
            : request.method() === 'GET'
              ? 'game-read'
              : undefined;
      if (!kind) return;
      networkMeasurements.push(
        (async () => {
          await response.finished();
          const ms = request.timing().responseEnd;
          if (ms >= 0) report.http.push({ kind, status: response.status(), ms });
        })(),
      );
    });
    const r = await fixture.https('/api/v1/auth/register', {
      method: 'POST',
      body: { email, password, displayName: name },
    });
    assert.equal(r.status, 201);
    const registered = r.json();
    users.push({
      context,
      page,
      email,
      name,
      id: registered.user.id,
      token: registered.accessToken,
    });
    await page.goto(fixture.origin + '/signin');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button(page, 'Sign in').click();
    await button(page, 'Create a new canvas').waitFor();
  }
  const [p, q] = users.map((u) => u.page);
  await check(
    'An invited player can join after Secret Reveal starts and both players draw simultaneously in isolated private rounds',
    async () => {
      await create('secret-reveal', 120);
      await start(users.slice(0, 1));
      await invite(users[1]);
      for (const u of users.slice(0, 2)) {
        await expect(u.page.getByRole('dialog')).toHaveCount(0);
        await expect(u.page.locator('.private-drawing')).toContainText('Your drawing is private.');
        await expect(button(u.page, 'Pen')).toBeEnabled();
      }
      await pen(p, '#171715');
      await pen(q, '#7edcb5');
      const robot = [
        [
          [140, 110],
          [280, 110],
          [280, 220],
          [140, 220],
          [140, 110],
        ],
        [
          [165, 150],
          [180, 150],
        ],
        [
          [235, 150],
          [250, 150],
        ],
        [
          [180, 190],
          [240, 190],
        ],
        [
          [210, 110],
          [210, 70],
        ],
        [
          [170, 220],
          [150, 290],
        ],
        [
          [250, 220],
          [270, 290],
        ],
      ];
      const donkey = [
        [
          [170, 180],
          [290, 170],
          [340, 220],
          [260, 250],
          [170, 230],
          [170, 180],
        ],
        [
          [170, 180],
          [120, 130],
          [100, 150],
          [140, 200],
          [170, 180],
        ],
        [
          [120, 130],
          [90, 75],
          [110, 80],
          [140, 135],
        ],
        [
          [190, 230],
          [180, 300],
        ],
        [
          [290, 240],
          [300, 300],
        ],
        [
          [340, 220],
          [380, 190],
        ],
      ];
      await Promise.all(
        [robot, donkey].map(async (paths, i) => {
          for (const points of paths) await draw(users[i].page, points, true);
        }),
      );
      for (const u of users.slice(0, 2))
        await expect(u.page.locator('.private-drawing')).toContainText(
          'Saved privately to the server',
        );
      const a = await privateObjects(users[0]),
        b = await privateObjects(users[1]);
      for (const user of users.slice(0, 2))
        assert.equal(
          report.privateSaveMaximum[user.name],
          1,
          'Private autosaves must stay single-flight, including when a response takes longer than the timer',
        );
      assert.equal(a.length, robot.length);
      assert.equal(b.length, donkey.length);
      assert.ok(a.every((o) => o.stroke === '#171715'));
      assert.ok(b.every((o) => o.stroke === '#7edcb5'));
      assert.equal((await api(`/boards/${boardId}/preview`)).objects.length, 0);
      await shot(q, 'secret-invited-player.png');
      await button(p, 'Game options').click();
      await button(p, 'End round').click();
      await result(users.slice(0, 2), 2);
      const saved = await api(`/game-sessions/${game.id}/results/1`);
      assert.equal(
        saved.objects.filter((o) => o.type === 'pen').length,
        robot.length + donkey.length,
      );
      for (const name of ['Alex', 'Jamie'])
        await expect(p.getByLabel('Saved round result')).toContainText(name);
      await shot(p, 'secret-two-player-comparison.png');
    },
  );
  await check(
    'Any joined player can choose or shuffle the shared funny prompt; all three draw together and get the timed result',
    async () => {
      await create('draw-together', 15);
      await invite(users[1]);
      await invite(users[2]);
      const before = game.prompt;
      await button(q, 'Random funny prompt').click();
      await expect
        .poll(async () => (await api('/game-sessions/' + game.id)).session.prompt)
        .not.toBe(before);
      const chosen = 'A donkey giving a horse a piggyback ride';
      await q.getByLabel('Shared prompt').fill(chosen);
      await button(q, 'Use prompt').click();
      await expect(p.locator('.round-prompt')).toHaveText(chosen);
      await start(users);
      const colors = ['#171715', '#7edcb5', '#f5a1d0'];
      for (const u of users) await expect(u.page.locator('.round-bar')).toContainText(chosen);
      await Promise.all(
        users.map(async (u, i) => {
          await pen(u.page, colors[i]);
          await draw(u.page, [
            [game.area.x + 140 + i * 220, game.area.y + 130],
            [game.area.x + 220 + i * 220, game.area.y + 250],
            [game.area.x + 100 + i * 220, game.area.y + 250],
            [game.area.x + 140 + i * 220, game.area.y + 130],
          ]);
          await synced(u.page);
        }),
      );
      await result(users, 1);
      const r = await api(`/game-sessions/${game.id}/results/1`);
      assert.equal(r.result.prompt, chosen);
      assert.equal(r.objects.length, 3);
      assert.deepEqual(r.objects.map((o) => o.stroke).sort(), [...colors].sort());
      await shot(p, 'draw-together-three-player-result.png');
    },
  );
  await check(
    'Pass the Doodle gives three users three real ten-second turns each, locks waiting players and reveals all nine contributions',
    async () => {
      await create('pass-the-doodle', 10, 3);
      await invite(users[1]);
      await invite(users[2]);
      await expect(p.locator('.round-turn-count')).toHaveText(
        '3 turns per player · 9 turns in this round',
      );
      await shot(p, 'doodle-three-turns-lobby.png');
      await start(users);
      report.turns = [];
      for (let turn = 0; turn < 9; turn++) {
        const active = users[turn % 3];
        await expect
          .poll(async () => (await api('/game-sessions/' + game.id)).session.turn, {
            timeout: 16000,
          })
          .toBe(turn);
        for (const u of users) {
          await expect(u.page.locator('.round-permission')).toContainText(
            u === active ? 'Your turn' : active.name + ' is drawing',
          );
          if (u === active) await expect(button(u.page, 'Pen')).toBeEnabled();
          else await expect(button(u.page, 'Pen')).toBeDisabled();
        }
        await expect(active.page.locator('.round-bar')).toContainText(`Turn ${turn + 1} of 9`);
        await pen(active.page, '#171715');
        await draw(active.page, [
          [game.area.x + 100 + turn * 80, game.area.y + 150],
          [game.area.x + 130 + turn * 80, game.area.y + 270],
        ]);
        await synced(active.page);
        report.turns.push({ turn: turn + 1, player: active.name, seconds: 10 });
        console.log(`TURN ${turn + 1}/9 ${active.name} drew; waiting for the real timer`);
        if (turn === 4) await shot(active.page, 'doodle-second-cycle.png');
        if (turn < 8)
          await expect
            .poll(async () => (await api('/game-sessions/' + game.id)).session.turn, {
              timeout: 16000,
            })
            .toBe(turn + 1);
      }
      await result(users, 1);
      const saved = await api(`/game-sessions/${game.id}/results/1`);
      assert.equal(saved.objects.filter((o) => o.type === 'pen').length, 9);
      for (const u of users) await expect(button(u.page, 'Pen')).toBeEnabled();
      await shot(p, 'doodle-nine-turn-result.png');
    },
  );
  assert.deepEqual(report.errors, []);
  report.passed = true;
  report.finishedAt = new Date().toISOString();
} catch (e) {
  report.failure = e.stack;
  for (const [i, u] of users.entries())
    await u.page.screenshot({ path: resolve(out, 'failure-' + i + '.png') }).catch(() => {});
  throw e;
} finally {
  await Promise.allSettled(networkMeasurements);
  if (process.env.TEST_HOST_CPU_CORES && fixture)
    report.cpuLimit = JSON.parse(await readFile(resolve(fixture.dir, 'cpu-limit.json')));
  report.httpPercentiles = Object.fromEntries(
    ['draft-save', 'game-read', 'game-action'].map((kind) => {
      const times = report.http
        .filter((row) => row.kind === kind && row.status < 400)
        .map((row) => row.ms)
        .sort((a, b) => a - b);
      return [
        kind,
        {
          samples: times.length,
          p50Ms: times[Math.ceil(times.length * 0.5) - 1] ?? null,
          p95Ms: times[Math.ceil(times.length * 0.95) - 1] ?? null,
          maxMs: times.at(-1) ?? null,
        },
      ];
    }),
  );
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await fixture?.close();
}
