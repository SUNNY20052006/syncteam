import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const out = resolve('.cache/release-review');
await mkdir(out, { recursive: true });
const report = {
  startedAt: new Date().toISOString(),
  scope:
    'Local compiled HTTPS release review, isolated fixtures. No GitHub push, deployment or external email.',
  suites: [],
};
for (let i = 0; ; i++) {
  const log = await readFile('.cache/release-quality.log', 'utf8').catch(() => '');
  if (log.includes('Client build contains none')) break;
  if (i >= 1200) throw Error('Build did not complete');
  await new Promise((r) => setTimeout(r, 2000));
}
const suites = [
  [
    'legacy-https',
    ['scripts/production-regression.mjs'],
    { PRODUCTION_TEST_DEPLOYMENT: 'compact', PRODUCTION_TEST_ARTIFACTS: resolve(out, 'legacy') },
  ],
  [
    'protocol',
    ['--import', 'tsx', 'scripts/production-verification.mjs'],
    { PRODUCTION_TEST_ARTIFACTS: resolve(out, 'protocol'), TEST_PRODUCTION_LOAD: '1' },
  ],
  ...[
    'preview-fidelity',
    'playful',
    'game-review',
    'editor-polish',
    'round-results',
    'playable-games',
    'doodle-sync',
    'live-comments',
    'compatibility',
    'account',
  ].map((n) => [
    n,
    ['--import', 'tsx', `scripts/browser-${n}.mjs`],
    { PRODUCTION_TEST_DEPLOYMENT: 'compact' },
  ]),
  ['brevo', ['--import', 'tsx', 'scripts/browser-account.mjs', '--brevo'], {}],
  ['image-cleanup', ['--import', 'tsx', 'scripts/browser-image-cleanup.mjs'], {}],
  ['local-startup', ['--test', 'scripts/local-mongo.test.mjs'], {}],
];
for (const [name, args, env] of suites) {
  const start = Date.now();
  console.log('RUN ' + name);
  const chunks = [];
  const code = await new Promise((done) => {
    const p = spawn(process.execPath, args, {
      cwd: resolve('.'),
      env: { ...process.env, ...env },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    p.stdout.on('data', (b) => chunks.push(b));
    p.stderr.on('data', (b) => chunks.push(b));
    p.on('error', (e) => {
      chunks.push(Buffer.from(e.message));
      done(1);
    });
    p.on('exit', done);
  });
  await writeFile(resolve(out, name + '.log'), Buffer.concat(chunks));
  report.suites.push({ name, exitCode: code, durationMs: Date.now() - start });
  report.passed = report.suites.every((s) => s.exitCode === 0);
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  console.log((code === 0 ? 'PASS ' : 'FAIL ') + name);
}
report.finishedAt = new Date().toISOString();
await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
process.exitCode = report.passed ? 0 : 1;
