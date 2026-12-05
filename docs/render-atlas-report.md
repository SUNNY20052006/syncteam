# Render + Atlas architecture implementation and local acceptance

November 28, 2026. **Implemented locally; no deployment performed.** The warm three-editor latency target passed. The free-host CPU budget did not pass, so adaptive batching remains opt-in and hosted capacity remains unverified.

## Measured latency

Three independent 15-minute trials used three authenticated Chromium sessions on one canvas, 200 ordinary shapes and six aggregate native position edits per second. Each edit was timed from the source pointer event to the receiving Konva scene draw, including browser flow-control wait. Both other editors were observed: **16,200 native edits and 32,400 receiving draws** across the new trials.

| Run                            | Receiving observations | Missing draws |          p95 |          p99 | Average application CPU | Peak sampled application RSS |
| ------------------------------ | ---------------------: | ------------: | -----------: | -----------: | ----------------------: | ---------------------------: |
| Preserved baseline, 15 minutes |                 10,800 |            23 |     456.3 ms |     765.9 ms |             0.213 cores |                    188.7 MiB |
| New trial 1, 15 minutes        |                 10,800 |             0 |     426.4 ms |     449.5 ms |             0.154 cores |                    173.1 MiB |
| New trial 2, 15 minutes        |                 10,800 |             0 |     429.5 ms |     449.0 ms |             0.160 cores |                    177.7 MiB |
| New trial 3, 15 minutes        |                 10,800 |             0 |     429.7 ms |     451.2 ms |             0.156 cores |                    177.2 MiB |
| New combined                   |                 32,400 |             0 | **428.6 ms** | **449.9 ms** |                       — |                            — |

The observed p95 improvement is **6.1%**; p99 improved about **41.3%**. New mean latency was **303.8 ms**, median **302.9 ms**, and the largest observed latency **648.7 ms**. All new observations were below one second. This is a measured maximum for this experiment, not a worst-case guarantee. The baseline already had subsecond p95, but failed completeness and reconnected around token expiry.

Every new trial completed all 5,400 scheduled inputs at approximately six per second, acknowledged 1,800 edit messages per editor, and retained a maximum of one in-flight edit message per connection. Each editor renewed its session in place once, with zero reconnects during the measured phase. Final canvas state matched durable replay and survived a hard host restart in all three trials. Each trial also completed 12 background password-login/reset-email-outbox checks; the HTTPS email provider response was mocked, and no external email was sent.

The approximate within-experiment 95% bootstrap intervals are **427.3–429.7 ms for p95** and **448.9–451.2 ms for p99**. Clock calibration contributes a separate conservative pairwise bound of **5.43 ms**. These intervals use 300 resamples of five-second blocks within trials; they do not estimate Internet, provider or cross-machine variability.

## What changed

- The single validation worker retains a staged Y.Doc keyed by board, owner epoch, committed sequence, worker generation and batch ID. It promotes a candidate only after the exact durable commit. Unknown outcomes reconcile with MongoDB; crashes, stale replies and rejected candidates invalidate staging. Invalid combined input falls back to stateless contributor/dependency isolation. Full global/document-size validation remains.
- Repeated coordinator-state serialization and worker reconstruction are avoided on ordinary batches. This does not remove the full encoding used by document-size validation.
- Cache admission uses four entries, conservative decoded-state estimates and process RSS. Prepared candidates remain pinned; idle entries can be evicted. A 300 MiB soft guard refuses additional joins/recovery under memory pressure while allowing admitted editors to finish work.
- The optional adaptive controller starts at 100 ms and backs off to 250 ms using CPU, database traffic, queue age and event-loop lag. Deadlines start with the first queued message and include time spent behind a prior commit. Pressure hysteresis prevents rapid oscillation.
- Nonessential checkpoints defer during editing, with bounded age and journal growth. Security, owner/editor lease renewal and fenced transactional compaction remain enforced.
- Bcrypt cost 12 runs in one bounded password worker, protecting the canvas event loop during sign-in. JWT renewal uses fresh one-use, same-account/session/board tickets on the existing socket. Expiry and revocation remain enforced.

Local undo origins, Y.Text editing, IndexedDB recovery, fresh writer/recipient authorization and majority/journaled persistence before ACK are preserved. No journal migration or sequence-cutoff pruning was introduced.

## Resource gates and limits

The new trials averaged **0.154–0.160 application CPU cores**, above the architecture's **0.08-core** budget. They stayed below the 300 MiB RSS soft ceiling and used **38.84–38.85 database command-units/second**, below the diagnostic threshold of 65. Command units are application diagnostics, not Atlas's throttle accounting. CPU/RSS include host worker threads and exclude MongoDB, browsers, the TLS proxy and the generator. RSS was sampled every five seconds during steady trials; it is not a hard memory bound.

Consequently, `SYNC_ADAPTIVE_BATCHING` remains **0 by default** in the compact profile. The tested experimental policy (`1`) backed off toward 250 ms under measured CPU pressure. Retained validation is enabled by default; `SYNC_VALIDATION_CACHE=0` provides stateless rollback. Cache mode requires one validation worker. Gracefully restart to change these settings; MongoDB remains authoritative and unacknowledged local edits retain their normal recovery path.

These were local production-mode HTTPS tests with authenticated MongoDB 7.0.24 replica sets. They did not impose a provider CPU quota, contact Atlas or deploy to Render. The preserved baseline was recorded earlier; runs were sequential rather than interleaved and cannot establish a tightly controlled causal comparison. Its missing draws retain synthetic 20-second failed-observation penalties, which are not measured maximum latencies. Baseline completeness failed before its durable restart check; that failure is preserved. Its old transport probe also aggregated in-flight messages across reconnect generations, so its value of two is not evidence of two messages in flight on one connection.

Public Internet latency, actual Atlas compatibility/throttling, free-host CPU capacity, cold starts, sleep/resume, large boards and the historical heavy-load target remain open. A local subsecond result does not certify these workloads or hosted performance.

## Validation and reproduction

`npm run check` passed **123 tests in 15 files**, typecheck, lint, all builds and the client secret scan. Coverage includes staged validation, differential hostile inputs, stale/crashed workers, unknown commit outcomes, fenced compaction, revocation, expiry, ticket replay/cross-account/cross-board rejection, memory-pressure admission and bounded password hashing. The expanded multi-node correctness fixture permits more cached test rooms; compact-profile capacity is checked separately.

Additional production-mode HTTPS checks passed:

- Two mixed-edit browser passes, ten checks each, covered overlapping drawing, colors, moves, shared-field edits, concurrent Y.Text, cursors/selections, offline reload/merge and durable reload. The curved-pen pass offered 1,440 pointer moves (360 pen moves) and 1,152 concurrent text characters. All three curves retained 42 points each; all three final canvas hashes matched. Final exported JSON was 9,328 bytes. The earlier straight-line pass simplified to two points and is not counted as a long-stroke test.
- A 4,002,288-byte PNG upload survived a hard host restart with byte-identical retrieval, and all three editors reconnected. Upload/reconnect RSS sampled every 100 ms peaked at 188.0 / 162.9 MiB. Another 360 protocol edits all acknowledged and converged after drain. These fixtures used one authenticated MongoDB replica-set member and are separate from the three-member steady trials.
- All twelve compact-host account browser checks passed against secure loopback SMTP, including verification/resend codes, pending access gates, offline form reload, automatic sign-in, secure cookies, password reset, revocation and replay rejection. No external provider inbox delivery or OAuth was tested in this pass.
- A separate 60-second check of the actual fixed-250-ms default completed all 360 native edits / 720 receiving draws with no omissions or errors: p95 **439.1 ms**, p99 **464.0 ms**, observed maximum **499.4 ms**. Durable replay and hard restart recovery passed. This short check is not mixed into the three sustained adaptive-controller trials above.

In PowerShell inside `D:\SyncTeam`, initialize `. .\scripts\env.ps1` before commands. `npm run test:render-atlas` runs the three 15-minute browser trials; it also runs a baseline if the preserved pre-change build exists locally. `RENDER_BENCH_RESUME=1` skips already recorded campaign entries. `npm run report:render-atlas` produces the [machine-readable report](render-atlas-results.json). Raw observations, host fingerprints and logs are under `.cache/render-atlas-*`; test profiles, certificates, databases and temporary outputs stay inside this workspace.

Mixed editing, image/reconnect memory and required-verification browser results are recorded in [verification](verification.md). They are separate functional/memory checks rather than additional steady latency trials. No cloud accounts, deployment configuration or production email credentials were changed.
