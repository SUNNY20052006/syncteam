import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect as baseExpect } from '@playwright/test';
const expect = baseExpect.configure({ timeout: process.env.TEST_HOST_CPU_CORES ? 30000 : 5000 });
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
import * as Y from 'yjs';
import { addObject, frames, Frame } from '@syncteam/shared';
const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/doodle-sync');
await mkdir(out, { recursive: true });
const report = {
  checks: [],
  errors: [],
  transport: [],
  scope:
    'Three real signed-in Chromium contexts on a local compiled HTTPS host. Native strokes are held across real turn deadlines; receivers are inspected without reload.',
};
const users = [];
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
async function position(p, x, y) {
  return p.evaluate(
    ({ x, y }) => {
      const s = window.Konva.stages.find((s) => s.container()?.isConnected),
        r = s.container().getBoundingClientRect();
      return { x: r.x + s.x() + x * s.scaleX(), y: r.y + s.y() + y * s.scaleY() };
    },
    { x, y },
  );
}
async function visiblePens(p) {
  return p.evaluate(() => {
    const s = window.Konva.stages.find((s) => s.container()?.isConnected);
    return (
      s?.find('.canvas-object').flatMap((n) => {
        const lines = n.find('Line');
        return lines.length && n.isVisible()
          ? [{ id: n.id(), points: lines[0].points().length }]
          : [];
      }) ?? []
    );
  });
}
async function check(name, fn) {
  await fn();
  report.checks.push(name);
  console.log('PASS ' + name);
}
try {
  fixture = await productionFixture({
    port: 7543,
    deployment: 'compact',
    environment: {
      SYNC_PREVIEWS: '1',
      SYNC_PREVIEW_AUTH_CACHE: '1',
      SYNC_CLIENT_INFLIGHT: '0',
      AUTH_RATE_LIMIT: '500',
      LOG_LEVEL: 'warn',
    },
  });
  if (process.env.TEST_HOST_CPU_CORES)
    report.cpuLimit = JSON.parse(await readFile(resolve(fixture.dir, 'cpu-limit.json')));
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
      page = await context.newPage();
    await context.addInitScript(() => {
      const Native = window.WebSocket;
      window.doodleTransport = [];
      window.doodleSockets = [];
      window.doodleBoot = crypto.randomUUID();
      window.doodleMaximum = 0;
      window.WebSocket = class extends Native {
        constructor(...args) {
          super(...args);
          window.doodleSockets.push(this);
          this.doodlePending = new Set();
          this.addEventListener('close', (e) =>
            window.doodleTransport.push({ type: 'close', code: e.code, reason: e.reason }),
          );
          this.addEventListener('message', (e) => {
            if (typeof e.data === 'string') {
              const m = JSON.parse(e.data);
              if (m.type === 'error') window.doodleTransport.push(m);
            } else {
              const b = new Uint8Array(e.data);
              if (b[0] === 2)
                this.doodlePending.delete(
                  new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(1),
                );
            }
          });
        }
        send(value) {
          const b =
            value instanceof ArrayBuffer
              ? new Uint8Array(value)
              : ArrayBuffer.isView(value)
                ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
                : null;
          if (b && [1, 4].includes(b[0])) {
            this.doodlePending.add(new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(1));
            window.doodleMaximum = Math.max(window.doodleMaximum, this.doodlePending.size);
          }
          return super.send(value);
        }
      };
    });
    page.on('pageerror', (e) => report.errors.push(e.message));
    const email = `doodle-live-${Date.now()}-${name}@example.com`,
      password = 'doodle handoff test password';
    const reg = await fixture.https('/api/v1/auth/register', {
      method: 'POST',
      body: { email, password, displayName: name },
    });
    assert.equal(reg.status, 201);
    const user = reg.json();
    users.push({ name, page, context, email, id: user.user.id, token: user.accessToken });
    await page.goto(fixture.origin + '/signin');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button(page, 'Sign in').click();
    await button(page, 'Create a new canvas').waitFor();
  }
  boardId = (await api('/boards', { title: 'Doodle handoff live regression' })).board.id;
  for (const u of users.slice(1))
    await api(`/boards/${boardId}/members`, { email: u.email, role: 'editor' });
  game = (
    await api(`/boards/${boardId}/game-sessions`, {
      mode: 'pass-the-doodle',
      prompt: 'An octopus losing a thumb war',
      duration: 10,
      turnsPerPlayer: 2,
    })
  ).session;
  for (const u of users.slice(1))
    game = (
      await api(
        `/game-sessions/${game.id}/actions`,
        { action: 'join', revision: game.revision, requestId: crypto.randomUUID() },
        u,
      )
    ).session;
  for (const u of users) {
    await u.page.goto(`${fixture.origin}/board/${boardId}?panel=play&session=${game.id}`);
    await expect(u.page.locator('.sync-status')).toContainText('All changes synced');
  }
  await button(users[0].page, 'Start round').click();
  for (const u of users) await expect(u.page.getByRole('dialog')).toHaveCount(0);
  game = (await api('/game-sessions/' + game.id)).session;
  const p = users[0].page;
  await check(
    'Waiting players see a growing stroke before the active player lifts the brush',
    async () => {
      const a = await position(p, game.area.x + 120, game.area.y + 200);
      await p.mouse.move(a.x, a.y);
      await p.mouse.down();
      for (let i = 1; i <= 6; i++) {
        const b = await position(p, game.area.x + 120 + i * 25, game.area.y + 200 + i * 10);
        await p.mouse.move(b.x, b.y, { steps: 4 });
        await new Promise((r) => setTimeout(r, 120));
      }
      for (const u of users.slice(1))
        await expect
          .poll(
            async () => {
              const pens = await visiblePens(u.page);
              return pens.some((o) => o.points >= 12);
            },
            { timeout: 3000 },
          )
          .toBe(true);
      await p.mouse.up();
    },
  );
  await check(
    'A brush held across the turn boundary does not disconnect anyone or stop future drawing delivery',
    async () => {
      game = (await api('/game-sessions/' + game.id)).session;
      await new Promise((r) => setTimeout(r, Math.max(0, game.endAt - game.serverNow - 1300)));
      const a = await position(p, game.area.x + 350, game.area.y + 220);
      await p.mouse.move(a.x, a.y);
      await p.mouse.down();
      for (let i = 1; i <= 24; i++) {
        const b = await position(p, game.area.x + 350 + i * 8, game.area.y + 220 + i * 3);
        await p.mouse.move(b.x, b.y);
        await new Promise((r) => setTimeout(r, 100));
      }
      await p.mouse.up();
      for (const u of users)
        await expect(u.page.locator('.sync-status')).toContainText('All changes synced', {
          timeout: 12000,
        });
      await expect(users[1].page.locator('.round-permission')).toContainText('Your turn');
      const q = users[1].page,
        before = (await visiblePens(p)).length,
        b = await position(q, game.area.x + 180, game.area.y + 380);
      await q.mouse.move(b.x, b.y);
      await q.mouse.down();
      await q.mouse.move(b.x + 50, b.y + 30, { steps: 6 });
      await q.mouse.up();
      await expect.poll(async () => (await visiblePens(p)).length).toBeGreaterThan(before);
      for (const u of users) {
        assert.deepEqual(await u.page.evaluate(() => window.doodleTransport), []);
        assert.ok(
          await u.page.evaluate(() => window.doodleMaximum <= 1),
          'The client must bound pending writes even when the server advertises no limit',
        );
      }
    },
  );
  await check(
    'A rejected out-of-turn write stays rejected and automatically rejoins without a page reload, preserving a local recovery',
    async () => {
      const boot = await p.evaluate(() => window.doodleBoot);
      const doc = new Y.Doc();
      addObject(doc, {
        id: 'forbidden-turn-mark',
        type: 'rectangle',
        x: game.area.x + 50,
        y: game.area.y + 50,
      });
      const payload = [...frames(Frame.Update, Y.encodeStateAsUpdateV2(doc), 9876)].map((b) => [
        ...b,
      ]);
      doc.destroy();
      await p.evaluate((parts) => {
        window.doodleOffline = [];
        window.doodleStatusTimer = setInterval(() => {
          const text = document.querySelector('.sync-status')?.textContent;
          if (text?.includes('Offline')) window.doodleOffline.push(text);
        }, 25);
        const ws = window.doodleSockets.find((ws) => ws.readyState === WebSocket.OPEN);
        for (const part of parts) ws.send(new Uint8Array(part));
      }, payload);
      await expect
        .poll(async () => p.evaluate(() => window.doodleSockets.length), { timeout: 12000 })
        .toBeGreaterThan(1);
      await expect(p.locator('.sync-status')).toContainText('All changes synced', {
        timeout: 12000,
      });
      assert.equal(await p.evaluate(() => window.doodleBoot), boot);
      assert.deepEqual(
        await p.evaluate(() => {
          clearInterval(window.doodleStatusTimer);
          return window.doodleOffline;
        }),
        [],
      );
      assert.ok(
        await p.evaluate(
          (id) =>
            JSON.parse(localStorage.getItem('syncteam-round-recoveries:' + id) ?? '[]').length,
          users[0].id,
        ),
      );
      assert.ok(
        !(await api(`/boards/${boardId}/preview`)).objects.some(
          (o) => o.id === 'forbidden-turn-mark',
        ),
      );
      await expect(p.locator('.round-permission')).toContainText('Your turn', { timeout: 30000 });
      const a = await position(p, game.area.x + 250, game.area.y + 480);
      const before = (await visiblePens(users[1].page)).length;
      await p.mouse.move(a.x, a.y);
      await p.mouse.down();
      await p.mouse.move(a.x + 70, a.y + 40, { steps: 8 });
      for (const u of users.slice(1))
        await expect.poll(async () => (await visiblePens(u.page)).length).toBeGreaterThan(before);
      await p.mouse.up();
      await expect(p.locator('.sync-status')).toContainText('All changes synced');
      assert.deepEqual(report.errors, []);
    },
  );
  report.passed = true;
} catch (e) {
  report.failure = e.stack;
  for (const [i, u] of users.entries())
    await u.page.screenshot({ path: resolve(out, `failure-${i}.png`) }).catch(() => {});
  throw e;
} finally {
  for (const u of users)
    report.transport.push({
      name: u.name,
      events: await u.page.evaluate(() => window.doodleTransport).catch(() => []),
    });
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await fixture?.close();
}
