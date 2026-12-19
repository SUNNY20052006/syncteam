import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.BASE_URL ?? 'http://localhost:5173';
const out = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/p2-verification');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const contexts = await Promise.all(
  [0, 1, 2].map(() =>
    browser.newContext({
      viewport: { width: 1440, height: 1000 },
      permissions: ['clipboard-read', 'clipboard-write'],
    }),
  ),
);
const [owner, peer, guest] = await Promise.all(contexts.map((c) => c.newPage()));
const checks = [],
  errors = [];
for (const p of [owner, peer, guest]) p.on('pageerror', (error) => errors.push(error.message));
const button = (name, p = owner) => p.getByRole('button', { name, exact: true });
async function check(name, run) {
  await run();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function register(p, name) {
  const email = `${name.toLowerCase().replace(' ', '-')}-${Date.now()}@example.com`;
  const password = 'isolated P2 browser test password';
  await p.goto(`${base}/signup`);
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Email address').fill(email);
  await p.getByLabel('Password', { exact: true }).fill(password);
  await button('Create your account', p).click();
  await expect(button('Create a new canvas', p)).toBeVisible();
  return { email, password };
}
async function synced(p = owner) {
  await expect(p.locator('.sync-status')).toContainText('All changes synced', { timeout: 20000 });
}
async function rename(name) {
  await owner.locator('.title-button').click();
  await owner.getByRole('dialog', { name: 'Rename canvas' }).getByLabel('Canvas name').fill(name);
  await button('Save name').click();
  await expect(owner.locator('.title-button')).toContainText(name);
}
async function drag(p, x, y, toX, toY) {
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(toX, toY, { steps: 8 });
  await p.mouse.up();
}
async function file(label, p = owner) {
  await button('Export canvas', p).click();
  const download = p.waitForEvent('download');
  await button(label, p).click();
  return readFile(await (await download).path());
}
const backup = async (p = owner) => JSON.parse(await file('JSON · local backup', p));
const count = (p, selector) =>
  p.evaluate((name) => window.Konva.stages[0]?.find(name).length ?? 0, selector);
const camera = (p) =>
  p.evaluate(() => {
    const stage = window.Konva.stages[0];
    return [stage.x(), stage.y(), stage.scaleX()].map((value) => Math.round(value * 1000) / 1000);
  });
async function chooseTool(name) {
  await button('More canvas tools').click();
  await button(name).click();
}

let passed = false;
try {
  const [credentials] = await Promise.all([
    register(owner, 'P2 Owner'),
    register(peer, 'P2 Teammate'),
  ]);
  let boardUrl, team;
  await check(
    'A workspace groups multiple boards without granting access to unshared boards',
    async () => {
      await button('Create a new canvas').click();
      await synced();
      await rename('Private planning');
      await button('Back to canvases').click();
      await button('New workspace').click();
      await owner
        .getByRole('dialog', { name: 'New workspace' })
        .getByLabel('Workspace name')
        .fill('Product team');
      await button('Create workspace').click();
      const filter = owner.getByLabel('Workspace filter');
      await expect(filter.getByRole('option', { name: 'Product team' })).toHaveCount(1);
      team = await filter.inputValue();
      await button('Create a new canvas').click();
      await synced();
      await rename('P2 shared board');
      boardUrl = owner.url();
      await button('Back to canvases').click();
      await filter.selectOption({ label: 'Product team' });
      await expect(button('Open P2 shared board')).toBeVisible();
      await expect(button('Open Private planning')).toHaveCount(0);
      await filter.selectOption('all');
      await button('Options for Private planning').click();
      await owner.getByLabel('Move to workspace').selectOption(team);
      await filter.selectOption(team);
      await expect(button('Open Private planning')).toBeVisible();
      await button('Recently opened').click();
      await expect(owner.locator('.board-name').first()).toHaveText('P2 shared board');
      await button('Open P2 shared board').click();
      await synced();
      await button('Share canvas').click();
      await button('Copy link').click();
      const link = await owner.getByLabel('Shareable invite link').inputValue();
      await button('Close dialog').click();
      await peer.goto(link);
      await synced(peer);
      await button('Back to canvases', peer).click();
      await peer.getByLabel('Workspace filter').selectOption({ label: 'Product team' });
      await expect(button('Open P2 shared board', peer)).toBeVisible();
      await expect(button('Open Private planning', peer)).toHaveCount(0);
      await button('Open P2 shared board', peer).click();
      await synced(peer);
    },
  );

  await check(
    'An accountless guest joins by name, reloads, and receives live read-only edits',
    async () => {
      await button('Share canvas').click();
      await button('Copy guest link').click();
      const link = await owner.getByLabel('Shareable guest link').inputValue();
      await button('Close dialog').click();
      await guest.goto(link);
      await guest.getByLabel('Your display name').fill('Visiting reviewer');
      await button('View canvas', guest).click();
      await synced(guest);
      await expect(button('Rectangle', guest)).toBeDisabled();
      await expect(button('Share canvas', guest)).toHaveCount(0);
      await button('Rectangle').click();
      await drag(owner, 440, 300, 570, 400);
      await synced();
      await expect.poll(async () => (await backup(guest)).objects.length).toBe(1);
      await guest.reload();
      await synced(guest);
      await expect(button('Rectangle', guest)).toBeDisabled();
      await expect(guest.locator('.presence-avatars')).toContainText('V');
    },
  );

  await check(
    'Layered auto-layout moves connected shapes as one undoable synced change',
    async () => {
      await button('Ellipse').click();
      await drag(owner, 730, 385, 855, 482);
      await button('Decision').click();
      await drag(owner, 570, 550, 700, 650);
      await button('Arrow').click();
      await drag(owner, 505, 350, 790, 435);
      await button('Arrow').click();
      await drag(owner, 790, 435, 635, 600);
      const before = (await backup()).objects;
      await owner.keyboard.press('Control+a');
      await button('Auto-layout selected').click();
      const after = (await backup()).objects;
      expect(after[0].x).toBeLessThan(after[1].x);
      expect(after[1].x).toBeLessThan(after[2].x);
      expect(after[3].fromId).toBe(before[3].fromId);
      expect(after[4].toId).toBe(before[4].toId);
      await synced();
      await expect.poll(async () => (await backup(peer)).objects).toEqual(after);
      await button('Undo').click();
      expect((await backup()).objects).toEqual(before);
      await button('Redo').click();
      expect((await backup()).objects).toEqual(after);
      await owner.keyboard.press('Escape');
    },
  );

  await check(
    'Highlighter and laser appear for teammates, expire, and leave no canvas objects',
    async () => {
      const before = (await backup()).objects;
      await chooseTool('Highlighter');
      await drag(owner, 520, 690, 690, 730);
      await expect.poll(() => count(peer, '.ephemeral-mark')).toBeGreaterThan(0);
      await expect.poll(() => count(peer, '.ephemeral-mark')).toBe(0);
      await chooseTool('Laser pointer');
      await owner.mouse.move(715, 685);
      await expect.poll(() => count(peer, '.ephemeral-mark')).toBeGreaterThan(0);
      await expect.poll(() => count(peer, '.ephemeral-mark')).toBe(0);
      await owner.keyboard.press('Escape');
      expect((await backup()).objects).toEqual(before);
    },
  );

  await check(
    'Minimap pans the canvas and follow mode tracks a teammate until stopped',
    async () => {
      const before = await camera(owner);
      await button('Show minimap').click();
      const minimap = owner.locator('svg[aria-label="Canvas minimap"]');
      await expect(minimap).toBeVisible();
      await minimap.click({ position: { x: 125, y: 35 } });
      expect(await camera(owner)).not.toEqual(before);
      const afterClick = await camera(owner);
      await minimap.press('ArrowRight');
      expect(await camera(owner)).not.toEqual(afterClick);
      const bounds = await minimap.boundingBox();
      const afterKey = await camera(owner);
      await drag(owner, bounds.x + 65, bounds.y + 35, bounds.x + 115, bounds.y + 80);
      expect(await camera(owner)).not.toEqual(afterKey);
      await button('Show minimap').click();
      const follow = peer.getByLabel('Follow teammate');
      await follow.selectOption({ label: 'P2 Owner' });
      await button('Zoom in').click();
      await expect.poll(() => camera(peer)).toEqual(await camera(owner));
      await follow.selectOption('');
      const stopped = await camera(peer);
      await button('Zoom in').click();
      await expect.poll(() => camera(peer)).toEqual(stopped);
      await Promise.all([owner.reload(), peer.reload()]);
      await Promise.all([synced(), synced(peer)]);
    },
  );

  await check(
    'Comment pins persist, appear for a guest, and can be deleted by the author',
    async () => {
      await chooseTool('Pin comment');
      await owner.mouse.click(955, 645);
      await owner.getByLabel('Comment text').fill('Check the handoff here.');
      await button('Post comment').click();
      await expect(owner.getByText('Check the handoff here.', { exact: true })).toBeVisible();
      await expect.poll(() => count(peer, '.canvas-comment-pin')).toBe(1);
      await peer.reload();
      await synced(peer);
      await expect.poll(() => count(peer, '.canvas-comment-pin')).toBe(1);
      await peer.mouse.click(955, 645);
      await expect(peer.getByText('Check the handoff here.', { exact: true })).toBeVisible();
      await expect(button('Delete comment', peer)).toHaveCount(0);
      await expect.poll(() => count(guest, '.canvas-comment-pin')).toBe(1);
      await button('Delete comment').click();
      await expect.poll(() => count(peer, '.canvas-comment-pin')).toBe(0);
    },
  );

  await check('A teammate sees a temporary highlight when an offline edit arrives', async () => {
    await contexts[1].setOffline(true);
    await expect(peer.locator('.sync-status')).toContainText('Offline');
    await button('Rectangle', peer).click();
    await drag(peer, 760, 670, 880, 760);
    const local = (await backup(peer)).objects.at(-1);
    await contexts[1].setOffline(false);
    await expect.poll(() => count(owner, '.reconnect-arrival')).toBeGreaterThan(0);
    await synced(peer);
    await expect.poll(() => count(owner, '.reconnect-arrival')).toBe(0);
    expect((await backup()).objects.find((o) => o.id === local.id)).toEqual(local);
  });

  await check(
    'PDF exports a full-board page and JSON imports geometry and embedded images',
    async () => {
      const png = await owner.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 80;
        canvas.height = 60;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#7b4fc0';
        ctx.fillRect(0, 0, 80, 60);
        return canvas.toDataURL('image/png').split(',')[1];
      });
      const picker = owner.waitForEvent('filechooser');
      await button('Image').click();
      await (
        await picker
      ).setFiles({ name: 'source.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await expect(owner.getByRole('status').filter({ hasText: 'place the image' })).toBeVisible();
      await owner.mouse.click(1030, 700);
      await synced();
      await owner.setViewportSize({ width: 390, height: 844 });
      const pdf = await PDFDocument.load(await file('PDF · entire canvas'));
      expect(pdf.getPageCount()).toBe(1);
      const images = pdf.getPage(0).node.Resources().lookup(PDFName.of('XObject'), PDFDict);
      const jpeg = pdf.context.lookup(images.values()[0], PDFRawStream).getContents();
      const purple = await owner.evaluate(
        async (data) => {
          const image = new Image();
          image.src = data;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
          for (let i = 0; i < pixels.length; i += 4) {
            if (
              Math.abs(pixels[i] - 123) < 6 &&
              Math.abs(pixels[i + 1] - 79) < 6 &&
              Math.abs(pixels[i + 2] - 192) < 6
            )
              return true;
          }
          return false;
        },
        `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`,
      );
      expect(purple).toBe(true);
      await owner.setViewportSize({ width: 1440, height: 1000 });
      const data = await file('JSON · local backup');
      const original = JSON.parse(data);
      const oldImage = original.objects.find((o) => o.type === 'image');
      expect(original.images[oldImage.imageId]).toMatch(/^data:image\/png;base64,/);
      await button('Back to canvases').click();
      await button('Create a new canvas').click();
      await synced();
      async function importFile(buffer) {
        await button('Export canvas').click();
        const chooser = owner.waitForEvent('filechooser');
        await button('Import JSON backup').click();
        await (
          await chooser
        ).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer });
      }
      await importFile(Buffer.from('{"format":"wrong"}'));
      await expect(owner.getByText('This is not a supported SyncTeam JSON backup.')).toBeVisible();
      expect((await backup()).objects).toHaveLength(0);
      await importFile(data);
      await expect.poll(async () => (await backup()).objects.length).toBe(original.objects.length);
      const after = (await backup()).objects;
      const importedImage = after.find((o) => o.type === 'image');
      expect(importedImage.imageId).not.toBe(oldImage.imageId);
      expect(after[3]).toMatchObject({ fromId: after[0].id, toId: after[1].id });
      await button('Undo').click();
      expect((await backup()).objects).toHaveLength(0);
      await button('Redo').click();
      expect((await backup()).objects).toEqual(after);
      await synced();
      await owner.reload();
      await synced();
      expect((await backup()).objects).toEqual(after);
      await expect
        .poll(() =>
          owner.evaluate(
            (id) =>
              window.Konva.stages[0]?.findOne(`#${id}`)?.findOne('Image')?.image()?.naturalWidth,
            importedImage.id,
          ),
        )
        .toBe(80);
      expect(owner.url()).not.toBe(boardUrl);
    },
  );

  await check(
    'Board search, rename, archive, restore, and delete work across account sign-out and sign-in',
    async () => {
      await button('Back to canvases').click();
      const search = owner.getByLabel('Search canvases');
      await search.fill('Private planning');
      await expect(owner.locator('.board-card')).toHaveCount(1);
      const options = (title) => button(`Options for ${title}`);
      await options('Private planning').click();
      await button('Rename').click();
      await owner
        .getByRole('dialog', { name: 'Rename canvas' })
        .getByLabel('Canvas name')
        .fill('Private roadmap');
      await button('Save name').click();
      await search.fill('Private roadmap');
      await expect(button('Open Private roadmap')).toBeVisible();
      await options('Private roadmap').click();
      await button('Archive').click();
      await expect(button('Open Private roadmap')).toHaveCount(0);
      await button('Archived').click();
      await button('Open Private roadmap').click();
      await synced();
      await expect(button('Rectangle')).toBeDisabled();
      const archivedUrl = owner.url();
      await button('Back to canvases').click();
      await owner.getByRole('button', { name: /^Account menu for / }).click();
      await owner.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
      await expect(owner).toHaveURL(`${base}/`);
      await button('Sign in').click();
      await owner.getByLabel('Email address').fill(credentials.email);
      await owner.getByLabel('Password', { exact: true }).fill(credentials.password);
      await button('Sign in').click();
      await button('Archived').click();
      await options('Private roadmap').click();
      await button('Unarchive').click();
      await expect(button('Open Private roadmap')).toHaveCount(0);
      await owner.getByRole('button', { name: /^All canvases/ }).click();
      await options('Private roadmap').click();
      await button('Delete canvas').click();
      await owner
        .getByRole('alertdialog', { name: 'Delete canvas?' })
        .getByRole('button', { name: 'Delete canvas', exact: true })
        .click();
      await expect(button('Open Private roadmap')).toHaveCount(0);
      await owner.goto(archivedUrl);
      await expect(owner.getByText('You do not have access to this board.')).toBeVisible();
    },
  );

  expect(errors).toEqual([]);
  passed = true;
} finally {
  await contexts[1].setOffline(false).catch(() => {});
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify({ passed, checks, errors }, null, 2),
  );
  await browser.close();
}
