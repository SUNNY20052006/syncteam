import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';

const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/feature-work/comments-browser');
await mkdir(out, { recursive: true });
const fixture = await productionFixture({
  port: 6643,
  deployment: 'compact',
  environment: { COMMENT_RECOVERY_POLL_MS: '60000' },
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
  observations: [],
  scope:
    'Three real browser sessions on local production HTTPS: owner, editor and viewer. Measures REST-request start to receiving Konva scene draw on the same workstation clock; 60-second server recovery polling excludes it from the immediate-delivery checks.',
};
const users = [];
try {
  for (let i = 0; i < 3; i++) {
    const email = `live-comment-${i}@example.com`,
      password = 'live comment fixture password';
    const r = await fixture.https('/api/v1/auth/register', {
      method: 'POST',
      body: { displayName: `Comment ${i}`, email, password },
    });
    assert.equal(r.status, 201);
    const context = await browser.newContext(),
      page = await context.newPage();
    page.on('pageerror', (e) => result.errors.push(e.message));
    let reads = 0;
    page.on('request', (request) => {
      if (request.method() === 'GET' && /\/comments$/.test(new URL(request.url()).pathname))
        reads++;
    });
    await page.goto(fixture.origin + '/signin');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Create a new canvas', exact: true }),
    ).toBeVisible();
    users.push({ ...r.json(), context, page, reads: () => reads });
  }
  const owner = users[0];
  const created = await fixture.https('/api/v1/boards', {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: { title: 'Instant comments' },
  });
  assert.equal(created.status, 201);
  const board = created.json().board.id;
  for (let i = 1; i < 3; i++)
    await fixture.db
      .collection('memberships')
      .insertOne({ boardId: board, userId: users[i].user.id, role: i === 2 ? 'viewer' : 'editor' });
  for (const user of users) {
    await user.page.goto(`${fixture.origin}/board/${board}`);
    await expect(user.page.locator('.sync-status')).toContainText('All changes synced');
    await user.page.evaluate(() => {
      const stage = window.Konva.stages.find((s) => s.container()?.isConnected);
      let previous = new Set();
      window.commentDraws = [];
      stage
        .findOne('Transformer')
        .getLayer()
        .on('draw.commentTest', () => {
          const ids = new Set(
            stage.find('.canvas-comment-pin').map((n) => n.id().replace(/^comment-/, '')),
          );
          for (const id of ids)
            if (!previous.has(id)) window.commentDraws.push({ id, kind: 'add', at: Date.now() });
          for (const id of previous)
            if (!ids.has(id)) window.commentDraws.push({ id, kind: 'delete', at: Date.now() });
          previous = ids;
        });
    });
  }
  await delay(1500);
  for (let i = 0; i < 6; i++) {
    const id = crypto.randomUUID();
    for (const kind of ['add', 'delete']) {
      const started = Date.now();
      const response = await fixture.https(
        `/api/v1/boards/${board}/comments${kind === 'delete' ? `/${id}` : ''}`,
        {
          method: kind === 'add' ? 'POST' : 'DELETE',
          headers: { Authorization: `Bearer ${owner.accessToken}` },
          ...(kind === 'add'
            ? { body: { id, x: 100 + i * 40, y: 100, text: `Instant ${i}` } }
            : {}),
        },
      );
      assert.equal(response.status, kind === 'add' ? 201 : 204);
      for (const user of users.slice(1)) {
        await expect
          .poll(
            () =>
              user.page.evaluate(
                ({ id, kind }) => window.commentDraws.find((x) => x.id === id && x.kind === kind),
                { id, kind },
              ),
            { timeout: 3000, intervals: [10] },
          )
          .toBeTruthy();
        const observation = await user.page.evaluate(
          ({ id, kind }) => window.commentDraws.find((x) => x.id === id && x.kind === kind),
          { id, kind },
        );
        result.observations.push({
          kind,
          recipient: user.user.displayName,
          ms: observation.at - started,
        });
      }
    }
  }
  assert.ok(result.observations.every((x) => x.ms >= 0 && x.ms < 1000));
  result.checks.push(
    'Six additions and six deletions appeared for both editor and viewer in under one second through WebSocket invalidation',
  );
  const rejected = await fixture.https(`/api/v1/boards/${board}/comments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${users[2].accessToken}` },
    body: { x: 0, y: 0, text: 'Denied viewer write' },
  });
  assert.equal(rejected.status, 403);
  result.checks.push('A viewer receives live comments but cannot create them');
  const counts = users.map((u) => u.reads());
  await delay(8000);
  assert.deepEqual(
    users.map((u) => u.reads()),
    counts,
  );
  result.checks.push('An idle eight-second interval caused no periodic comment REST requests');
  await users[2].context.setOffline(true);
  await users[2].page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await delay(100);
  const offlineId = crypto.randomUUID();
  await fixture.https(`/api/v1/boards/${board}/comments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: { id: offlineId, x: 100, y: 200, text: 'While offline' },
  });
  await users[2].context.setOffline(false);
  await users[2].page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect
    .poll(
      () =>
        users[2].page.evaluate(
          (id) => !!window.Konva.stages[0].findOne(`#comment-${id}`),
          offlineId,
        ),
      { timeout: 10000 },
    )
    .toBe(true);
  result.checks.push('A reconnecting viewer refreshes comments missed during disconnection');
  await users[1].page.screenshot({ path: resolve(out, 'comments.png') });
  assert.equal(result.errors.length, 0);
  const sorted = result.observations.map((o) => o.ms).sort((a, b) => a - b);
  result.latency = {
    samples: sorted.length,
    meanMs: sorted.reduce((n, x) => n + x, 0) / sorted.length,
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
    maxMs: sorted.at(-1),
  };
  result.passed = true;
} catch (error) {
  result.errors.push(error.stack);
  process.exitCode = 1;
} finally {
  await browser.close();
  await fixture.close();
  await writeFile(resolve(out, 'results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
