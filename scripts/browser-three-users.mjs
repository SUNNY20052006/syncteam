import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const artifacts = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/three-user-verification');
await mkdir(artifacts, { recursive: true });
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const run = Date.now();
const textRepeat = Number(process.env.BROWSER_TEXT_REPEAT ?? 1);
const curvedPen = process.env.BROWSER_CURVED_PEN === '1';
if (!Number.isInteger(textRepeat) || textRepeat < 1 || textRepeat > 256)
  throw new Error('Invalid text burst size');
const offeredInput = {
  drawCalls: 0,
  penStrokes: 0,
  pointerMoves: 0,
  penPointerMoves: 0,
  concurrentTextCharacters: 0,
};
const users = [];
const results = [],
  errors = [],
  overlaps = [];
let boardUrl,
  finalObjects,
  passed = false;
let finalStateHashes = [];
const deadline = setTimeout(() => void browser.close(), 240000);
deadline.unref();
const button = (p, name) => p.getByRole('button', { name, exact: true });
async function step(name, fn) {
  const started = Date.now();
  await fn();
  results.push({ name, passed: true, durationMs: Date.now() - started });
  console.log(`PASS ${name}`);
}
async function synced(p) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 20000 });
}
async function objects(p) {
  await button(p, 'Export canvas').click();
  const pending = p.waitForEvent('download');
  await button(p, 'JSON · local backup').click();
  const data = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  return data.objects;
}
const normalized = (data) =>
  data
    .map((o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b))))
    .sort((a, b) => a.id.localeCompare(b.id));
async function equalBoards(count) {
  await Promise.all(
    users.map(async ({ page }) => {
      await expect(page.locator('.canvas-shell')).toHaveAttribute(
        'data-object-count',
        String(count),
        {
          timeout: 15000,
        },
      );
      await synced(page);
    }),
  );
  const docs = await Promise.all(users.map(({ page }) => objects(page)));
  expect(docs[0]).toHaveLength(count);
  expect(normalized(docs[1])).toEqual(normalized(docs[0]));
  expect(normalized(docs[2])).toEqual(normalized(docs[0]));
  finalStateHashes = docs.map((doc) =>
    createHash('sha256')
      .update(JSON.stringify(normalized(doc)))
      .digest('hex'),
  );
  return docs[0];
}
async function screen(p, o) {
  return p.locator('.canvas-shell').evaluate((el, o) => {
    const style = getComputedStyle(el),
      bounds = el.getBoundingClientRect();
    const [x, y] = style.backgroundPosition.split(' ').map(parseFloat);
    const scale = parseFloat(style.backgroundSize) / 20;
    return { x: bounds.x + x + (o.x + o.w / 2) * scale, y: bounds.y + y + (o.y + o.h / 2) * scale };
  }, o);
}
async function draw(p, tool, x, y, w = 130, h = 80) {
  await button(p, tool).click();
  await p.mouse.move(x, y);
  await p.mouse.down();
  const steps = Number(process.env.BROWSER_DRAW_STEPS ?? 15);
  if (!Number.isInteger(steps) || steps < 1 || steps > 2000)
    throw new Error('Invalid drawing step count');
  offeredInput.drawCalls++;
  offeredInput.pointerMoves += steps;
  if (tool === 'Pen') {
    offeredInput.penStrokes++;
    offeredInput.penPointerMoves += steps;
  }
  for (let i = 1; i <= steps; i++)
    await p.mouse.move(
      x + (w * i) / steps,
      y +
        (h * i) / steps +
        (curvedPen && tool === 'Pen' ? 16 * Math.sin((i / steps) * Math.PI * 40) : 0),
    );
  await p.mouse.up();
}
async function simultaneous(name, work) {
  const windows = await Promise.all(
    users.map(async (user, i) => {
      const start = Date.now();
      await work(user, i);
      return { user: user.name, start, end: Date.now() };
    }),
  );
  const overlapMs =
    Math.min(...windows.map((w) => w.end)) - Math.max(...windows.map((w) => w.start));
  expect(overlapMs, `${name} must overlap for all three users`).toBeGreaterThan(0);
  overlaps.push({ name, overlapMs, windows });
}

try {
  for (const [i, name] of ['Live Alice', 'Live Ben', 'Live Cara'].entries()) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const user = {
      name,
      context,
      page,
      connections: 0,
      receivedBinary: 0,
      latestPeers: [],
      presenceMessages: 0,
    };
    page.on('pageerror', (e) => errors.push({ user: name, message: e.message }));
    page.on('websocket', (ws) => {
      if (new URL(ws.url()).pathname !== '/ws') return;
      user.connections++;
      ws.on('framereceived', (event) => {
        if (typeof event.payload !== 'string') {
          user.receivedBinary++;
          return;
        }
        try {
          const msg = JSON.parse(event.payload);
          if (msg.type === 'presence') {
            user.latestPeers = msg.peers;
            user.presenceMessages++;
          }
        } catch {
          /* Not a presence message. */
        }
      });
    });
    user.email = `live-${i}-${run}@example.com`;
    users.push(user);
  }
  await step('Three separate accounts and isolated browser stores', async () => {
    await Promise.all(
      users.map(async ({ page, name, email }) => {
        await page.goto(`${base}/signup`);
        await page.getByLabel('Your name').fill(name);
        await page.getByLabel('Email address').fill(email);
        await page.getByLabel('Password', { exact: true }).fill('three live users test password');
        await button(page, 'Create your account').click();
        await expect(button(page, 'Create a new canvas')).toBeVisible();
      }),
    );
  });
  const owner = users[0].page;
  await step('Three editors join one real board and see three-person presence', async () => {
    await button(owner, 'Create a new canvas').click();
    await synced(owner);
    boardUrl = owner.url();
    await button(owner, 'Share canvas').click();
    await button(owner, 'Copy link').click();
    const invite = await owner.getByLabel('Shareable invite link').inputValue();
    await button(owner, 'Close dialog').click();
    await Promise.all(
      users.slice(1).map(async ({ page }) => {
        await page.goto(invite);
        await synced(page);
      }),
    );
    await Promise.all(
      users.map(async ({ page, connections }) => {
        await expect(page.locator('.presence-avatars .avatar')).toHaveCount(3, { timeout: 15000 });
        await expect(page.locator('.canvas-shell')).toHaveAttribute('data-participant-count', '3');
        expect(connections).toBeGreaterThanOrEqual(1);
      }),
    );
  });
  await step(
    'Three rounds of overlapping rectangle, ellipse and pen drawing converge',
    async () => {
      for (let round = 0; round < 3; round++) {
        await simultaneous(`draw-round-${round + 1}`, ({ page }, i) =>
          draw(page, ['Rectangle', 'Ellipse', 'Pen'][i], 280 + i * 300, 260 + round * 200),
        );
        const state = await equalBoards((round + 1) * 3);
        if (curvedPen)
          for (const stroke of state.filter((o) => o.type === 'pen'))
            expect(stroke.points.length / 2).toBeGreaterThan(40);
      }
    },
  );
  await step('Three simultaneous color changes reach every canvas', async () => {
    await simultaneous('colors', ({ page }, i) =>
      page.getByLabel(/^Custom .*color$/).fill(['#cc3366', '#2277bb', '#228844'][i]),
    );
    const doc = await equalBoards(9);
    for (const [type, value] of [
      ['rectangle', '#cc3366'],
      ['ellipse', '#2277bb'],
      ['pen', '#228844'],
    ])
      expect(
        doc
          .filter((o) => o.type === type)
          .some((o) => o[type === 'pen' ? 'stroke' : 'fill'] === value),
      ).toBe(true);
  });
  await step('Three simultaneous object drags propagate to all users', async () => {
    const before = await equalBoards(9);
    const targets = ['rectangle', 'ellipse', 'pen'].map(
      (type) => before.filter((o) => o.type === type).sort((a, b) => b.y - a.y)[0],
    );
    await simultaneous('move-three-objects', async ({ page }, i) => {
      await button(page, 'Select').click();
      const pt = await screen(page, targets[i]);
      await page.mouse.move(pt.x, pt.y);
      await page.mouse.down();
      for (let n = 1; n <= 12; n++)
        await page.mouse.move(pt.x + (30 * n) / 12, pt.y + (20 * n) / 12);
      await page.mouse.up();
    });
    const after = await equalBoards(9);
    for (const original of targets)
      expect(after.find((o) => o.id === original.id)).toMatchObject({
        x: original.x + 30,
        y: original.y + 20,
      });
  });
  let shared = (await objects(owner)).find((o) => o.type === 'rectangle');
  await step('Three people edit the same object in parallel without losing fields', async () => {
    await Promise.all(
      users.map(async ({ page }) => {
        await button(page, 'Select').click();
        const pt = await screen(page, shared);
        await page.mouse.click(pt.x, pt.y);
      }),
    );
    await simultaneous('same-object-fields', ({ page }, i) =>
      i === 0
        ? page.getByLabel('Custom fill color').fill('#8844bb')
        : i === 1
          ? page.getByLabel('Stroke color', { exact: true }).fill('#ee6600')
          : page.getByLabel('Thickness', { exact: true }).fill('6'),
    );
    const doc = await equalBoards(9);
    shared = doc.find((o) => o.id === shared.id);
    expect(shared).toMatchObject({ fill: '#8844bb', stroke: '#ee6600', strokeWidth: 6 });
  });
  await step('Three users type concurrently into the same Y.Text label', async () => {
    const pt = await screen(owner, shared);
    await owner.mouse.dblclick(pt.x, pt.y);
    await owner.getByLabel('Edit object text').fill('Team ');
    await owner.getByLabel('Edit object text').press('Control+Enter');
    await synced(owner);
    for (let round = 0; round < 3; round++) {
      const expectedLength = 5 + round * 3 * textRepeat;
      await Promise.all(
        users.map(async ({ page }) => {
          await button(page, 'Select').click();
          const pt = await screen(page, shared);
          await page.mouse.dblclick(pt.x, pt.y);
          await expect(page.getByLabel('Edit object text')).toHaveValue(
            new RegExp(`^Team [αβγ]{${round * 3 * textRepeat}}$`),
          );
          await page.getByLabel('Edit object text').press('End');
        }),
      );
      await simultaneous(`same-text-round-${round + 1}`, ({ page }, i) =>
        page.keyboard.insertText(['α', 'β', 'γ'][i].repeat(textRepeat)),
      );
      await Promise.all(
        users.map(async ({ page }) => {
          await expect
            .poll(async () => (await page.getByLabel('Edit object text').inputValue()).length, {
              timeout: 10000,
            })
            .toBe(expectedLength + 3 * textRepeat);
          await page.getByLabel('Edit object text').press('Control+Enter');
        }),
      );
      const doc = await equalBoards(9),
        value = doc.find((o) => o.id === shared.id).text;
      expect(value.slice(0, 5)).toBe('Team ');
      for (const char of ['α', 'β', 'γ'])
        expect([...value].filter((c) => c === char)).toHaveLength((round + 1) * textRepeat);
      offeredInput.concurrentTextCharacters += 3 * textRepeat;
    }
  });
  await step('All three cursors and selections are relayed live', async () => {
    await Promise.all(
      users.map(async ({ page }, i) => {
        await button(page, 'Select').click();
        await page.mouse.move(300 + i * 280, 840);
        await page.mouse.move(310 + i * 280, 850);
      }),
    );
    await expect
      .poll(() =>
        users.every((u) =>
          users.every((v) =>
            u.latestPeers.some(
              (peer) =>
                peer.name === v.name &&
                peer.cursor &&
                Number.isFinite(peer.cursor.x) &&
                peer.selection.includes(shared.id),
            ),
          ),
        ),
      )
      .toBe(true);
    for (const { page } of users)
      await expect(page.locator('.presence-avatars .avatar')).toHaveCount(3);
    await Promise.all(
      users.map(({ page }, i) =>
        page.screenshot({ path: resolve(artifacts, `three-users-${i + 1}.png`) }),
      ),
    );
  });
  await step(
    'One offline user reloads while two teammates keep editing, then all three merge',
    async () => {
      await users[2].context.setOffline(true);
      const offline = users[2].page;
      await expect(offline.locator('.sync-status')).toContainText('Offline');
      await Promise.all([
        draw(users[0].page, 'Rectangle', 340, 810, 130, 70),
        draw(users[1].page, 'Ellipse', 640, 810, 130, 70),
        draw(offline, 'Rectangle', 980, 510, 130, 90),
      ]);
      await Promise.all(
        users.slice(0, 2).map(async ({ page }) => {
          await synced(page);
          await expect(page.locator('.canvas-shell')).toHaveAttribute('data-object-count', '11');
        }),
      );
      await expect(offline.locator('.canvas-shell')).toHaveAttribute('data-object-count', '10');
      await offline.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      await offline.reload();
      await expect(offline.locator('.canvas-shell')).toHaveAttribute('data-object-count', '10', {
        timeout: 15000,
      });
      await users[2].context.setOffline(false);
      finalObjects = await equalBoards(12);
    },
  );
  await step('All three reload and recover identical saved canvases', async () => {
    await Promise.all(users.map(({ page }) => page.reload()));
    const recovered = await equalBoards(12);
    expect(normalized(recovered)).toEqual(normalized(finalObjects));
    await writeFile(resolve(artifacts, 'final-board.json'), JSON.stringify(recovered, null, 2));
    await Promise.all(
      users.map(async ({ page }) =>
        expect(page.locator('.presence-avatars .avatar')).toHaveCount(3, { timeout: 15000 }),
      ),
    );
  });
  expect(errors).toHaveLength(0);
  passed = true;
} catch (error) {
  results.push({ name: 'Unfinished check', passed: false, error: error.stack ?? error.message });
  console.error(error.message);
  process.exitCode = 1;
  await Promise.allSettled(
    users.map(({ page }, i) =>
      page.screenshot({ path: resolve(artifacts, `failure-${i + 1}.png`) }),
    ),
  );
} finally {
  clearTimeout(deadline);
  await Promise.allSettled(users.map(({ context }) => context.setOffline(false)));
  const report = {
    date: new Date().toISOString(),
    passed,
    environment:
      'Built app; one local API/sync node and workspace MongoDB; three isolated Chromium sessions, not separate physical devices',
    base,
    boardUrl,
    users: users.map((u) => ({
      name: u.name,
      connections: u.connections,
      receivedBinary: u.receivedBinary,
      presenceMessages: u.presenceMessages,
    })),
    results,
    overlaps,
    finalObjectCount: finalObjects?.length,
    offeredInput,
    curvedPen,
    finalPenPoints: finalObjects
      ?.filter((o) => o.type === 'pen')
      .map((o) => ({ id: o.id, retainedPoints: (o.points?.length ?? 0) / 2 })),
    finalJsonBytes: finalObjects ? Buffer.byteLength(JSON.stringify(finalObjects)) : null,
    finalStateHashes,
    errors,
  };
  await writeFile(resolve(artifacts, 'results.json'), JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      passed,
      checks: results.length,
      finalObjectCount: finalObjects?.length,
      errors,
    }),
  );
  await browser.close();
}
