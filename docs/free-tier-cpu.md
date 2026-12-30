# Render Free CPU review — December 29–30, 2026

The tested light three-user drawing workload fits the measured CPU budget. Without throttling it averaged **0.079 CPU cores**. Sustained rapid dragging with reactions remains above the budget and fails the strict intermediate-render target under the cap. This is not unconditional production approval.

## Current capped results

| Workload        | Peer scene-draw P95 | Durable-ACK P95 | Mean CPU cores | Receiving observations |
| --------------- | ------------------- | --------------- | -------------- | ---------------------- |
| ordinary        | 803 ms              | 793 ms          | 0.068          | 1296                   |
| draw-together   | 877 ms              | 871 ms          | 0.074          | 1296                   |
| pass-the-doodle | 1185 ms             | 1167 ms         | 0.055          | 216                    |

All observations and ACKs in these three runs arrived. All 36/36/6 strokes respectively were found in the durable journal-backed document. Ordinary and Draw Together use three simultaneous drawers with four native point samples/second per drawer during each stroke; waits between strokes remain in resource accounting. Pass the Doodle has one active drawer at a time, three participants and six real ten-second turns; its mean includes waiting time. Normal drawing memory peaked at 177.0 MiB. P95 measures native input to another browser's actual Konva scene draw, not physical display scanout. Browser clocks are calibrated and missing observations are retained as failures.

The uncapped comparison used the same normal ink workload: visible P95 **552 ms**, ACK P95 **544 ms**, mean CPU **0.079 cores**, with no missing ink. This separates CPU demand from the enforced quota. The previous release's 0.18–0.23-core drag/reaction measurements are a different workload and are not used to claim a percentage improvement in normal drawing.

## Games and dense input

All three game workflows passed: isolated private drawings and comparison results; three-player shared drawing with timed results; and three players receiving three ten-second doodle turns each, with all nine contributions in the result. Secret Reveal's isolation test has two private drawers and a third account used for access checks; it is not a three-private-drawer capacity certification. The private autosave maximum was one request in flight per drawer. Observed private-save P95 was **1219 ms across 5 successful requests**; that small sample is not an SLA and is not peer-visible latency, because private work stays hidden until reveal. Game-read and action HTTP percentiles are recorded separately in the JSON report.

The additional capped handoff regression passed all three groups: growing ink reaches waiting players before pointer release; a held stroke crossing its turn boundary does not disconnect clients; an intentionally rejected write remains rejected, preserves a local recovery and rejoins without page reload.

The denser trial delivered all 4320 actual native points and 8640 receiving observations, with all strokes persisted. However, its generator fell behind by 5.34 seconds. Its observed visible P95 was 1989 ms and mean CPU 0.087 cores, but **the requested 20 points/second per user was not validated**. This is retained as an unqualified stress run, not presented as a successful steady-cadence benchmark.

## Busy drag/reaction limit

The separate 200-object workload offers six aggregate native drag gestures/second for 60 seconds, with three editors, an active game and reactions every two seconds. Uncapped CPU demand was **0.111 cores**, visible preview P95 45 ms and committed-draw P95 448 ms. It exceeds 0.1 cores. Under the cap, 121/720 exact visible targets and 165/720 intermediate committed positions were not observed. Every transmitted update was acknowledged, no transport errors/closures occurred, and final state plus restart recovery passed. Coalesced/superseded intermediate positions are not the same as lost final document data, but their absence fails the requested smooth-interaction acceptance.

The raw script retains a 20-second penalty for missing observations. That sentinel is **not an actual delivered-update P95** and is not quoted as one here. The internal 0.08-core headroom gate also remains stricter than the requested 0.1-core ceiling. Busy sessions cannot be signed off for consistent Free-tier performance.

## Changes

- Incremental validation visits changed objects and conflict-choice keys directly while retaining full document structure, count and encoded-size limits, malformed-update rejection and connector cleanup.
- Compact startup uses one V8 background worker and single-threaded GC. The bounded validator loads before readiness, then primes each owned board before document catch-up. Active-room maintenance keeps it warm during lobbies; byte/RSS, room-count, memory-pressure and idle-eviction limits remain intact. One-time work moves into connection/catch-up and is not made free.
- Game reads are single-flight and queue a fresh read when a notification arrives during an older request. WebSocket invalidations, deadlines and reconnect remain immediate; healthy-connection recovery polling backs off to fifteen seconds.
- Private autosave coalesces newer marks into one in-flight save. Explicit Done/End waits for marks present when invoked. This fixes duplicate-save floods after a slow response; a separate 700-ms response-delay regression passed.
- Held strokes reserve an adaptive 0.5–5-second save margin. The authoritative server deadline and local rejected-write recovery are unchanged. Slow connections can therefore stop accepting marks before the visible turn timer reaches zero.
- Journal durability still precedes every ACK. Disposable validator promotion overlaps fresh fanout authorization; the room waits for both before its next prepare. A fault-injection test verifies that barrier.
- Compact reaction writes reuse the coordinator's committed object/sequence answer instead of replaying the whole journal. Live permissions and the exact database sequence are still checked transactionally; missing/fenced rooms and separate API deployments retain the full-read fallback. Stale-sequence and revoked-membership tests passed.

## Limit and validation method

The complete host process, including validation/password/runtime threads, is placed in a Windows Job Object with CPU rate control. An import barrier prevents application code before assignment. Browsers, the generator, proxy and MongoDB are outside the job, corresponding to clients, external ingress and Atlas. This is an OS cap, not affinity-only throttling or a relabelled uncapped average. Windows limits cycles rather than Linux cgroup CPU-time periods. Initial nominal 0.0996-core calibration measured 0.104 cores, so final trials use a conservative nominal **0.09 cores** for the requested 0.1-core ceiling; a twenty-second busy-loop calibration measured **0.0877 cores**. See [Microsoft's CPU-rate definition](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_cpu_rate_control_information).

Tests use a compiled local HTTPS compact host, isolated real MongoDB replica sets and authenticated Chromium users. No Render/Atlas deployment, Internet latency, live email/OAuth delivery or Linux container execution was tested. Authentication setup and first connection are excluded from edit P95 and recorded separately. The fixture's capped control-request timeout is 45 seconds; application/browser deadlines and the 20-second edit-observation deadline are unchanged. An early dense trial timed out during setup before offering input and is not a drawing-capacity result.

Final checks passed **218 tests across 22 files**, typecheck, lint, 13 deployment checks, workspace builds and client-secret scanning. Coverage gates passed: statements 83.86%, branches 76.25%, functions 83.89%, lines 86.47%. Three-user, canvas-fix and 37-group canvas-audit browser suites passed. Chromium, Firefox and WebKit each passed eight checks.

Production-only dependency audit reported zero vulnerabilities. The full audit found one moderate development-only minimatch advisory under typescript-eslint, and no high or critical vulnerabilities. It remains recorded rather than silently updating unrelated build dependencies.

The first Firefox compatibility run exposed a timing-dependent test assumption: text typing can form a separate undo entry from object creation. The corrected test verifies a separate drawing gesture followed by undo/redo and passed on Chromium, Firefox and WebKit. No application change was needed for that check.

## Evidence and practical limits

[Machine-readable report](free-tier-cpu-results.json) contains exact statistics, build fingerprints, caps, sample counts, gates and raw artifact paths. Normal runs are in `.cache/free-tier-current/`; uncapped demand and busy stress are in `.cache/free-tier-demand/` and `.cache/render-atlas-free-demand-*/`. Earlier diagnostic failures remain in `.cache/free-tier-review/`, `.cache/free-tier-final/` and `.cache/free-tier-preloaded/`. They have not been overwritten with successful results. Do not combine unlike workloads or use an unqualified generator trial for a performance claim.

These short trials do not certify long sessions, login/signup bursts during drawing, thousands of objects at 60 fps, additional active rooms or arbitrary crowds. Cold-start behavior and cloud-network/database delay remain unmeasured. Private-save and Pass the Doodle P95 were above one second. No features were disabled, password hashing was not weakened, and durability, authorization, local undo, Y.Text and IndexedDB recovery were retained. No GitHub push or deployment was performed.
