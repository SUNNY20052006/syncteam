import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:tls';
import { createServer as createHttpsServer } from 'node:https';
import { generate } from 'selfsigned';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { productionFixture } from './production-fixture.mjs';
import { browserArgs } from './browser-options.mjs';
const brevo = process.argv.includes('--brevo');
const deployment = brevo ? 'compact' : (process.env.PRODUCTION_TEST_DEPLOYMENT ?? 'distributed');
const port = Number(process.env.PRODUCTION_TEST_PORT ?? (brevo ? 6243 : 6143));
const out = resolve(
  process.env.BROWSER_ARTIFACTS ?? (brevo ? '.cache/brevo-browser' : '.cache/account-browser'),
);
await mkdir(out, { recursive: true });
const certificate = await generate([{ name: 'commonName', value: 'localhost' }], {
  algorithm: 'sha256',
  extensions: [
    { name: 'basicConstraints', cA: true },
    { name: 'keyUsage', keyCertSign: true, digitalSignature: true, keyEncipherment: true },
    { name: 'extKeyUsage', serverAuth: true },
    {
      name: 'subjectAltName',
      altNames: [
        { type: 2, value: 'localhost' },
        { type: 7, ip: '127.0.0.1' },
      ],
    },
  ],
});
const trustPath = resolve(out, 'smtp-test-ca.pem');
await writeFile(trustPath, certificate.cert);
const messages = [],
  sockets = new Set();
const providerRequests = [];
let quotaReplies = 0;
const smtp = brevo
  ? createHttpsServer({ key: certificate.private, cert: certificate.cert }, async (req, res) => {
      if (
        req.method !== 'POST' ||
        req.url !== '/brevo/email' ||
        req.headers['api-key'] !== 'fixture-brevo-http-key-only'
      ) {
        res.writeHead(401).end();
        return;
      }
      let content = '';
      for await (const chunk of req) content += chunk;
      const mail = JSON.parse(content);
      providerRequests.push(mail);
      if (!quotaReplies) {
        quotaReplies++;
        res.writeHead(429).end('{}');
        return;
      }
      messages.push(`To: ${mail.to[0].email}\nSubject: ${mail.subject}\n\n${mail.textContent}`);
      res
        .writeHead(201, { 'Content-Type': 'application/json' })
        .end('{"messageId":"isolated-brevo-capture"}');
    })
  : createServer({ key: certificate.private, cert: certificate.cert }, (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.on('error', () => {});
      socket.write('220 isolated SMTP fixture\r\n');
      let buffer = '',
        data = false,
        body = '',
        authenticated = false;
      socket.on('data', (chunk) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\r\n')) >= 0) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (data) {
            if (line === '.') {
              messages.push(body.replace(/=\r\n/g, '').replace(/=3D/g, '='));
              body = '';
              data = false;
              socket.write('250 accepted\r\n');
            } else body += line + '\r\n';
          } else if (line.startsWith('EHLO')) socket.write('250-fixture\r\n250 AUTH PLAIN\r\n');
          else if (line.startsWith('AUTH PLAIN ')) {
            const fields = Buffer.from(line.slice(11), 'base64').toString().split('\0');
            authenticated = fields[1] === 'fixture-user' && fields[2] === 'fixture-password';
            socket.write(authenticated ? '235 authenticated\r\n' : '535 denied\r\n');
          } else if (line.startsWith('MAIL FROM') && !authenticated)
            socket.write('530 authentication required\r\n');
          else if (line === 'DATA') {
            data = true;
            socket.write('354 continue\r\n');
          } else if (line === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('250 ok\r\n');
        }
      });
    });
if (brevo)
  smtp.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
await new Promise((done) => smtp.listen(0, '127.0.0.1', done));
const fixture = await productionFixture({
  port,
  deployment,
  brevoMocks: brevo,
  environment: {
    SMTP_URL: '',
    ...(brevo
      ? {
          SMTP_HOST: '',
          SMTP_USER: '',
          SMTP_PASSWORD: '',
          BREVO_API_KEY: 'fixture-brevo-http-key-only',
          BREVO_TEST_CAPTURE_URL: `https://127.0.0.1:${smtp.address().port}/brevo/email`,
          WEB_ORIGIN: '',
          RENDER_EXTERNAL_URL: `https://syncteam.test:${port}`,
        }
      : {
          SMTP_HOST: 'localhost',
          SMTP_PORT: String(smtp.address().port),
          SMTP_SECURE: '1',
          SMTP_USER: 'fixture-user',
          SMTP_PASSWORD: 'fixture-password',
        }),
    INVITE_FROM: 'SyncTeam <fixture@example.invalid>',
    REQUIRE_EMAIL_VERIFICATION: '1',
    NODE_EXTRA_CA_CERTS: trustPath,
  },
});
process.env.BROWSER_TEST_HOST = fixture.env.BROWSER_TEST_HOST;
process.env.BROWSER_TEST_SPKI = fixture.env.BROWSER_TEST_SPKI;
const browser = await chromium.launch({
    headless: true,
    downloadsPath: resolve('.tmp'),
    args: browserArgs(),
  }),
  context = await browser.newContext(),
  page = await context.newPage(),
  checks = [],
  errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let passed = false;
const button = (name) => page.getByRole('button', { name, exact: true }),
  email = `account-browser-${Date.now()}@example.com`,
  password = 'account browser old password',
  replacement = 'account browser new password';
async function code(after = 0, target = email, kind = 'verification') {
  const pattern = new RegExp(`${kind} code is: (\\d{6})`);
  await expect
    .poll(() => messages.slice(after).some((m) => m.includes(target) && pattern.test(m)), {
      timeout: 30000,
    })
    .toBe(true);
  return messages
    .slice(after)
    .find((m) => m.includes(target) && pattern.test(m))
    .match(pattern)[1];
}
async function signin(value) {
  await page.goto(fixture.origin + '/signin');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(value);
  await button('Sign in').click();
}
try {
  await page.goto(fixture.origin + '/signup');
  await page.getByLabel('Your name').fill('Account browser');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button('Create your account').click();
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  expect((await context.cookies()).filter((c) => c.name === 'refresh')).toHaveLength(0);
  checks.push('Required verification creates no authenticated session');
  const firstCode = await code();
  await page.goto(fixture.origin + '/dashboard');
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await expect(button('Create a new canvas')).toHaveCount(0);
  checks.push('Reload and direct dashboard navigation cannot bypass pending verification');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByLabel('Verification code')).toBeVisible();
  await context.setOffline(false);
  checks.push('Warm offline shell reload retains the visible code-entry form');
  await page.goto(fixture.origin + '/');
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  expect(
    await page.evaluate(
      async () => (await fetch('/api/v1/boards', { credentials: 'include' })).status,
    ),
  ).toBe(401);
  await button('Back to sign in').click();
  await signin(password);
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  expect((await context.cookies()).some((c) => c.name === 'refresh')).toBe(false);
  checks.push('Correct password still requires a code for an unverified account');
  await page.screenshot({ path: resolve(out, 'verification-form.png'), fullPage: true });
  await page.getByLabel('Verification code').fill(firstCode === '000000' ? '111111' : '000000');
  await button('Verify and sign in').click();
  await expect(page.getByRole('alert')).toContainText('incorrect');
  await expect(page.getByRole('button', { name: /Resend code/ })).toBeDisabled();
  const beforeResend = messages.length;
  // The outbox can deliver before this HTTP response arrives. Preserve code
  // entry during that window instead of erasing it on response completion.
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (String(args[0]).endsWith('/api/v1/auth/verification/request')) {
        window.fetch = original;
        await new Promise((done) => {
          window.releaseResendResponse = done;
        });
      }
      return response;
    };
  });
  console.log('Waiting for the real 60-second resend cooldown.');
  await button('Resend code').click({ timeout: 75000 });
  const freshCode = await code(beforeResend);
  await expect(button('Please wait…')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => typeof window.releaseResendResponse))
    .toBe('function');
  await page.getByLabel('Verification code').fill(firstCode);
  await page.evaluate(() => window.releaseResendResponse());
  if (freshCode !== firstCode) {
    await button('Verify and sign in').click();
    await expect(page.getByRole('alert')).toContainText('incorrect');
  }
  checks.push('Wrong codes fail and a real cooldown-protected resend replaces the previous code');
  await page.getByLabel('Verification code').fill(freshCode);
  await button('Verify and sign in').click();
  await expect(button('Create a new canvas')).toBeVisible();
  expect((await context.cookies()).some((c) => c.name === 'refresh')).toBe(true);
  checks.push('Emailed code completes unverified sign-in and opens the dashboard automatically');
  const cookies = await context.cookies();
  expect(cookies.some((c) => c.httpOnly && c.secure && c.sameSite === 'Strict')).toBe(true);
  await page.goto(fixture.origin + '/account');
  await expect(page.getByText('Email verified', { exact: true })).toBeVisible();
  checks.push('Verified account signs in using secure HttpOnly cookies');
  const slowContext = await browser.newContext(),
    slowPage = await slowContext.newPage();
  await slowPage.goto(fixture.origin + '/signin');
  await slowPage.getByLabel('Email address').fill(email);
  await slowPage.getByLabel('Password', { exact: true }).fill(password);
  await slowPage.evaluate(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (...args) => {
      if (String(args[0]).endsWith('/api/v1/auth/login')) {
        window.fetch = original;
        await new Promise((done) => setTimeout(done, 9000));
      }
      return original(...args);
    };
  });
  await slowPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    slowPage.getByRole('button', { name: 'Create a new canvas', exact: true }),
  ).toBeVisible({ timeout: 20000 });
  expect(
    (await slowContext.cookies()).some((c) => c.name === 'refresh' && c.httpOnly && c.secure),
  ).toBe(true);
  await slowContext.close();
  checks.push(
    'Password sign-in survives a nine-second delay before the real authenticated response',
  );
  const sessionContext = await browser.newContext({ storageState: await context.storageState() }),
    sessionPage = await sessionContext.newPage();
  await sessionPage.goto(fixture.origin + '/dashboard');
  await expect(
    sessionPage.getByRole('button', { name: 'Create a new canvas', exact: true }),
  ).toBeVisible();
  await page.goto(fixture.origin + '/forgot-password');
  await page.getByLabel('Email address').fill(email);
  const beforeReset = messages.length;
  await button('Send reset code').click();
  await expect(
    page.getByRole('heading', { name: 'Reset your password', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: resolve(out, 'reset-form.png'), fullPage: true });
  const resetCode = await code(beforeReset, email, 'password reset');
  await page.getByLabel('Verification code').fill(resetCode === '000000' ? '111111' : '000000');
  await page.getByLabel('New password').fill(replacement);
  await button('Reset password and sign in').click();
  await expect(page.getByRole('alert')).toContainText('incorrect');
  await page.getByLabel('Verification code').fill(resetCode);
  await button('Reset password and sign in').click();
  await expect(button('Create a new canvas')).toBeVisible();
  checks.push(
    'Forgot password opens a code box; wrong codes fail and a valid reset signs in automatically',
  );
  await sessionPage.reload();
  await expect(
    sessionPage.getByRole('button', { name: 'Create a new canvas', exact: true }),
  ).toHaveCount(0);
  await sessionContext.close();
  await page.getByRole('button', { name: /^Account menu for / }).click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await signin(password);
  await expect(page.getByRole('alert')).toBeVisible();
  await signin(replacement);
  await expect(button('Create a new canvas')).toBeVisible();
  checks.push('Password recovery revokes old sessions and rejects the old password');
  await page.goto(fixture.origin + '/reset-password?email=' + encodeURIComponent(email));
  await page.getByLabel('Verification code').fill(resetCode);
  await page.getByLabel('New password').fill('attempted replay password');
  await button('Reset password and sign in').click();
  await expect(page.getByRole('alert')).toContainText(/incorrect|expired|used/i);
  checks.push('Password reset proof cannot be replayed');
  const intentContext = await browser.newContext(),
    intentPage = await intentContext.newPage();
  const intentEmail = `create-intent-${Date.now()}@example.com`;
  await intentPage.goto(fixture.origin + '/signup?next=%2Fcreate');
  await intentPage.getByLabel('Your name').fill('Create after code');
  await intentPage.getByLabel('Email address').fill(intentEmail);
  await intentPage.getByLabel('Password', { exact: true }).fill(password);
  await intentPage.getByRole('button', { name: 'Create your account', exact: true }).click();
  await expect(intentPage.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await expect
    .poll(
      () => messages.some((m) => m.includes(intentEmail) && /verification code is: \d{6}/.test(m)),
      { timeout: 30000 },
    )
    .toBe(true);
  const intentCode = messages
    .find((m) => m.includes(intentEmail) && /verification code is: \d{6}/.test(m))
    .match(/verification code is: (\d{6})/)[1];
  await intentPage.getByLabel('Verification code').fill(intentCode);
  await intentPage.getByRole('button', { name: 'Verify and sign in', exact: true }).click();
  await expect(intentPage.locator('.sync-status')).toContainText('All changes synced', {
    timeout: 30000,
  });
  await expect(intentPage).toHaveURL(/\/board\//);
  await intentContext.close();
  checks.push('Verification preserves the requested create-canvas destination');
  const originalContext = await browser.newContext(),
    originalPage = await originalContext.newPage();
  const manualEmail = `manual-code-${Date.now()}@example.com`;
  await originalPage.goto(fixture.origin + '/signup');
  await originalPage.getByLabel('Your name').fill('Manual email code');
  await originalPage.getByLabel('Email address').fill(manualEmail);
  await originalPage.getByLabel('Password', { exact: true }).fill(password);
  await originalPage.getByRole('button', { name: 'Create your account', exact: true }).click();
  await expect(originalPage.getByLabel('Verification code')).toBeVisible();
  const manualCode = await code(0, manualEmail);
  const manualContext = await browser.newContext(),
    manualPage = await manualContext.newPage();
  await manualPage.goto(
    fixture.origin + '/resend-verification?email=' + encodeURIComponent(manualEmail),
  );
  await expect(manualPage.getByLabel('Verification code')).toBeVisible();
  await manualPage.getByRole('button', { name: 'Resend code', exact: true }).click();
  await expect(manualPage).toHaveURL(/\/verify-email/);
  await manualPage.getByLabel('Verification code').fill(manualCode);
  await manualPage.getByLabel('Password', { exact: true }).fill(password);
  await manualPage.getByRole('button', { name: 'Verify and sign in', exact: true }).click();
  await expect(
    manualPage.getByRole('button', { name: 'Create a new canvas', exact: true }),
  ).toBeVisible();
  await manualContext.close();
  await originalContext.close();
  checks.push('Standalone resend page accepts the emailed code and password in another browser');
  if (brevo) {
    expect(quotaReplies).toBe(1);
    expect(providerRequests[0]).toEqual(providerRequests[1]);
    expect(
      providerRequests.every(
        (mail) =>
          mail.sender.email === 'fixture@example.invalid' && typeof mail.textContent === 'string',
      ),
    ).toBe(true);
    checks.push(
      'Brevo HTTPS 429 leaves verification required and the durable outbox retries the same message',
    );
    checks.push('Render-provided HTTPS origin works without WEB_ORIGIN or any SMTP transport');
  }
  expect(errors).toEqual([]);
  passed = true;
  for (const name of checks) console.log(`PASS ${name}`);
} catch (error) {
  errors.push(error.message);
  console.error(error.stack);
  process.exitCode = 1;
  await page.screenshot({ path: resolve(out, 'failure.png') }).catch(() => {});
} finally {
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      {
        passed,
        checks,
        errors,
        deployment,
        scope: `Real browser + ${deployment === 'compact' ? 'one compact production host' : 'two production API replicas'} + ${brevo ? 'isolated HTTPS Brevo receiver and automatic Render origin' : 'secure loopback SMTP'}. No external email provider or OAuth provider account used.`,
      },
      null,
      2,
    ),
  );
  await browser.close();
  await fixture.close();
  for (const s of sockets) s.destroy();
  await new Promise((done) => smtp.close(done));
}
