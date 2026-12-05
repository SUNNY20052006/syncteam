import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const before = JSON.parse(await readFile('docs/three-user-latency-results.json', 'utf8'));
const after = JSON.parse(await readFile('.cache/redesign-after/results.json', 'utf8'));
assert.equal(after.trials.length, 9, 'Require all three independent runs per traffic level');
assert.ok(
  after.trials.every((t) => t.complete),
  'Do not omit incomplete measured runs',
);
const names = ['light', 'moderate', 'heavy'];
const stats = (values) => {
  const a = [...values].sort((x, y) => x - y);
  return {
    n: a.length,
    meanMs: a.reduce((x, y) => x + y, 0) / a.length,
    p50Ms: a[Math.ceil(a.length * 0.5) - 1],
    p95Ms: a[Math.ceil(a.length * 0.95) - 1],
    p99Ms: a[Math.ceil(a.length * 0.99) - 1],
    maxMs: a.at(-1),
  };
};
const n = (x) => Math.round(x).toLocaleString('en-US');
const table = (head, rows) =>
  [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
const metric = (text, name, stage) =>
  Number(text.match(new RegExp(`^${name}\\{stage="${stage}"\\} ([0-9.eE+-]+)$`, 'm'))?.[1] ?? 0);
const report = {
  date: '2026-11-12',
  beforeSource: 'November 11 report, preserved before edits',
  machine: after.machine,
  conditions: [],
};
for (const name of names) {
  const trials = after.trials.filter((t) => t.condition.name === name);
  const observations = trials.flatMap((t) => t.samples);
  const good = observations.filter((s) => s.status === 'rendered');
  const prior = before.summary.find((s) => s.condition === name);
  const current = stats(observations.map((s) => (s.status === 'rendered' ? s.latencyMs : 20000)));
  const stages = {};
  for (const stage of [
    'queue',
    'authorization',
    'encoding',
    'validation',
    'commit',
    'fanout',
    'database_pool_wait',
  ]) {
    let sum = 0,
      count = 0;
    for (const t of trials)
      for (const end of t.metricsAfter.filter((m) => m.service.startsWith('sync'))) {
        const start = t.metricsBefore.find((m) => m.service === end.service).text;
        sum +=
          metric(end.text, 'syncteam_stage_seconds_sum', stage) -
          metric(start, 'syncteam_stage_seconds_sum', stage);
        count +=
          metric(end.text, 'syncteam_stage_seconds_count', stage) -
          metric(start, 'syncteam_stage_seconds_count', stage);
      }
    stages[stage] = { samples: count, meanMs: count ? (sum / count) * 1000 : null };
  }
  const directions = [...new Set(observations.map((s) => `${s.source} → ${s.receiver}`))]
    .sort()
    .map((direction) => ({
      direction,
      ...stats(
        observations
          .filter((s) => `${s.source} → ${s.receiver}` === direction)
          .map((s) => (s.status === 'rendered' ? s.latencyMs : 20000)),
      ),
    }));
  report.conditions.push({
    name,
    before: prior.allLatencyLowerBound ?? prior.all,
    beforeMissing: prior.missing,
    after: current,
    missing: observations.length - good.length,
    directions,
    perTrial: trials.map((t) => ({
      trial: t.trial,
      stats: stats(t.samples.map((s) => (s.status === 'rendered' ? s.latencyMs : 20000))),
      missing: t.samples.filter((s) => s.status !== 'rendered').length,
      errors: [...new Set(t.errors)],
      background: t.background,
      hardwareCanvas: t.graphics.featureStatus['2d_canvas'],
      clockCalibration: t.clockCalibration,
      noDrops:
        t.errors.length === 0 &&
        t.samples.every((s) => s.status === 'rendered') &&
        t.background.connectedAtEnd === t.condition.users &&
        t.background.offeredTotal === t.background.acknowledgedTotal &&
        t.background.convergedBoards === t.condition.boards,
    })),
    stages,
    changePercent: prior.missing ? null : (1 - current.meanMs / prior.all.meanMs) * 100,
  });
}
const comparison = table(
  [
    'Load',
    'Previous mean (ms)',
    'New mean (ms)',
    'Previous p95 (ms)',
    'New p95 (ms)',
    'Observed change',
  ],
  report.conditions.map((c) => [
    c.name,
    `${c.beforeMissing ? '≥ ' : ''}${n(c.before.meanMs)}`,
    `${c.missing ? '≥ ' : ''}${n(c.after.meanMs)}`,
    `${c.beforeMissing ? '≥ ' : ''}${n(c.before.p95Ms)}`,
    `${c.missing ? '≥ ' : ''}${n(c.after.p95Ms)}`,
    c.changePercent === null
      ? 'Previous result censored'
      : `${Math.abs(c.changePercent).toFixed(1)}% ${c.changePercent >= 0 ? 'lower' : 'higher'}`,
  ]),
);
const runs = table(
  [
    'Load',
    'Trial',
    'Observations',
    'Mean (ms)',
    'p95 (ms)',
    'Maximum (ms)',
    'Missing',
    'Background connected',
    'ACKed / sent',
    'Converged boards',
    'No rejections or drops',
  ],
  report.conditions.flatMap((c) =>
    c.perTrial.map((t) => [
      c.name,
      t.trial,
      t.stats.n,
      n(t.stats.meanMs),
      n(t.stats.p95Ms),
      n(t.stats.maxMs),
      t.missing,
      `${t.background.connectedAtEnd} / ${c.name === 'heavy' ? 400 : c.name === 'moderate' ? 100 : 4}`,
      `${t.background.acknowledgedTotal} / ${t.background.offeredTotal}`,
      t.background.convergedBoards,
      t.noDrops ? 'yes' : 'NO',
    ]),
  ),
);
const components = table(
  [
    'Load',
    'Queue mean (ms)',
    'Authorization mean (ms)',
    'Validation mean (ms)',
    'Commit mean (ms)',
    'Fanout mean (ms)',
    'Pool checkout wait mean (ms)',
  ],
  report.conditions.map((c) => [
    c.name,
    ...['queue', 'authorization', 'validation', 'commit', 'fanout', 'database_pool_wait'].map(
      (s) => (c.stages[s].meanMs === null ? 'unavailable' : c.stages[s].meanMs.toFixed(2)),
    ),
  ]),
);
const offered = table(
  [
    'Load',
    'Trial',
    'Timed phase (s)',
    'Steady edits sent',
    'Burst edits sent',
    'Total sent/s',
    'Largest generator lateness (ms)',
    'Pending at phase end',
  ],
  report.conditions.flatMap((c) =>
    c.perTrial.map((t) => [
      c.name,
      t.trial,
      t.background.measurementSeconds.toFixed(1),
      t.background.steadyOffered,
      t.background.burstOffered,
      t.background.actualOfferedPerSecond.toFixed(2),
      t.background.maximumGeneratorLatenessMs,
      t.background.pendingAtEnd,
    ]),
  ),
);
const directions = table(
  ['Load', 'Sender → receiver', 'Observations', 'Mean (ms)', 'p95 (ms)'],
  report.conditions.flatMap((c) =>
    c.directions.map((d) => [c.name, d.direction, d.n, n(d.meanMs), n(d.p95Ms)]),
  ),
);
const healthy = report.conditions.every((c) => c.perTrial.every((t) => t.noDrops));
report.shortRunTargetMet =
  healthy &&
  report.conditions
    .find((c) => c.name === 'heavy')
    .perTrial.every((t) => t.stats.meanMs < 700 && t.stats.p95Ms < 1000);
report.formalAcceptanceEstablished = false;
await writeFile('docs/redesign-results.json', JSON.stringify(report, null, 2));
await writeFile(
  'docs/redesign-report.md',
  `# Coordinator redesign implementation and latency report

November 12, 2026. The initial coordinator rollout is implemented and tested. The original PRD and the design's later rollout gates remain intact.

## Measured comparison

${comparison}

These are source-input-to-remote-Konva-scene-draw measurements from three browser editors, combined over all six sender/receiver directions. The earlier heavy mean and p95 are conservative lower bounds because 16 of 36 receiving observations missed their deadline. Its exact improvement percentage cannot be established. Missing observations in any new run are also counted conservatively at 20 seconds rather than excluded.

## Independent new runs

${runs}

The new experiment used three independent fresh fixtures per traffic level, with 20 complete foreground rounds per run. Three foreground editors used real Chromium browser contexts; background traffic used authenticated WebSocket/Yjs protocol clients. Light adds four editors on one board offering two edits per second. Moderate adds 100 editors on 25 boards offering 25 edits per second. Heavy adds 400 editors on 100 boards offering 100 edits per second, with a simultaneous 400-edit burst every five rounds. Background boards start with 50 shapes. The measured canvas grows from 53 to 113 objects. The previous heavy case stopped at three rounds and 53–62 shapes after overload; the new heavy runs exercise a longer, stronger workload. Counts and per-trial distributions above must be considered alongside pooled averages.

${offered}

Total sent/s includes the bursts. The generator catches up delayed schedules rather than reducing its requested rate, but nonzero schedule lateness remains a limitation. Pending-at-phase-end counts are recorded before the separate drain; all ACK totals and convergence checks above are after that drain. No-rejection/no-disconnect checks alone do not establish a sustained capacity pass.

### Receiving directions

${directions}

Same-host resources and request paths were retained: Windows, portable Node ${after.machine.node}, ${after.machine.cpu}, two API processes, two sync processes, authenticated three-member MongoDB, Redis, actual Caddy/Nginx HTTPS, and hardware-accelerated Intel D3D11 Chromium. All services, generators and browsers share this workstation. No cloud resources, Docker or domain were provisioned.

An unchanged-build rerun before rebuilding measured light mean 1,233 ms / p95 3,109 ms and moderate mean 5,358 ms / p95 10,099 ms. Its heavy fixture failed during service startup before timed edits and is not treated as a latency result. This variation underscores the shared-workstation limitation. The comparison table uses the user's original reported baseline rather than selecting the slower rerun. Startup readiness allowance was increased from 30 to 120 seconds; the 20-second render deadline was unchanged. Fixture seeding moved before owner admission so the measurement does not bypass ownership fences. Measured foreground actions, browser clocks, rendering boundary, and final pixel checks stayed the same.

## What changed

- One MongoDB-fenced coordinator owns each canvas. Claims and renewals use database time; a conservative monotonic serving deadline also gates outgoing messages. Private worker discovery and hashing distribute unclaimed boards, while active boards retain their owner. A non-owner ingress tunnels the original authenticated WebSocket upgrade. Tickets remain single-use and internal endpoints are hidden from public board APIs.
- Already queued Yjs V2 updates coalesce into bounded durable batches. One sequence records the complete merged batch and bounded original source/message metadata. Each accepted source receives its original ACK only after majority/journaled commit. Invalid contributors are isolated in staged documents; valid peers can still commit. Repairs and compaction obey the ownership fence.
- Per-board serialization combines with bounded FIFO scheduling across boards: 16 interactive commits, two recovery slots, and one maintenance lane per worker. Presence no longer waits behind document commits. Redis notifications do not block the next foreground batch. Owned delivery uses direct WebSocket pushes rather than another writer's journal replay.
- Full validation remains enabled. Writer and recipient authorization still consult MongoDB; no TTL permission cache was introduced. Expired editor authority, revision conflicts and owner fencing are separate rejection causes.
- Browser presentation objects are cached by Yjs object changes, so presence/status events do not rebuild the entire document view. Ordinary rectangles no longer use sticky-note shadow rendering. Shared Y.Text, local undo and IndexedDB recovery remain unchanged.
- New stage histograms cover queue, authorization, encoding, validation, commit, fanout and database pool wait. Optional sampled traces use trusted client/message IDs and omit document content and tokens. Restores clear old serving/editor/compactor leases.

## Server component diagnostics

${components}

These are means from new server histogram deltas over each measured phase, including the background workload. They are not foreground-only timings and do not add up to the browser latency. Pool wait is per checkout rather than per batch. Binary-payload matching from the old diagnostic subset does not cover merged updates, so it is not used as the complete new delivery metric.

## Correctness checks

- Typecheck, lint, all 66 automated tests across eight files, and API/sync/web production builds passed. New tests cover competing ownership claims, worker distribution, alternate/stale writer rejection, mixed-sender journal metadata, invalid contributor isolation, recovery, expired serving authority, catch-up memory accounting while presence proceeds independently, and fenced service when new coordinator migrations are disabled.
- All 116 HTTPS browser scenarios across 12 suites passed, including Y.Text concurrent edits, local undo, offline reload/merge, permission changes, guest read-only access, thumbnails/images, routed edges, imports/exports and checkpoint restore.
- Eight backend HTTPS scenarios passed, including Redis interruption, an actual killed coordinator and durable recovery, malformed updates and memory bounds, cross-API logout, shared rate limits, and encrypted backup/restore with cleared transport leases.

After the timed comparison, final review found that independent presence could prematurely release a completed binary catch-up message's memory reservation while its commit was pending. A new blocked-commit regression failed before the fix and passed afterward. Cleanup now stays with the binary handler that owns the reservation. P2, the three-user suite and the eight backend HTTPS scenarios were repeated after that guard. A later comparison-gate correction lets already-owned canvases continue fenced service when new migrations are disabled; a dedicated coordinator test and the full check cover that final change. The latency table predates these two narrow corrections; neither changes the measured normal small-edit path with coordinator mode enabled. The 116-scenario sweep preceded the final guards.

One final-check attempt stopped during production-test replica-set index initialization with MongoWriteConcernError: operation was interrupted, before its five scenarios ran. Its log is preserved in .cache/redesign-final-check-interrupted-index.log. The unit fixture now uses the same 10-second election timeout as the existing production HTTPS fixture, and the complete check passed after rerunning. This setup failure is separate from the timed latency trials.

## Acceptance and remaining work

No-rejection/no-disconnect short-run workload criterion: ${healthy ? 'met' : 'NOT MET'}. Heavy short-run objective of mean below 700 ms and p95 below 1,000 ms in every trial: ${report.shortRunTargetMet ? 'met' : 'NOT MET'}.

The heavy trials varied substantially: two had sub-700-ms means, but every heavy trial exceeded the one-second p95 objective, and the first had a multi-second mean. Server histograms show substantial queue age and elevated commit/recipient-check costs under heavy traffic. Their different populations do not establish a complete causal breakdown of the foreground delay. The next gated work is to reduce repeated authorization work with durable revocation barriers, then repeat the provisioned capacity experiment; CPU isolation and incremental validation still require their correctness evidence. The improvement includes browser rendering changes, so it cannot be attributed solely to the backend coordinator.

Formal performance acceptance is not established. The design requires at least three ten-minute sustained runs per load and a separate provisioned experiment with browser/generator resources separated from the backend. These were shorter local comparisons. Public Internet latency, hosting limits and separate physical failure domains remain unmeasured.

Incremental validation, CPU worker isolation for very large staged documents, ordered durable authorization/revocation barriers, permission caching, autoscaling, and 100-editor admission remain later gated work. Full validation and authoritative database checks are retained. Configured Redis still needs to connect at worker startup; already running owned canvases continue during Redis interruption. The four-editor limit is unchanged. A 30-second ownership lease means fault recovery can take much longer than healthy edits.

Rollout requires all writers to understand fences or to be stopped before migrating boards. Roll back only to a compatible fenced binary. SYNC_COORDINATOR=0 creates an unowned comparison cohort; already-owned boards continue routing through fenced ownership. SYNC_BATCHING=0 selects one-message batches. Keep private advertised worker addresses reachable only inside the service network.

## Evidence

The compact record is [redesign-results.json](redesign-results.json). Complete new samples, replica convergence checks, timing histograms and clock checks are in .cache/redesign-after/results.json. Original evidence remains in .cache/redesign-baseline/original-results.json and the November 11 report. The fresh baseline rerun is in .cache/redesign-baseline/rerun. Browser and correctness logs are .cache/redesign-browser-a.log, .cache/redesign-browser-b.log, .cache/redesign-final-check.log, .cache/redesign-final-production.log and .cache/redesign-final-browser.log. The reservation regression's before/after logs are .cache/redesign-reservation-before.log and .cache/redesign-reservation-after.log. All files, profiles, tools, data and temporary output remain inside D:\\SyncTeam.
`,
);
console.log(comparison);
console.log('Short-run target met:', report.shortRunTargetMet);
