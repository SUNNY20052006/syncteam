import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.BASE_URL ?? 'http://localhost:5173';
const dir = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/canvas-assets-verification');
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const contexts = await Promise.all(
  [0, 1].map(() =>
    browser.newContext({
      viewport: { width: 1440, height: 1000 },
      permissions: ['clipboard-read', 'clipboard-write'],
    }),
  ),
);
const [owner, peer] = await Promise.all(contexts.map((c) => c.newPage()));
await owner.addInitScript(() => {
  window.__testBlobs = new Map();
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    const url = create(blob);
    window.__testBlobs.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    window.__testBlobs.delete(url);
    revoke(url);
  };
});
const checks = [],
  errors = [];
for (const p of [owner, peer]) p.on('pageerror', (error) => errors.push(error.message));
const button = (label, p = owner) => p.getByRole('button', { name: label, exact: true });
async function check(name, run) {
  await run();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function register(p, name) {
  await p.goto(`${base}/signup`);
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Email address').fill(`assets-${name}-${Date.now()}@example.com`);
  await p.getByLabel('Password', { exact: true }).fill('asset browser verification password');
  await button('Create your account', p).click();
  await expect(button('Create a new canvas', p)).toBeVisible();
}
async function synced(p = owner) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 20000 });
}
async function drag(p, x, y, endX, endY) {
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(endX, endY, { steps: 10 });
  await p.mouse.up();
}
async function exported(format, p = owner) {
  await button('Export canvas', p).click();
  const download = p.waitForEvent('download');
  await button(format === 'svg' ? 'SVG · entire canvas' : 'JSON · local backup', p).click();
  return readFile(await (await download).path(), 'utf8');
}
const objects = async (p = owner) => JSON.parse(await exported('json', p)).objects;
const edge = (p, id) =>
  p.evaluate((id) => {
    const shape = window.Konva.stages[0].findOne(`#${id}`)?.getChildren()[0];
    return shape && { points: shape.points(), curved: shape.bezier(), type: shape.getClassName() };
  }, id);
const imageLoaded = (p, id) =>
  p.evaluate(
    (id) => window.Konva.stages[0]?.findOne(`#${id}`)?.findOne('Image')?.image()?.naturalWidth,
    id,
  );
async function chooseImage(mimeType = 'image/jpeg') {
  const encoded = await owner.evaluate((type) => {
    const c = document.createElement('canvas');
    c.width = 180;
    c.height = 100;
    const ctx = c.getContext('2d');
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#c43766';
      ctx.fillRect(0, 0, 180, 100);
    }
    ctx.fillStyle = '#103070';
    ctx.fillRect(30, 30, 35, 25);
    return c.toDataURL(type, 0.92).split(',')[1];
  }, mimeType);
  const picker = owner.waitForEvent('filechooser');
  await button('Image').click();
  await (
    await picker
  ).setFiles({
    name: `test-picture.${mimeType.split('/')[1]}`,
    mimeType,
    buffer: Buffer.from(encoded, 'base64'),
  });
  await expect(owner.getByRole('status').filter({ hasText: 'place the image' })).toBeVisible();
}

let passed = false;
try {
  await Promise.all([register(owner, 'owner'), register(peer, 'peer')]);
  await button('Create a new canvas').click();
  await synced();
  const original = owner.url();
  const boardId = new URL(original).pathname.split('/').at(-1);
  await button('Share canvas').click();
  await button('Copy link').click();
  const invite = await owner.getByLabel('Shareable invite link').inputValue();
  await button('Close dialog').click();
  await peer.goto(invite);
  await synced(peer);

  let a, b, image;
  await check(
    'New arrows and lines support elbow and curved routing before and after drawing',
    async () => {
      await button('Rectangle').click();
      await drag(owner, 400, 300, 540, 390);
      await button('Ellipse').click();
      await drag(owner, 790, 410, 930, 510);
      [a, b] = await objects();
      await button('Arrow').click();
      await owner.getByLabel('Routing').selectOption('elbow');
      await drag(owner, 470, 345, 860, 460);
      const arrow = (await objects()).at(-1);
      expect(arrow).toMatchObject({ type: 'arrow', fromId: a.id, toId: b.id, routing: 'elbow' });
      const elbow = await edge(owner, arrow.id);
      expect(elbow.points).toHaveLength(8);
      expect(elbow.curved).toBe(false);
      await owner.getByLabel('Routing').selectOption('curved');
      await synced();
      await expect.poll(() => edge(peer, arrow.id)).toMatchObject({ type: 'Arrow', curved: true });
      await button('Line').click();
      await owner.getByLabel('Routing').selectOption('curved');
      await drag(owner, 430, 580, 750, 650);
      const line = (await objects()).at(-1);
      expect(line).toMatchObject({ type: 'line', routing: 'curved' });
      expect(await edge(owner, line.id)).toMatchObject({ type: 'Line', curved: true });
      const svg = await exported('svg');
      expect(svg).toMatch(new RegExp(`<g data-object-id="${line.id}"[^>]*><path d="[^\"]* C`));
    },
  );

  await check('Image picker places a real image that moves, syncs, and embeds in SVG', async () => {
    await chooseImage();
    await owner.mouse.click(660, 720);
    image = (await objects()).at(-1);
    expect(image).toMatchObject({ type: 'image', w: 180, h: 100 });
    await expect.poll(() => imageLoaded(owner, image.id)).toBe(180);
    await expect.poll(() => imageLoaded(peer, image.id)).toBe(180);
    await drag(owner, 660, 720, 710, 740);
    const moved = (await objects()).find((o) => o.id === image.id);
    expect(moved).toMatchObject({ x: image.x + 50, y: image.y + 20, imageId: image.imageId });
    await synced();
    await expect
      .poll(async () => (await objects(peer)).find((o) => o.id === image.id))
      .toEqual(moved);
    expect(await exported('svg')).toContain('href="data:image/png;base64,');
    image = moved;
  });

  await check(
    'An offline image reload works and a newly drawn edge detaches from a deleted shape on reconnect',
    async () => {
      await peer.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      await expect.poll(() => peer.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      await contexts[1].setOffline(true);
      await peer.reload();
      await expect(peer.locator('.sync-status')).toContainText('Offline');
      await expect.poll(() => imageLoaded(peer, image.id)).toBe(180);
      await owner.mouse.click(860, 460);
      await owner.keyboard.press('Delete');
      await synced();
      expect((await objects()).some((o) => o.id === b.id)).toBe(false);
      await button('Arrow', peer).click();
      await peer.getByLabel('Routing').selectOption('elbow');
      await drag(peer, 470, 345, 860, 460);
      const local = (await objects(peer)).at(-1);
      expect(local).toMatchObject({ fromId: a.id, toId: b.id, routing: 'elbow' });
      const expected = { ...local };
      delete expected.toId;
      await contexts[1].setOffline(false);
      await synced(peer);
      for (const p of [peer, owner])
        await expect
          .poll(async () => (await objects(p)).find((o) => o.id === local.id))
          .toEqual(expected);
      await peer.reload();
      await synced(peer);
      expect((await objects(peer)).find((o) => o.id === local.id)).toEqual(expected);
      await expect.poll(() => imageLoaded(peer, image.id)).toBe(180);
    },
  );

  await check(
    'Dashboard thumbnail renders saved shapes and images from the current canvas',
    async () => {
      await button('Back to canvases').click();
      const thumbnail = owner.locator(`[data-board-thumbnail="${boardId}"]`);
      await expect.poll(() => thumbnail.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      const svg = await thumbnail.evaluate((img) => window.__testBlobs.get(img.src).text());
      expect(svg).toContain(`data-object-id="${a.id}"`);
      expect(svg).toContain(`data-object-id="${image.id}"`);
      expect(svg).toContain('data:image/png;base64,');
      expect(svg).not.toContain(`data-object-id="${b.id}"`);
    },
  );

  await check('Pasting an image to another board creates its own stored asset', async () => {
    await owner.goto(original);
    await synced();
    await owner.mouse.click(710, 740);
    await owner.keyboard.press('Control+c');
    await button('Back to canvases').click();
    await button('Create a new canvas').click();
    await synced();
    await owner.keyboard.press('Control+v');
    await expect.poll(async () => (await objects()).length).toBe(1);
    const [copy] = await objects();
    expect(copy).toMatchObject({ type: 'image', w: 180, h: 100 });
    expect(copy.imageId).not.toBe(image.imageId);
    await expect.poll(() => imageLoaded(owner, copy.id)).toBe(180);
  });

  await check('PNG and WebP uploads keep transparent pixels on the canvas', async () => {
    for (const [mimeType, x] of [
      ['image/png', 460],
      ['image/webp', 880],
    ]) {
      await chooseImage(mimeType);
      await owner.mouse.click(x, 490);
      const img = (await objects()).at(-1);
      await expect.poll(() => imageLoaded(owner, img.id)).toBe(180);
      const alphas = await owner
        .locator('.konvajs-content canvas')
        .first()
        .evaluate((canvas, center) => {
          const rect = canvas.getBoundingClientRect();
          const ratio = canvas.width / rect.width;
          const ctx = canvas.getContext('2d');
          return [
            [center - 82, 450],
            [center - 45, 480],
          ].map(
            ([x, y]) => ctx.getImageData((x - rect.x) * ratio, (y - rect.y) * ratio, 1, 1).data[3],
          );
        }, x);
      expect(alphas).toEqual([0, 255]);
    }
    await synced();
    await button('Share canvas').click();
    await button('Copy link').click();
    const invite = await owner.getByLabel('Shareable invite link').inputValue();
    await button('Close dialog').click();
    await peer.goto(invite);
    await synced(peer);
    await expect
      .poll(async () => (await objects(peer)).filter((o) => o.type === 'image').length)
      .toBe(3);
    for (const image of (await objects(peer)).filter((o) => o.type === 'image'))
      await expect.poll(() => imageLoaded(peer, image.id)).toBe(180);
  });

  expect(errors).toEqual([]);
  passed = true;
} finally {
  await contexts[1].setOffline(false).catch(() => {});
  await writeFile(
    resolve(dir, 'results.json'),
    JSON.stringify({ passed, checks, errors }, null, 2),
  );
  await browser.close();
}
