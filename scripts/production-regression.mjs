import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { productionFixture } from './production-fixture.mjs';

const suites = [
  'followup',
  'p2',
  'smoke',
  'home-invites',
  'home-preview',
  'admin',
  'three-users',
  'p0',
  'p1-canvas',
  'canvas-tools',
  'canvas-layers',
  'dashboard',
  'dashboard-templates',
  'canvas-fixes',
  'canvas-assets',
  'canvas-audit',
  'canvas-edge-audit',
];
const requested = process.argv.slice(2);
if (requested.some((suite) => !suites.includes(suite))) throw new Error('Unknown browser suite');
const failures = [];
const deployment = process.env.PRODUCTION_TEST_DEPLOYMENT ?? 'distributed';
const report = { startedAt: new Date().toISOString(), deployment, suites: [] };
const output = resolve(process.env.PRODUCTION_TEST_ARTIFACTS ?? '.cache/https-regression');
await mkdir(output, { recursive: true });
for (const suite of requested.length ? requested : suites) {
  const started = performance.now();
  console.log(`Running production HTTPS browser suite ${suite}`);
  const fixture = await productionFixture({
    port: Number(process.env.PRODUCTION_TEST_PORT ?? 5443),
    deployment,
  });
  try {
    const code = await new Promise((done) => {
      const child = spawn(process.execPath, [`scripts/browser-${suite}.mjs`], {
        env: { ...fixture.env, BROWSER_ARTIFACTS: resolve(output, suite) },
        stdio: 'inherit',
        windowsHide: true,
      });
      child.once('error', () => done(1));
      child.once('exit', done);
    });
    if (code !== 0) failures.push(suite);
    report.suites.push({ name: suite, exitCode: code, durationMs: performance.now() - started });
  } finally {
    await fixture.close();
    report.passed = !failures.length;
    await writeFile(resolve(output, 'results.json'), JSON.stringify(report, null, 2));
  }
}
console.log(
  failures.length
    ? `Failed HTTPS suites: ${failures.join(', ')}`
    : 'Every requested production HTTPS browser suite passed.',
);
process.exitCode = failures.length ? 1 : 0;
report.finishedAt = new Date().toISOString();
await writeFile(resolve(output, 'results.json'), JSON.stringify(report, null, 2));
