import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const read = async (label) =>
  JSON.parse(await readFile(resolve('.cache', `render-atlas-${label}`, 'results.json'), 'utf8'));
const baseline = await read('before-15m').catch((error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
const after = [];
for (const label of ['after-15m-1', 'after-15m-2', 'after-15m-3']) after.push(await read(label));
const records = baseline ? [baseline, ...after] : after;
const manifest = await readFile(resolve('.cache/render-atlas-acceptance/results.json'), 'utf8')
  .then(JSON.parse)
  .catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
const optional = async (path) =>
  readFile(resolve(path), 'utf8')
    .then(JSON.parse)
    .catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
const mixed = await optional('.cache/free-tier-render-atlas-functional/browser/results.json');
const densePen = await optional('.cache/free-tier-render-atlas-dense-pen/browser/results.json');
const resources = await optional('.cache/free-tier-render-atlas-functional/results.json');
const account = await optional('.cache/render-atlas-account-browser/results.json');
const fixedDefault = await optional('.cache/render-atlas-default-profile/results.json');
const browserSummary = (data) =>
  data && {
    passed: data.passed,
    checks: data.results,
    offeredInput: data.offeredInput,
    curvedPen: data.curvedPen ?? false,
    finalObjectCount: data.finalObjectCount,
    finalPenPoints: data.finalPenPoints,
    finalJsonBytes: data.finalJsonBytes,
    finalStateHashes: data.finalStateHashes,
    errors: data.errors,
  };
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const p = (q) => sorted[Math.ceil(q * sorted.length) - 1];
  return {
    observations: sorted.length,
    meanMs: sorted.reduce((n, v) => n + v, 0) / sorted.length,
    p50Ms: p(0.5),
    p95Ms: p(0.95),
    p99Ms: p(0.99),
    maxMs: sorted.at(-1),
  };
};
const values = after.flatMap((r) => r.observations.map((o) => o.latencyMs));
const combined = stats(values),
  before = baseline ? stats(baseline.observations.map((o) => o.latencyMs)) : null;
// Resample five-second blocks within each trial. Adjacent receiver samples
// share commits, so treating all receiver timings as independent is unsuitable.
let seed = 20261127;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const blocks = after.map((r) => {
  const map = new Map();
  for (const o of r.observations) {
    const id = Math.floor(o.ordinal / 30);
    const block = map.get(id) ?? [];
    block.push(o.latencyMs);
    map.set(id, block);
  }
  return [...map.values()];
});
const bootstrap = [];
for (let iteration = 0; iteration < 300; iteration++) {
  const sample = [];
  for (const trial of blocks)
    for (let i = 0; i < trial.length; i++)
      sample.push(...trial[Math.floor(random() * trial.length)]);
  bootstrap.push(stats(sample));
}
const interval = (name) => {
  const sorted = bootstrap.map((s) => s[name]).sort((a, b) => a - b);
  return {
    lowerMs: sorted[Math.floor(sorted.length * 0.025)],
    upperMs: sorted[Math.ceil(sorted.length * 0.975) - 1],
  };
};
const report = {
  recordedAt: new Date().toISOString(),
  scope: after[0].scope,
  machine: after[0].machine,
  comparison:
    'Preserved earlier baseline followed by three independent new 15-minute trials. Same local machine and workload; different run times/dates, not interleaved, hosted or CPU-cgroup constrained. Baseline collection stopped before durable replay after its missing-observation failure; its synthetic 20-second timeout penalties are not measured maximum latencies.',
  workload: {
    editors: 3,
    objects: 200,
    aggregateNativePositionEditsPerSecond: 6,
    secondsPerTrial: 900,
    metricsSampleIntervalMs: 5000,
    operational:
      'Password login and encrypted reset-email outbox during editing; HTTPS provider response mocked, no external email.',
  },
  before,
  after: combined,
  p95ImprovementPercent: before ? ((before.p95Ms - combined.p95Ms) / before.p95Ms) * 100 : null,
  uncertainty: {
    method:
      '300 deterministic five-second block bootstrap resamples within trials; approximate 95% percentile intervals, conditional on this local workload. Does not estimate public Internet/host variability.',
    p95: interval('p95Ms'),
    p99: interval('p99Ms'),
    maximumPairClockErrorBoundMs: Math.max(
      ...after.map((r) => 2 * ((r.clockUncertaintyMs ?? 0) + (r.maximumClockDriftMs ?? 0))),
    ),
  },
  trials: records.map((r) => ({
    label: r.label,
    hostEntrySha256: manifest?.runs.find((run) => run.label === r.label)?.hostSha256,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    passed: r.passed,
    offered: r.offered,
    planned: r.planned,
    observations: r.observations.length,
    missing: r.missing,
    latency: r.latency,
    averageCpuCores: r.averageCpuCores,
    peakApplicationRssMiB: r.peakApplicationRssMiB,
    databaseUnitsPerSecond: r.databaseUnitsPerSecond,
    maximumGeneratorLatenessMs: r.maximumGeneratorLatenessMs,
    offeringElapsedMs: r.offeringElapsedMs,
    encodedDocumentBytes: r.encodedDocumentBytes,
    operational: r.operational,
    transports: r.transports,
    gates: r.gates,
    durableReplayAndRestart: r.durableReplayAndRestart,
    stageTotals: r.stageTotals,
    source: `.cache/render-atlas-${r.label}/results.json`,
  })),
  gates: {
    localSubsecond: after.every((r) => r.passed && r.missing === 0 && r.latency.p95Ms < 1000),
    engineeringTarget: after.every((r) => r.latency.p95Ms < 900),
    sustained:
      after.every((r) => r.durationSeconds >= 900 && r.offered === 5400) && values.length >= 10000,
    cpu: after.every((r) => r.averageCpuCores <= 0.08),
    memory: after.every((r) => r.peakApplicationRssMiB < 300),
    databaseDiagnostic: after.every((r) => r.databaseUnitsPerSecond < 65),
    durable: after.every((r) => r.durableReplayAndRestart),
    hosted: false,
  },
  additionalChecks: {
    fixedDefaultLatency: fixedDefault && {
      passed: fixedDefault.passed,
      durationSeconds: fixedDefault.durationSeconds,
      configuration: fixedDefault.configuration,
      offered: fixedDefault.offered,
      observations: fixedDefault.observations.length,
      missing: fixedDefault.missing,
      latency: fixedDefault.latency,
      durableReplayAndRestart: fixedDefault.durableReplayAndRestart,
      source: '.cache/render-atlas-default-profile/results.json',
    },
    mixedEditing: browserSummary(mixed),
    denseCurvedPen: browserSummary(densePen),
    imageAndReconnect: resources && {
      passed: resources.passed,
      checks: resources.checks,
      image: resources.imageStress,
      reconnectedAfterRestart: resources.reconnectedAfterRestart,
      peakApplicationRssMiB: resources.peakApplicationRssMiB,
      protocol: resources.phases.map((phase) => ({
        offered: phase.offered,
        acknowledged: phase.acknowledged,
        pendingImmediatelyAfterOffering: phase.pendingAtEnd,
        allAcknowledgedAfterDrain: phase.offered === phase.acknowledged,
      })),
      errors: resources.errors,
    },
    requiredVerificationAccount: account,
  },
  limitations: [
    'No deployment performed. Render CPU quota, Atlas version/latency/throttling, Internet RTT and real HTTPS-email delivery remain unmeasured.',
    'Warm small-board acceptance is separate from sleep/cold start, failover, large catch-up, the historical heavy workload and large-board rendering.',
    'Bootstrap intervals and sampled RSS are measurements of this experiment, not worst-case guarantees.',
  ],
};
await writeFile('docs/render-atlas-results.json', JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    {
      before: report.before,
      after: report.after,
      uncertainty: report.uncertainty,
      gates: report.gates,
    },
    null,
    2,
  ),
);
