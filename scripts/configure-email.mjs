import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
const file = '.env',
  original = await readFile(file, 'utf8'),
  env = dotenv.parse(original);
if (process.argv.includes('--sender')) {
  console.log(env.SMTP_USER ?? '');
  process.exit(0);
}
if (process.argv.includes('--verify')) {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT ?? 465),
    secure: env.SMTP_SECURE !== '0',
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
    requireTLS: true,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    connectionTimeout: 10000,
    socketTimeout: 10000,
  });
  try {
    await transport.verify();
    console.log('SMTP connection and account authorization passed. No email was sent.');
  } catch {
    console.error(
      'SMTP authentication failed. Check account authorization and the locally saved app password.',
    );
    process.exitCode = 1;
  } finally {
    transport.close();
  }
} else {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  let parsed;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error('Invalid email setup input.');
  }
  const { sender, password } = parsed,
    clean = String(password ?? '').replace(/\s/g, '');
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(sender ?? '') || !/^[a-z0-9]{16}$/i.test(clean))
    throw new Error('Enter a sender address and a 16-character Gmail app password.');
  const values = {
    SMTP_URL: '',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '465',
    SMTP_SECURE: '1',
    SMTP_USER: sender,
    SMTP_PASSWORD: clean,
    INVITE_FROM: `SyncTeam <${sender}>`,
    REQUIRE_EMAIL_VERIFICATION: '1',
  };
  let content = original;
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`,
      pattern = new RegExp('^' + key + '=.*$', 'm');
    content = pattern.test(content)
      ? content.replace(pattern, () => line)
      : content.trimEnd() + '\n' + line + '\n';
  }
  await writeFile(file, content, { mode: 0o600 });
  if (process.platform === 'win32') {
    const owner = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
    if (
      spawnSync('icacls', [file, '/inheritance:r', '/grant:r', `${owner}:(F)`], {
        windowsHide: true,
        stdio: 'ignore',
      }).status !== 0
    )
      throw new Error('Restrict .env access to your Windows account before using it.');
  }
  console.log(
    'Saved private Gmail SMTP settings with required email verification. No credential was printed.',
  );
}
