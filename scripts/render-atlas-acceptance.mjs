import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const output = resolve('.cache/render-atlas-acceptance');
await mkdir(output, { recursive: true });
const baseline = resolve('.cache/render-atlas-baseline-dist/index.js');
const hash = async (path) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
const hasBaseline = await access(baseline).then(
  () => true,
  () => false,
);
const runs = [
  ...(hasBaseline ? [{ label: 'before-15m', host: baseline, cache: '0', adaptive: '0' }] : []),
  ...[1, 2, 3].map((n) => ({
    label: `after-15m-${n}`,
    host: resolve('apps/host/dist/index.js'),
    cache: '1',
    adaptive: '1',
  })),
];
const report =
  process.env.RENDER_BENCH_RESUME === '1'
    ? JSON.parse(await readFile(resolve(output, 'results.json'), 'utf8'))
    : {
        startedAt: new Date().toISOString(),
        scope:
          'Sequential local HTTPS before/after; one old trial and three independent new trials; not interleaved, hosted or CPU-cgroup constrained.',
        runs: [],
      };
delete report.finishedAt;
report.completedAll = false;
for (const run of runs) {
  if (report.runs.some((r) => r.label === run.label)) continue;
  const log = createWriteStream(resolve(output, run.label + '.log'));
  const fingerprint = await hash(run.host);
  const code = await new Promise((done, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/render-atlas-latency.mjs'], {
      cwd: resolve('.'),
      windowsHide: true,
      env: {
        ...process.env,
        PROFILE_PRODUCTION_LOAD: '0',
        RENDER_BENCH_LABEL: run.label,
        RENDER_BENCH_SECONDS: '900',
        RENDER_BENCH_SAMPLE_MS: '5000',
        RENDER_BENCH_OPERATIONAL: '1',
        RENDER_BENCH_HOST_ENTRY: run.host,
        RENDER_BENCH_ENV_JSON: JSON.stringify({
          SYNC_VALIDATION_WORKERS: '1',
          SYNC_VALIDATION_CACHE: run.cache,
          SYNC_ADAPTIVE_BATCHING: run.adaptive,
          SYNC_BATCH_DELAY_MS: '250',
          SYNC_BATCH_NORMAL_MS: '100',
        }),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (chunk) => {
      log.write(chunk);
      process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      log.write(chunk);
      process.stderr.write(chunk);
    });
    child.once('error', reject);
    child.once('exit', done);
  });
  log.end();
  const data = JSON.parse(
    await readFile(resolve('.cache', `render-atlas-${run.label}`, 'results.json'), 'utf8'),
  );
  report.runs.push({
    label: run.label,
    exitCode: code,
    hostSha256: fingerprint,
    passed: data.passed,
    latency: data.latency,
    averageCpuCores: data.averageCpuCores,
    peakApplicationRssMiB: data.peakApplicationRssMiB,
    databaseUnitsPerSecond: data.databaseUnitsPerSecond,
    gates: data.gates,
    observations: data.observations.length,
    missing: data.missing,
    operational: data.operational,
  });
  await writeFile(resolve(output, 'results.json'), JSON.stringify(report, null, 2));
  if (code !== 0 && run.label !== 'before-15m') {
    process.exitCode = 1;
    break;
  }
}
report.finishedAt = new Date().toISOString();
report.completedAll = runs.every((run) =>
  report.runs.some((r) => r.label === run.label && (r.passed || run.label === 'before-15m')),
);
await writeFile(resolve(output, 'results.json'), JSON.stringify(report, null, 2));
