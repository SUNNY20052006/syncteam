import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const out = resolve(process.env.FREE_TIER_ARTIFACTS ?? '.cache/free-tier-review');
await mkdir(out, { recursive: true });
const updated = process.env.FREE_TIER_ARCHITECTURE === 'ink';
const inkProfile = updated
  ? {
      SYNC_PREVIEWS: '1',
      SYNC_PREVIEW_AUTH_CACHE: '1',
      SYNC_INK_PREVIEWS: '1',
      SYNC_DURABLE_BATCH_RATE: '2',
    }
  : {};
const cases = [
  ...['ordinary', 'draw-together', 'pass-the-doodle'].map((mode) => ({
    name: mode,
    args: ['--import', 'tsx', 'scripts/doodle-latency.mjs'],
    env: { TEST_HOST_CPU_CORES: '0.1', INK_MODE: mode, INK_ARTIFACTS: resolve(out, mode) },
  })),
  {
    name: 'dense-drawing',
    args: ['--import', 'tsx', 'scripts/doodle-latency.mjs'],
    env: {
      TEST_HOST_CPU_CORES: '0.1',
      INK_MODE: 'draw-together',
      INK_POINTS_PER_STROKE: '120',
      INK_SAMPLE_MS: '50',
      INK_BROWSER_PIPELINE: '1',
      INK_ARTIFACTS: resolve(out, 'dense-drawing'),
    },
  },
  ...(updated
    ? [
        {
          name: 'ordinary-uncapped',
          args: ['--import', 'tsx', 'scripts/doodle-latency.mjs'],
          env: {
            TEST_HOST_CPU_CORES: '',
            INK_MODE: 'ordinary',
            INK_ARTIFACTS: resolve(out, 'ordinary-uncapped'),
          },
        },
        {
          name: 'four-rooms',
          args: ['--import', 'tsx', 'scripts/doodle-latency.mjs'],
          env: {
            TEST_HOST_CPU_CORES: '0.1',
            INK_MODE: 'draw-together',
            INK_ARTIFACTS: resolve(out, 'four-rooms'),
            INK_ROOMS: '4',
            INK_DRAWERS: '4',
            INK_CYCLES: '8',
            INK_OBJECTS: '2000',
            INK_POINTS_PER_STROKE: '120',
            INK_SAMPLE_MS: '50',
            INK_BROWSER_PIPELINE: '1',
            INK_REACTIONS: '1',
          },
        },
      ]
    : []),
  {
    name: 'games',
    args: ['--import', 'tsx', 'scripts/browser-playable-games.mjs'],
    env: { TEST_HOST_CPU_CORES: '0.1', BROWSER_ARTIFACTS: resolve(out, 'games') },
  },
  {
    name: 'slow-drafts',
    args: ['--import', 'tsx', 'scripts/browser-playable-games.mjs'],
    env: {
      TEST_HOST_CPU_CORES: '',
      TEST_PRIVATE_SAVE_DELAY_MS: '700',
      BROWSER_ARTIFACTS: resolve(out, 'slow-drafts'),
    },
  },
  ...['preview-fidelity', 'playful', 'doodle-sync'].map((name) => ({
    name,
    args: ['--import', 'tsx', `scripts/browser-${name}.mjs`],
    env: { TEST_HOST_CPU_CORES: '', BROWSER_ARTIFACTS: resolve(out, name) },
  })),
  ...['capped', 'uncapped'].map((kind) => ({
    name: 'poses-' + kind,
    args: ['--import', 'tsx', 'scripts/render-atlas-latency.mjs'],
    env: {
      TEST_HOST_CPU_CORES: kind === 'capped' ? '0.1' : '',
      RENDER_BENCH_LABEL: (process.env.FREE_TIER_LABEL ?? 'free-final') + '-' + kind,
      RENDER_BENCH_SECONDS: '60',
      RENDER_BENCH_WARMUP_MS: '30000',
      RENDER_BENCH_PREVIEWS: '1',
      RENDER_BENCH_PLAYFUL: '1',
      RENDER_BENCH_ENV_JSON: JSON.stringify({
        SYNC_PREVIEWS: '1',
        SYNC_PREVIEW_AUTH_CACHE: '1',
        SYNC_LATENCY_BATCHING: '1',
        SYNC_CPU_BUDGET: '0.08',
        ...inkProfile,
      }),
    },
  })),
];
const selected = process.argv.slice(2);
if (selected.some((name) => !cases.some((test) => test.name === name)))
  throw Error('Unknown verification case');
const report = {
  startedAt: new Date().toISOString(),
  scope:
    'Local native HTTPS with a Windows Job Object CPU cap for capped cases. No Render/Atlas deployment or external email.',
  cases: [],
};
for (const test of cases.filter((test) => !selected.length || selected.includes(test.name))) {
  console.log('RUN ' + test.name);
  const started = performance.now();
  const chunks = [];
  const exitCode = await new Promise((done) => {
    const p = spawn(process.execPath, test.args, {
      cwd: resolve('.'),
      env: { ...process.env, ...inkProfile, ...test.env },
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
  await writeFile(resolve(out, test.name + '.log'), Buffer.concat(chunks));
  report.cases.push({
    name: test.name,
    exitCode,
    elapsedMs: performance.now() - started,
    capped: test.env.TEST_HOST_CPU_CORES === '0.1',
  });
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  console.log((exitCode === 0 ? 'PASS ' : 'FAIL ') + test.name);
}
report.finishedAt = new Date().toISOString();
report.functionalPassed = report.cases.every((test) => test.exitCode === 0);
await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
process.exitCode = report.functionalPassed ? 0 : 1;
