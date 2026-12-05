import { browserArgs } from './browser-options.mjs';
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const artifacts = resolve(process.env.BROWSER_ARTIFACTS ?? '.cache/home-invitations-verification');
await mkdir(artifacts, { recursive: true });
const origin = process.env.BASE_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('.tmp'),
  args: browserArgs(),
});
const deadline = setTimeout(() => {
  console.error('Feature verification timed out.');
  void browser.close();
}, 150000);
deadline.unref();
const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const recipientContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const owner = await ownerContext.newPage(),
  recipient = await recipientContext.newPage();
const errors = [],
  results = [],
  run = Date.now();
for (const page of [owner, recipient])
  page.on('pageerror', (error) => {
    errors.push(error.stack ?? error.message);
    console.error(error);
  });
const recipientEmail = `homepage-recipient+${run}@example.com`;
async function register(page, name, email) {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('a long browser test password');
  await page.getByRole('button', { name: 'Create your account', exact: true }).click();
}
async function invite(email, role = 'editor') {
  await owner.getByRole('button', { name: 'Share canvas', exact: true }).click();
  await owner.getByLabel('Teammate email').fill(email);
  await owner.getByLabel('Invite role').selectOption(role);
  await owner.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(owner.locator('.invite-success')).toContainText('Invitation saved');
  await expect(owner.getByRole('region', { name: 'Pending invitations' })).toContainText(email);
  await owner.getByRole('button', { name: 'Close dialog', exact: true }).click();
}
try {
  await owner.goto(origin);
  await expect(owner.getByRole('heading', { name: /Think out loud/ })).toBeVisible();
  await expect(owner.getByLabel('Email address')).toHaveCount(0);
  await expect(owner.getByRole('img', { name: /Example SyncTeam canvas/ })).toBeVisible();
  await owner.screenshot({ path: resolve(artifacts, 'homepage-desktop.png'), fullPage: true });
  for (const width of [320, 390, 768]) {
    await owner.setViewportSize({ width, height: 844 });
    await expect(owner.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(owner.getByRole('button', { name: 'Sign up', exact: true })).toBeVisible();
    await expect(owner.locator('.home-page button')).toHaveCount(2);
    await expect(owner.locator('.home-page a')).toHaveCount(0);
    if (!(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth)))
      throw new Error(`Homepage overflows horizontally at ${width}px`);
    if (
      await owner
        .locator('.preview-pink')
        .evaluate((note) => note.scrollHeight > note.clientHeight + 1)
    )
      throw new Error(`Canvas preview note clips its text at ${width}px`);
    await owner.screenshot({ path: resolve(artifacts, `homepage-${width}.png`), fullPage: true });
  }
  await owner.setViewportSize({ width: 1440, height: 1000 });
  await owner.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(owner.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
  await expect(owner.getByLabel('Your name')).toHaveCount(0);
  await owner.getByRole('button', { name: 'Back to SyncTeam home', exact: true }).click();
  await owner.getByRole('button', { name: 'Sign up', exact: true }).click();
  await expect(owner.getByLabel('Your name')).toBeVisible();
  await expect(owner).toHaveURL(`${origin}/signup`);
  await register(owner, 'Homepage Owner', `homepage-owner+${run}@example.com`);
  await expect(owner).toHaveURL(`${origin}/dashboard`, { timeout: 15000 });
  await expect(owner.locator('.board-card')).toHaveCount(0);
  await owner.goto(origin);
  await expect(owner.getByRole('button', { name: 'My workspace', exact: true })).toBeVisible();
  await expect(owner.locator('.home-page a')).toHaveCount(0);
  await expect(
    owner.getByRole('button', { name: /Create a canvas|Make room for an idea/ }),
  ).toHaveCount(0);
  await owner.getByRole('button', { name: 'My workspace', exact: true }).click();
  await expect(owner).toHaveURL(`${origin}/dashboard`);
  await owner.getByRole('button', { name: /A blank canvas/ }).click();
  await expect(owner).toHaveURL(/\/board\//, { timeout: 15000 });
  await expect(owner.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 20000,
  });
  const firstBoard = new URL(owner.url()).pathname;
  results.push(
    'Simplified homepage at desktop/320/390/768px; distinct sign-in/signup routes; signup opens an empty workspace and canvas creation remains inside it',
  );

  // Send to an address that has not registered, then prove the invite appears after signup.
  await invite(recipientEmail);
  await recipient.goto(origin);
  await recipient.getByRole('button', { name: 'Sign up', exact: true }).click();
  await register(recipient, 'Homepage Recipient', recipientEmail);
  await expect(recipient).toHaveURL(/\/dashboard/);
  await expect(
    recipient.getByRole('button', { name: 'Invitations, 1 pending', exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(recipient.locator('.invitation-notification')).toContainText('Homepage Owner');
  await expect(recipient.locator('.board-card')).toHaveCount(0);
  await recipient.reload();
  await expect(
    recipient.getByRole('button', { name: 'Invitations, 1 pending', exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await recipient.getByRole('button', { name: 'Invitations, 1 pending', exact: true }).click();
  await expect(recipient.getByRole('region', { name: 'Canvas invitations' })).toContainText(
    'Untitled canvas',
  );
  await expect(recipient.getByRole('region', { name: 'Canvas invitations' })).toContainText(
    'Can edit',
  );
  await recipient.screenshot({
    path: resolve(artifacts, 'invitations-desktop.png'),
    fullPage: true,
  });
  await recipient.setViewportSize({ width: 390, height: 844 });
  await expect(
    recipient.getByRole('button', { name: 'Accept invitation', exact: true }),
  ).toBeVisible();
  if (!(await recipient.evaluate(() => document.documentElement.scrollWidth <= innerWidth)))
    throw new Error('Mobile invitation menu overflows');
  await recipient.screenshot({
    path: resolve(artifacts, 'invitations-mobile.png'),
    fullPage: true,
  });
  await recipient.setViewportSize({ width: 1440, height: 1000 });
  await recipient.getByRole('button', { name: 'Accept invitation', exact: true }).click();
  await expect(recipient).toHaveURL(`${origin}${firstBoard}`, { timeout: 15000 });
  await expect(owner.locator('.presence-avatars .avatar')).toHaveCount(2, { timeout: 15000 });
  await owner.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await owner.mouse.move(400, 400);
  await owner.mouse.down();
  await owner.mouse.move(600, 500, { steps: 5 });
  await owner.mouse.up();
  await expect(recipient.locator('.canvas-bottom-center')).toContainText('1 object');
  results.push(
    'Pre-signup email invitation persists across reload; accepting grants access and joins the real collaborative canvas',
  );

  await owner.getByRole('button', { name: 'Back to canvases', exact: true }).click();
  await owner.getByRole('button', { name: /A blank canvas/ }).click();
  await expect(owner.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 15000,
  });
  await recipient.mouse.click(500, 450);
  await invite(recipientEmail, 'viewer');
  await expect(
    recipient.getByRole('button', { name: 'Invitations, 1 pending', exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(recipient.locator('.invitation-notification')).toContainText('Homepage Owner');
  await recipient.getByRole('button', { name: 'Invitations, 1 pending', exact: true }).click();
  await expect(recipient.getByRole('region', { name: 'Canvas invitations' })).toContainText(
    'Can view',
  );
  await recipient.getByRole('button', { name: 'Decline', exact: true }).focus();
  await recipient.keyboard.press('Delete');
  await expect(recipient.locator('.canvas-bottom-center')).toContainText('1 object');
  await recipient.keyboard.press('Escape');
  await expect(recipient.getByRole('region', { name: 'Canvas invitations' })).toHaveCount(0);
  await expect(
    recipient.getByRole('button', { name: 'Invitations, 1 pending', exact: true }),
  ).toBeFocused();
  await recipient.getByRole('button', { name: 'Invitations, 1 pending', exact: true }).click();
  await recipient.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(recipient.getByRole('region', { name: 'Canvas invitations' })).toContainText(
    'You’re all caught up.',
  );
  await expect(recipient).toHaveURL(`${origin}${firstBoard}`);
  await recipient.getByRole('button', { name: 'Close invitations', exact: true }).click();
  results.push(
    'New invitations pop up automatically while editing another canvas, and decline removes them without granting access',
  );

  await invite(recipientEmail);
  await expect(
    recipient.getByRole('button', { name: 'Invitations, 1 pending', exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await owner.getByRole('button', { name: 'Share canvas', exact: true }).click();
  await owner
    .getByRole('button', { name: `Cancel invitation to ${recipientEmail}`, exact: true })
    .click();
  await expect(owner.getByRole('region', { name: 'Pending invitations' })).toHaveCount(0);
  await expect(recipient.getByRole('button', { name: 'Invitations', exact: true })).toBeVisible({
    timeout: 15000,
  });
  results.push('Owner cancellation clears the recipient badge; no uncaught browser errors');
  if (errors.length) throw new Error(errors.join('\n'));
  const report = { passed: true, results, errors };
  await writeFile(resolve(artifacts, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await owner
    .screenshot({ path: resolve(artifacts, 'failure-owner.png'), fullPage: true })
    .catch(() => {});
  await recipient
    .screenshot({ path: resolve(artifacts, 'failure-recipient.png'), fullPage: true })
    .catch(() => {});
  console.error(error);
  console.error('Browser errors:', errors);
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  await browser.close();
}
