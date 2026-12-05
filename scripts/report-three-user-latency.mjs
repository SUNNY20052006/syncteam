import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const data = JSON.parse(await readFile('.cache/three-user-latency/results.json', 'utf8'));
assert.equal(
  new Set(data.trials.filter((t) => t.complete).map((t) => t.condition.name)).size,
  3,
  'All three load experiments must finish',
);
assert.ok(data.trials.every((t) => t.complete && !t.cpuProfilingEnabled));
const stats = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const p = (q) => sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)];
  return {
    samples: sorted.length,
    meanMs: sorted.reduce((a, b) => a + b, 0) / sorted.length,
    p50Ms: p(0.5),
    p95Ms: p(0.95),
    p99Ms: p(0.99),
    maxMs: sorted.at(-1),
  };
};
const number = (n) => (n === undefined ? '—' : Math.round(n).toLocaleString('en-US'));
const aggregate = (samples) => ({
  ...stats(samples.map((s) => (s.status === 'rendered' ? s.latencyMs : 20000))),
  missing: samples.filter((s) => s.status !== 'rendered').length,
});
const value = (s, key) =>
  `${s?.missing ? '≥ ' : ''}${number(s?.missing && s?.[key] !== undefined ? Math.floor(s[key]) : s?.[key])}`;
const table = (header, rows) =>
  [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
const conditions = ['light', 'moderate', 'heavy'];
function errorCounts(errors) {
  const counts = {};
  for (const error of errors) counts[error] = (counts[error] ?? 0) + 1;
  return counts;
}
const report = {
  startedAt: data.startedAt,
  finishedAt: data.finishedAt,
  machine: data.machine,
  metric: data.metric,
  limits: data.limits,
  deadlineHandling:
    'summary.all contains completed-before-deadline samples only. summary.allLatencyLowerBound includes deadline misses at a conservative 20000 ms; it is a lower bound when missing is nonzero.',
  summary: data.summary.map((s) => ({
    ...s,
    errors: [...new Set(s.errors)],
    errorCounts: errorCounts(s.errors),
  })),
  conditions: [],
};
for (const name of conditions) {
  const trials = data.trials.filter((t) => t.condition.name === name);
  const samples = trials.flatMap((t) => t.samples);
  report.conditions.push({
    name,
    workload: trials[0].condition,
    observations: samples.length,
    rendered: samples.filter((s) => s.status === 'rendered').length,
    errors: [...new Set(trials.flatMap((t) => t.errors))],
    errorCounts: errorCounts(trials.flatMap((t) => t.errors)),
    person1ToPerson2: aggregate(samples.filter((s) => s.source === 1 && s.receiver === 2)),
    localDraw: stats(
      samples.filter((s) => Number.isFinite(s.sourceDrawMs)).map((s) => s.sourceDrawMs),
    ),
    inputToSocket: stats(
      samples.filter((s) => Number.isFinite(s.inputToSocketMs)).map((s) => s.inputToSocketMs),
    ),
    sendToSocket: stats(
      samples.filter((s) => Number.isFinite(s.socketDeliveryMs)).map((s) => s.socketDeliveryMs),
    ),
    receivedToDraw: stats(
      samples
        .filter((s) => Number.isFinite(s.remoteDrawAfterMessageMs))
        .map((s) => s.remoteDrawAfterMessageMs),
    ),
    trials: trials.map((t) => ({
      trial: t.trial,
      stats: aggregate(t.samples),
      completedRounds: t.completedRounds ?? new Set(t.samples.map((s) => s.round)).size,
      background: t.background,
      graphics: t.graphics,
      clockCalibration: t.clockCalibration,
      finalPixelChecks: t.finalPixels.flat().length,
      frameIntervals: t.frameIntervals,
    })),
  });
}
const summaryTable = table(
  [
    'Server load',
    'Observations',
    'Mean (ms)',
    'Median (ms)',
    'p95 (ms)',
    'p99 (ms)',
    'Slowest (ms)',
    'Missing',
  ],
  data.summary.map((s) => [
    s.condition,
    s.observations,
    value({ ...s.allLatencyLowerBound, missing: s.missing }, 'meanMs'),
    value({ ...s.allLatencyLowerBound, missing: s.missing }, 'p50Ms'),
    value({ ...s.allLatencyLowerBound, missing: s.missing }, 'p95Ms'),
    value({ ...s.allLatencyLowerBound, missing: s.missing }, 'p99Ms'),
    value({ ...s.allLatencyLowerBound, missing: s.missing }, 'maxMs'),
    s.missing,
  ]),
);
const perType = table(
  ['Load', 'Action', 'Observations', 'Mean (ms)', 'p95 (ms)', 'Slowest (ms)', 'Deadline misses'],
  data.summary.flatMap((s) =>
    ['color', 'drawing'].map((kind) => {
      const a = aggregate(
        data.trials
          .filter((t) => t.condition.name === s.condition)
          .flatMap((t) => t.samples)
          .filter((sample) => sample.kind === kind),
      );
      return [
        s.condition,
        kind === 'color' ? 'Recolor existing shape' : 'Draw rectangle',
        a.samples ?? 0,
        value(a, 'meanMs'),
        value(a, 'p95Ms'),
        value(a, 'maxMs'),
        a.missing,
      ];
    }),
  ),
);
const pair = table(
  ['Load', 'Observations', 'Mean (ms)', 'p95 (ms)', 'Slowest (ms)'],
  report.conditions.map((c) => [
    c.name,
    c.person1ToPerson2?.samples ?? 0,
    value(c.person1ToPerson2, 'meanMs'),
    value(c.person1ToPerson2, 'p95Ms'),
    value(c.person1ToPerson2, 'maxMs'),
  ]),
);
const repeat = table(
  [
    'Load',
    'Trial',
    'Mean (ms)',
    'p95 (ms)',
    'Slowest (ms)',
    'Requested background edits/s',
    'Background connections at end',
    'Background ACKs / updates',
  ],
  report.conditions.flatMap((c) =>
    c.trials.map((t) => [
      c.name,
      t.trial,
      value(t.stats, 'meanMs'),
      value(t.stats, 'p95Ms'),
      value(t.stats, 'maxMs'),
      t.background.actualOfferedPerSecond.toFixed(1),
      t.background.connectedAtEnd,
      `${t.background.acknowledgedTotal} / ${t.background.offeredTotal}`,
    ]),
  ),
);
const diagnostic = table(
  [
    'Load',
    'Local draw mean (ms)',
    'Matched socket samples',
    'Input to socket mean (ms)',
    'Send to socket mean (ms)',
    'Receive to draw mean (ms)',
  ],
  report.conditions.map((c) => [
    c.name,
    number(c.localDraw?.meanMs),
    c.inputToSocket?.samples ?? 0,
    number(c.inputToSocket?.meanMs),
    number(c.sendToSocket?.meanMs),
    number(c.receivedToDraw?.meanMs),
  ]),
);
const errors = report.conditions.flatMap((c) =>
  [...new Set(c.errors)].map((message) => `${c.name}: ${message}`),
);
const stability = table(
  [
    'Load',
    'Background connections at start → end',
    'STALE_REVISION rejections',
    'Sent updates without ACK after drain',
    'Suppressed attempts after disconnect',
  ],
  data.trials.map((t) => [
    t.condition.name,
    `${t.condition.users} → ${t.background.connectedAtEnd}`,
    t.errors.filter((e) => e === 'STALE_REVISION').length,
    t.background.offeredTotal - t.background.acknowledgedTotal,
    t.errors.filter((e) => e === 'EDIT_WHILE_CLOSED').length,
  ]),
);
const document = `# Three-person canvas latency report

Measured on November 11, 2026. This report measures the delay from an actual edit in one browser to the corresponding canvas draw in each teammate's browser. It is a separate measurement from the previous durable acknowledgement benchmark.

## Results

${summaryTable}

The mean is the arithmetic average. The median describes the middle observation. The p95 means 95% of measured observations completed within that delay. The slowest number is the maximum observed in this finite test, not a bound on every future session. Percentiles use nearest rank. All displayed times are rounded to milliseconds. A value prefixed with ≥ is a lower bound: a missing observation is assigned only the 20,000 ms deadline, and its true latency can be longer or unknown. A completed-only average would hide these failures, so it is not used in this table. The deadline starts after the UI actions finish, making 20 seconds a conservative lower bound from the input event.

## Traffic definitions

| Scenario | Three-person target canvas | Other users / canvases | Background traffic |
| --- | --- | --- | --- |
| Light | 3 browser editors | 4 users on 1 canvas | 2 edits per second |
| Moderate | 3 browser editors | 100 users on 25 canvases | 25 edits per second |
| Heavy | 3 browser editors | 400 users on 100 canvases | 100 edits per second, plus a simultaneous 400-edit burst at the start of the timed phase |

These are chosen test workloads. There is no deployed traffic history from which to infer a typical production average. Total connected users are 7, 103 and 403 respectively. Other canvases start with 50 shapes. Background traffic consists of position updates over real authenticated WebSocket connections; it does not simulate 400 complete browsers or their cursor traffic.

## Recoloring versus drawing

${perType}

## Person 1 to person 2

The main table combines all six sender/receiver directions among the three browser users. This subset answers the specific person 1 to person 2 example.

${pair}

## Run details and load delivery

${repeat}

${stability}

The moderate and heavy loads did not remain stable at their starting connection counts. The requested edit rate includes attempts after a socket had closed; it is not achieved server throughput. Background protocol clients record errors and do not automatically reconnect. The real browser client does attempt reconnection. The counters show STALE_REVISION rejections and outstanding acknowledgements, not proven database loss. The drain period was up to 120 seconds after stopping new background traffic. The experiment completed; this does not mean the load test passed a responsiveness or reliability target.

The completed light and moderate runs each used 20 rounds, with fresh accounts, databases and browser contexts for each load. An initial heavy run was stopped after repeated 20-second deadline misses. Its partial checkpoint and manual-stop error are retained separately and excluded from this table. A fresh, controlled heavy run used three rounds to capture overload without a prolonged queue buildup. Consequently these are observed test scenarios, not stable population estimates from many independent trials.

In every round all three users recolored their own shape and then each drew a rectangle. Every source action was observed separately in both other browsers. The target canvas grew from 53 to 113 shapes for light/moderate and from 53 to 62 for heavy. The heavy test thus exceeded its render deadlines even with a smaller final canvas. Background rate calculations include the additional heavy-load burst. ACK totals include the five-second background warmup and the measured phase; they exclude the initial state-vector handshake.

## Measurement method

- Production React bundles, two production API processes, two production sync processes, Redis, and an authenticated three-member MongoDB replica set were used behind actual Caddy and Nginx. Browsers connected through TLS at a test hostname, with exact certificate-fingerprint trust and browser-local DNS mapping.
- The start was the source browser's input event for a color change, or its first dragged pointer movement that gives the new rectangle visible dimensions. This includes browser batching, server authorization and persistence, network delivery, document application and canvas drawing.
- The end was Konva's completed scene-draw event, with the expected shape color and geometry in the visible canvas. Final canvas pixels were checked after timing. No canvas readbacks or CPU profiling ran before/during the measured phase. This avoids readback-induced graphics changes and profiler overhead.
- All three reported runs used hardware-accelerated Intel Iris Xe / Direct3D 11 rendering, checked through Chromium's system information. Earlier software-rendering and instrumentation pilots are excluded.
- Browser clocks used performance.timeOrigin plus performance.now on the same machine. Repeated browser-to-driver clock checks, taking the minimum round trip, are retained in the JSON record. This is a canvas-draw measurement; physical monitor refresh and scanout were not measured.

## Delivery and browser diagnostics

${diagnostic}

Socket observations match the binary update payload between a sender and receiver. This diagnostic subset is separate from the complete canvas-draw sample. Send-to-socket includes database work, proxies, transport and the receiving browser's message-queue delay; it must not be labeled pure database or network latency. Local draw includes work in the source browser. Receive-to-draw measures subsequent browser processing and drawing for the matched update.

## Limits and interpretation

All servers, database members, traffic generators and three browsers ran on one Windows computer: ${data.machine.cpu}, ${data.machine.logicalCpus} logical CPUs, ${(data.machine.memoryBytes / 1024 ** 3).toFixed(1)} GiB RAM, Node ${data.machine.node}. They share CPU, graphics and storage resources. The machine was not a dedicated hosted performance lab. These are local HTTPS observations, not measured public Internet performance or a hosting capacity guarantee. Remote network conditions, separate client devices, board size and server hardware can change the results.

Heavy-load maximum is the worst observed in the defined workload. Disconnects, outages, arbitrary overload and poor Internet links have no finite latency guarantee. This run does not establish the PRD's intended sub-150-ms edit-to-remote-render performance.

Recorded errors: ${errors.length ? errors.join('; ') : 'none'}. Missing render observations: ${data.summary.reduce((sum, s) => sum + s.missing, 0)}.

## Reproduction and evidence

Initialize PowerShell with <code>. .\\scripts\\env.ps1</code>, ensure the release builds and workspace production-test tools are present, and run <code>node.exe --import tsx scripts/three-user-latency.mjs</code>. On Windows the benchmark requires a working D3D11 hardware canvas. Then run <code>node.exe scripts/report-three-user-latency.mjs</code>.

The compact record is [three-user-latency-results.json](three-user-latency-results.json). All samples, packet traces, frame intervals and clock checks remain in <code>.cache/three-user-latency/results.json</code>. The log is <code>.cache/three-user-latency-final.log</code>. Tools, test profiles, databases and temporary outputs remain inside <code>D:\\SyncTeam</code>. Application behavior was not changed for this measurement.
`;
await writeFile('docs/three-user-latency-results.json', JSON.stringify(report, null, 2));
await writeFile('docs/three-user-latency.md', document);
console.log(summaryTable);
