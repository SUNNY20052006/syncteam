import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const setupCode = process.env.ADMIN_TEST_CODE;
if (!setupCode) throw new Error('Set ADMIN_TEST_CODE for an isolated test database.');
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const dir = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/admin-verification');
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const viewport = { width: 1440, height: 1000 };
const password = 'isolated admin browser test password';
const inviteEmail = 'delegated-browser-admin@example.com';
const checks = [],
  errors = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
async function pageIn(context) {
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  return page;
}
const contexts = await Promise.all(
  Array.from({ length: 5 }, () => browser.newContext({ viewport })),
);
const [owner, guest, canvasOwner, collaborator, idle] = await Promise.all(contexts.map(pageIn));
async function check(name, run) {
  await run();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function login(page, login) {
  await page.getByLabel('Username or invited email').fill(login);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button(page, 'Sign in as admin').click();
}
async function enrollmentPassword(page) {
  await page.getByLabel('Admin password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(password);
}
async function register(page, name) {
  await page.goto(`${base}/signup`);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email address').fill(`admin-browser-${name}-${Date.now()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('regular user browser test password');
  await button(page, 'Create your account').click();
  await expect(button(page, 'Create a new canvas')).toBeVisible();
}
async function synced(page) {
  await expect(page.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 20000,
  });
}
async function expectTotals(expected, page = owner) {
  await expect
    .poll(async () => page.locator('.admin-stat strong').allTextContents(), {
      timeout: 20000,
    })
    .toEqual(expected.map(String));
}

let passed = false;
try {
  await check('Owner enrolls once and regular browsers cannot see a dashboard', async () => {
    await guest.goto(`${base}/admin`);
    await expect(heading(guest, 'Admin sign-in')).toBeVisible();
    await expect(heading(guest, 'Live activity')).toHaveCount(0);
    await owner.goto(`${base}/admin/setup`);
    await owner.getByLabel('One-time setup code').fill(setupCode);
    await enrollmentPassword(owner);
    await button(owner, 'Approve this browser').click();
    await expect(heading(owner, 'Admin dashboard')).toBeVisible();
    await expectTotals([0, 0, 0]);
  });

  await check(
    'A second browser cannot use the correct password, while the approved browser can sign back in',
    async () => {
      await login(guest, 'owner');
      await expect(guest.getByRole('alert')).toContainText('approved browser');
      await expect(heading(guest, 'Admin dashboard')).toHaveCount(0);
      await button(owner, 'Sign out').click();
      await expect(heading(owner, 'Admin sign-in')).toBeVisible();
      await login(owner, 'owner');
      await expect(heading(owner, 'Admin dashboard')).toBeVisible();
    },
  );

  await check('An invited email can enroll another browser as a view-only admin', async () => {
    await owner.getByLabel('Email address').fill(inviteEmail);
    await button(owner, 'Invite by email').click();
    await expect(owner.getByRole('link', { name: 'Open email app' })).toHaveAttribute(
      'href',
      /^mailto:/,
    );
    const inviteLink = await owner.getByLabel('One-time admin invite link').inputValue();
    await guest.goto(inviteLink);
    await guest.getByLabel('Invited email').fill(inviteEmail);
    await enrollmentPassword(guest);
    await button(guest, 'Accept invitation').click();
    await expect(heading(guest, 'Admin dashboard')).toBeVisible();
    await expect(heading(guest, 'Invite an admin')).toHaveCount(0);
    await expect(guest).toHaveURL(`${base}/admin`);
    await guest.setViewportSize({ width: 390, height: 844 });
    await expect(heading(guest, 'Live activity')).toBeVisible();
    expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });

  await check(
    'Online counts come from signed-in users and duplicate canvas tabs count once',
    async () => {
      await Promise.all([
        register(canvasOwner, 'owner'),
        register(collaborator, 'peer'),
        register(idle, 'idle'),
      ]);
      await expectTotals([3, 0, 0]);
      await button(canvasOwner, 'Create a new canvas').click();
      await synced(canvasOwner);
      const duplicate = await pageIn(contexts[2]);
      await duplicate.goto(canvasOwner.url());
      await synced(duplicate);
      await expectTotals([3, 1, 0]);
      await duplicate.close();
    },
  );

  await check(
    'Two users on different canvases become collaborators only when they share a canvas',
    async () => {
      await button(collaborator, 'Create a new canvas').click();
      await synced(collaborator);
      await expectTotals([3, 2, 0]);
      await button(canvasOwner, 'Share canvas').click();
      await button(canvasOwner, 'Copy link').click();
      const link = await canvasOwner.getByLabel('Shareable invite link').inputValue();
      await button(canvasOwner, 'Close dialog').click();
      await collaborator.goto(link);
      await synced(collaborator);
      await expectTotals([3, 2, 2]);
      await expectTotals([3, 2, 2], guest);
      await collaborator.close();
      await expectTotals([3, 1, 0]);
    },
  );

  expect(errors).toEqual([]);
  passed = true;
} finally {
  await writeFile(
    resolve(dir, 'results.json'),
    JSON.stringify({ passed, checks, errors }, null, 2),
  );
  await browser.close();
}
