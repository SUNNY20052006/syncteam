# Verification record

## Dependency audit and round-results CI rerun

The full and production-only `npm audit --audit-level=high` checks report zero vulnerabilities after the dependency updates. The failing GitHub HTTPS job logged six `503 SERVER_BUSY` admissions as the sticker editor tried to open its own room. The local baseline also hit the room limit and recovered on a later retry. The suite now starts its sticker checks on a fresh compact host, with the original room limit and sync assertions.

An isolated clean `npm ci` passed with the updated lockfile. The workspace build, typecheck, lint, 13 deployment checks, 222 source tests and all eight round-results browser checks passed locally. The round-results rerun completed without any `SERVER_BUSY` entries in the fixture host log.

## CPU headroom retest

The [headroom retest](collaboration-headroom-retest.md) measures each receiving browser separately under the same Windows CPU and memory job limits. It retains a matched 200-object, three-editor busy trial at six gestures per second with reactions, and tests native dense ink, timed turns, and four large rooms separately. Completed positions, durable acknowledgements, browser input cadence, rolling CPU and peak memory have independent checks. Older trial results stay recorded below.

The rebuilt compact profile measured 429 ms P95 for ordinary drawing, 547 ms for busy drag and reactions, and 566 ms for six timed doodle turns. Every expected peer observation appeared in these three runs. The busy profile acknowledged every transmitted batch and recovered the final scene after restart. Ordinary resource checks passed, and busy CPU peaked at 0.0806 cores against a 0.080-core headroom gate. Both latency targets remain open. The source check, all three game browser workflows, Playful Canvas checks, capped turn handoffs and preview fidelity rerun passed.

## Live ink and shared save scheduler qualification

The [qualification matrix](free-tier-collaboration-design.md#what-qualifies-as-the-worst-case) covers ordinary ink, dense strokes, busy games and multiple rooms at the compact host's configured capacity. The opt-in implementation is exercised against a local HTTPS host and real MongoDB replica set. The test job applies a Windows CPU rate limit plus a 512 MB memory limit. Browser clients, the HTTPS proxy, and the database run outside that job. Earlier measurements below are the matching baseline where the workload and scope agree.

See the [qualification results](free-tier-collaboration-results.md) for both successful regressions and workload failures. Observed low memory use on an admitted connection does not validate the four-room ceiling. The benchmark records missing visual observations separately from persisted final state.

## Compact host CPU-limit verification — December 30, 2026

See the [full report](free-tier-cpu.md) and [exact result record](free-tier-cpu-results.json). Three-user native ink trials under an OS CPU cap delivered all 1,296/1,296/216 receiving observations for ordinary drawing, Draw Together and six real doodle turns. Their peer scene-draw P95 was about 803/877/1,185 ms. An uncapped normal-ink comparison measured about 0.079 cores and 552 ms P95; CPU demand is therefore distinguished from throttled consumption.

All three game workflows and the delayed-private-save regression passed. The extra capped held-stroke test verified live growing ink, no ordinary handoff disconnect, and rejection/recovery of an intentionally invalid turn write without page reload. Private saves remain one request in flight per user. The secret comparison test uses two private drawers and a third account for access checks, rather than certifying three simultaneous private drawers.

The capped busy drag/reaction trial still misses intermediate visible/committed positions despite acknowledging every transmitted update and recovering the correct final state after restart. Its timeout penalties are not reported as actual delivered-update P95. The dense trial preserved all 4,320 generated points, but generator lateness invalidates the requested steady 20-Hz claim. Windows quota scheduling, initial connection/authentication, short trial duration, and the absence of a new public Render/Atlas run remain material limits. The report records final source checks, coverage, browser regressions and audit results; earlier sections below are historical.

## Release review — December 29, 2026

The [release review](release-review.md) and [machine-readable record](release-review-results.json) cover the current unpushed architecture, games, reactions, stickers and existing product regressions. All 17 legacy HTTPS suites passed across the initial run and repaired reruns, as did 14 additional architecture/feature suites. Chromium, Firefox and WebKit each passed eight checks again after the short-viewport dashboard repair. The review found and fixed a dashboard sidebar overflow at 320×568 and updated five stale browser drivers without removing their behavior assertions.

`npm run check` passed typecheck, lint, 13 deployment checks, 212 tests in 22 files, builds and client-secret scanning. Coverage passed: statements 84.59%, branches 76.67%, functions 85.03%, lines 87.10%. Production-only and full dependency audits both reported zero vulnerabilities. The frontend was rebuilt after the CSS repair. Review fixture HTTPS listeners were closed at completion; no push or deployment was performed.

The distributed 100-board/400-socket burst converged without protocol errors but measured **1,441.5 ms durable ACK P95**. Earlier isolated three-user drawing P95 remained below one second, while CPU and intermediate committed-render completeness gates remained failed. These are different workloads and metrics. No fresh public hosting/provider or Linux container validation was performed. Functional regression success is therefore not unconditional production certification; see the report for remaining limits and raw artifacts.

## Pass the Doodle handoff — December 29, 2026

Current validation passed typecheck, lint, builds, client-secret scanning, 13 deployment checks, **59 relevant tests in four files** and **31 browser groups**. The final focused run also verified the no-advertised-limit fallback. Fresh ink measured **569.7 ms P95** across 216 receiving observations, with no missing draws or ACKs. Valid simultaneous-editor trials measured **437.1 ms P95** with deployment-template flags and **50.7 ms visible P95 / 447.5 ms committed P95** with optimized switches. Their strict performance acceptance failed: two/four intermediate committed positions were missed, and mean CPU exceeded the configured budget. Final saved state and restart checks passed. See the report for workload, clocks and all failed gates; these are local measurements, not deployed results.

The prior game review did not cover a held stroke crossing its deadline. The new native regression reproduced `GAME_AREA_LOCKED`, a closed socket and a blocked/offline client that stopped receiving further drawings. The fixed regression checks growing ink on waiting players before release, clean timed handoff, and an intentionally rejected write that stays rejected while the client preserves a recovery and rejoins without page navigation. Later-turn drawing is verified on the other browsers.

See the [behavior report](doodle-handoff.md) and [current validation/latency record](doodle-handoff-results.json). Performance trials run separately from regression workloads and report missing observations rather than dropping them. These local results are not public deployment measurements or free-tier capacity guarantees. Earlier counts and P95 figures below are historical.

## Playable multiplayer games — December 29, 2026

Final validation passed **212 tests in 22 files**, **13 deployment-configuration checks**, typecheck, lint, builds and client-secret scanning. Coverage passed the existing gates with **86.92% lines, 84.40% statements, 84.53% functions and 76.50% branches**. All **34 browser groups** passed with no page errors, including nine real ten-second doodle turns across three players. All five browser-fixture ports were clear after teardown. No threshold was changed.

The [playability report](playable-games.md) explains the invitation/admission fix, 120 funny prompts and repeated turns per player. The [current validation record](playable-games-verification.json) records source checks, test totals, browser assertions, screenshots and fixture teardown. Earlier validation sections below are historical.

The new browser acceptance test follows real invitation URLs instead of pre-joining players through the API. It checks a player joining after the host starts Secret Reveal, simultaneous private robot/donkey drawings with independent saved drafts, all submitted work in the comparison, a non-owner changing the shared prompt, three native shared contributions and three ten-second doodle turns for each of three players. No deadline or turn count is shortened in the fixture. Local storage, databases, tools and test outputs stay inside `D:\SyncTeam`; no deployment or external mail is part of this pass.

## Saved round results and library editing — December 29, 2026

The final source checks passed **209 tests in 22 files**, **13 deployment-configuration checks**, typecheck, lint, builds and client-secret scanning. Coverage passed the existing gates: **86.44% lines, 83.88% statements and 84.25% functions** (75.92% branches; no threshold was lowered).

The browser review covers manual secret reveal, automatic shared timer results, manual and final-turn doodle results, immutable history with Back navigation, real library editing, independent shared sticker imports, the compact reaction animation and the square eraser cursor. The three preceding browser suites also passed: 11 broad editor/collaboration groups, six real-timer game groups and six editor-refinement groups. The [current validation record](round-results-verification.json) records the final result of the focused eight-group suite and fixture cleanup. [The detailed report](round-results.md) links its screenshots and explains committed-artwork and legacy-history limitations.

All checks use local compiled HTTPS fixtures and isolated MongoDB/Chromium state inside the workspace. No deployment, external email delivery, new latency measurement or hosted-capacity certification is included. Earlier results below remain historical.

## Sticker, round and editor refinement — December 28, 2026

This pass replaces whole-object erasing with square region cuts; adds compact sticker tiles, add/import popovers and viewport-centered insertion; renders real minimap artwork; separates sidebar invitations; and makes Enter finish text while Shift+Enter inserts a newline. Completed rounds fold into Play and release the canvas. Private rounds now use the shared object renderer for non-image drawing tools, with independently remapped result references. Turn permissions, private recovery and durable journal acknowledgements are preserved.

The [behavior and limitations report](editor-polish.md) and [machine-readable verification](editor-polish-results.json) describe the current pass. Older pen-only private-surface and whole-object eraser descriptions below are historical. No deployment, new latency/capacity benchmark or external email test is part of this change.

Current validation passed **204 tests in 22 files**, **13 deployment-configuration checks**, typecheck, lint, builds and client-secret scanning. Coverage passed the existing gates: **86.13% lines, 83.61% statements and 83.72% functions** (75.48% branches; no branch gate was introduced). Browser validation passed **23 groups**: 11 editor regressions, six real-timer three-user game reviews and six focused refinement checks. Native pixel checks verified surviving and erased pixels in Konva and SVG. Private minimap rendering remained local. Test fixtures stopped. No hosted deployment or new latency measurement was performed.

## Direct game canvas flow — December 28, 2026

Current validation passed **70 focused tests in five files**, typecheck, lint, builds and client-secret scanning. The browser suite passed **11 editor regression groups** and **six game-flow groups**, including private main-canvas colour/thickness, undo/redo/erase, keyboard shortcuts, first-stroke placement, nested Back navigation, ten screenshots and real timed results. Two injected policy races prove that allowed work is revalidated before ACK and a revoked turn is never saved. All test fixtures stopped. See [machine-readable results](game-regression-results.json).

The current review covers illustrated game cards, italic prompts and enlarged Start, nested Back navigation, automatic transition from lobby to the drawing canvas, and removal of empty-state/Go to round controls. Secret Reveal is drawn directly in the centred round with isolated recovery and autosave. The browser checks main-toolkit ink/thickness, private undo/redo/erase, privacy until expiry, first-stroke placement inside the public round, and distinct tool cursors. [Current workflow report and screenshots](game-workflows.md) supersede the older private modal images.

## Three-game workflow refinement — December 28, 2026

Validation passed **195 tests in 21 files**, 13 deployment-configuration checks, typecheck, lint, builds and client-secret scanning. The broader four-context browser regression passed **11 groups**; the final three-user game review passed **five groups**, including real timed turns, private comparison layout, nonparticipant privacy and eight screenshots. The narrow-screen reaction/sticker buttons stayed within the viewport. Fixture servers were stopped. [Machine-readable validation](game-regression-results.json) records both browser reports.

The [workflow review](game-workflows.md) and [browser results](screenshots/games/results.json) cover the revised three-game sidebar popover, independent sticker/reaction actions, style-only brush picker, centred round camera, deadline-only automatic secret comparison and whole-canvas doodle turns. Screenshots show real browser input and timer-driven results, including three users taking successive doodle turns. The original six-feature catalogue and early Ready reveal described in older records are superseded. Earlier latency numbers are historical; this refinement does not claim a new performance measurement.

## Playful Canvas and architecture integration — December 28, 2026

This pass uses [implementation.md](implementation.md) as the architecture source and preserves the Playful Canvas brief. The [detailed local report](playful-verification.md), [sanitized results](playful-results.json) and [feature behavior](playful-canvas.md) describe the additions and their limits. Twelve browser groups passed against four isolated contexts on the compiled compact HTTPS host: all brush styles and exports, local undo, resize, offline recovery, reactions, authorized sticker/remix copies, private streamed drafts/reveal, four-player rounds, turn/disconnect enforcement, game routing and mobile panels. The expired-timer regression made eight session reads without a request loop.

Final source validation passed **194 tests in 21 files** with coverage: **85.70% lines, 83.20% statements, 83.13% functions, 75.54% branches**. The existing 80% line/statement/function gates passed; no branch threshold was introduced or lowered. Typecheck, lint, 13 deployment-configuration tests, builds and the client-secret scan passed. Timed trials ran separately from these checks. All fixture servers stopped; the benchmark HTTPS port had no remaining listener. Test storage and outputs stayed in `D:\SyncTeam`.

| Current local cohort                                | Exact visible P95 | Committed draw P95 | Offered gestures/s | Mean host CPU |
| --------------------------------------------------- | ----------------: | -----------------: | -----------------: | ------------: |
| Three editors, ordinary canvas                      |           94.0 ms |           432.6 ms |              6.010 |  0.1694 cores |
| Three editors, brushes + round + reactions          |          109.7 ms |           484.9 ms |              6.007 |  0.2344 cores |
| Four editors, active features, input-limited repeat |          302.9 ms |           750.9 ms |              4.803 |  0.2607 cores |

The matched active three-editor case improved from 210.7 ms visible P95 (47.9% lower) and 0.3325 cores (29.5% lower) after reducing metadata traffic. Ordinary-canvas visible P95 was essentially unchanged. Both revised four-editor attempts failed the requested six-gesture input-rate gate, so no matched four-editor speedup is claimed. The tests move existing objects, including styled strokes; they are not fresh-ink latency measurements.

Every revised trial showed all exact targets and passed final saved-state replay and hard restart. Each revised three-editor trial still missed one intermediate committed-position draw; the four-editor repeat missed five. The strict render-completeness gate remains failed. All exceeded the 0.08-core safety threshold and the nominal 0.1-core free-host allocation, while passing the measured memory/database gates. These short local measurements do not certify busy free-tier capacity, hosted latency or endurance. With previews enabled and enough CPU headroom, the warm-production planning estimate is 0.2–0.6 s visible P95 and 0.6–1.5 s committed P95; the busy free tier may exceed one second. No deployment, GitHub push or live configuration change occurred.

## Compact host CPU follow-up — December 27, 2026

**One local pass, with repeatability still open.** As of December 28, the revised build reached 0.0746 cores at 50.1 ms visible p95 in a two-minute run on external power. It failed the sustained test and a repeat on battery. Do not use the single pass as a Render capacity or latency guarantee.

This follow-up uses the same three-editor, 200-object browser workload and [PowerShell recipe below](#collaboration-cpu-comparison--december-27-2026). Set `RENDER_BENCH_SECONDS` to 120 for the matched run or 240 for the sustained run. Use distinct labels. The [sanitized measurements](local-cpu-results.json) distinguish exact visible positions, committed browser draws, journal ACKs, process CPU and unsuccessful trials. The [implementation notes](implementation.md#follow-up-on-the-compact-host-cpu-budget--december-27-2026) describe the tradeoffs.

The reference is the previous two-minute run (`confirm`). The first adaptive scheduling and socket change (`cadence`) averaged 0.08895 cores with 49.7 ms visible p95. The combined authorization, lease and background work changes (`reuse`) averaged 0.080039 cores at 48.2 ms. That still failed the CPU gate before rounding. The final scheduler also responds to the most recent one-second CPU burst and tolerates up to two frames of arrival jitter. The acceptance calculation still includes all the measured editing time.

| Local measurement, 720 gestures in 120 seconds | Previous build (`confirm`) | Revised build (`burst`) |
| ---------------------------------------------- | -------------------------: | ----------------------: |
| Average host CPU in cores                      |                    0.09409 |                 0.07458 |
| Exact visible p95 / p99 in ms                  |                48.4 / 51.9 |             50.1 / 52.4 |
| Committed draw p95 in ms                       |                      283.2 |                   448.2 |
| Journal ACK p95 in ms                          |                      271.4 |                   433.7 |
| Sampled peak RSS in MiB                        |                      133.9 |                   131.5 |
| Application database units/s                   |                      23.80 |                   16.35 |
| Transactions carrying the edits                |                        377 |                     262 |
| Remote draws received                          |              1,440 / 1,440 |           1,440 / 1,440 |

The matched run met the mean CPU gate and passed replay and restart. Average CPU fell about 21% while visible p95 rose 1.8 ms. The highest five-second interval was about 0.19 cores. The local machine was not CPU-capped. Longer save latency is the main cost of collecting a third edit. The 0.08-core result is specific to this run.

**Reliability limits.** In the four-minute follow-up (`sustained`), the driver took 317.7 seconds to issue 1,440 gestures. All three clients logged abnormal WebSocket closures (1006). Eleven exact positions and 33 committed draws were missed. The final journal and hard restart checks passed, but the performance test failed. An experimental 2 ms initial preview delay (`first`) also experienced a slowdown. All three sockets reported coordinator expiry (4410). The driver took 259.7 seconds to issue 720 gestures, and a saved position differed from its expected value before restart. Those runs cannot establish performance at a stable six edits per second. The input traces alone do not identify why the saved position differed. The shipped source retains the 8 ms initial delay.

The December 28 battery repeats used the same host and browser workload. The 2 ms experiment (`recheck2`) reached 0.1499 cores and 83.3 ms visible p95, missing two committed draws. After restoring the original 8 ms client bundle (`repeat8`), issuing 720 gestures took 124.8 seconds. The host used 0.1816 cores at 210.7 ms visible p95. All 1,440 exact positions appeared, with nine intermediate committed draws missed and no socket closures. Both repeats verified final positions before and after restart. Power state, competing load, browser scheduling and server performance were not independently controlled. The differences cannot be attributed to one of them. A release assessment needs an isolated load generator and a CPU-limited host with repeatable power and network conditions.

Separate local experiments with V8 inlining disabled, baseline compilation only, and a higher hot-code threshold all exceeded the CPU limit. No experimental runtime settings are shipped. The sampling profiler ran separately from acceptance testing.

The workspace check passed typecheck, lint, all 13 deployment checks, 174 tests across 19 files, builds and frontend secret scanning. Tests cover sender-only ACK order, mixed access and preview requests, lease renewal, stale owner rejection, and fallback to pairs after slow saves. The seven browser fidelity groups and the compact HTTPS invitation suite passed, including automatic notifications on another canvas. No Render rollout or Atlas change was performed.

## Collaboration CPU comparison — December 27, 2026

The [implementation notes](implementation.md#cpu-headroom-for-collaborative-editing--december-27-2026) explain the scheduling and authorization changes. The [sanitized results](local-cpu-results.json) include unsuccessful trials. The paired local production-HTTPS runs used three Chromium editors on one 200-object board, a 30-second warmup and 90 seconds of six discrete position edits per second in total. Each of the 540 gestures had two receivers. The test includes queuing, measures the first exact Konva draw on the receiving browser, and measures committed draws and sender ACKs independently. A missing draw incurs a 20-second penalty. The 0.08-core setting is a controller threshold and acceptance gate. The local host has no CPU quota.

| Local measurement                     | Original server repeat | Revised build |
| ------------------------------------- | ---------------------: | ------------: |
| Mean application CPU in cores         |                 0.1281 |        0.1011 |
| Sampled peak RSS in MiB               |                  149.8 |         134.0 |
| Database diagnostic units per second  |                  40.38 |         24.30 |
| Exact remote position p95 / p99 in ms |          384.2 / 432.0 |   48.1 / 52.4 |
| Committed remote draw p95 in ms       |                  389.5 |         285.8 |
| Sender durable ACK p95 in ms          |                  365.8 |         274.3 |
| First draws via preview               |            294 / 1,080 | 1,080 / 1,080 |
| Missing committed draws               |                      0 |             0 |

The revised build used 21% less CPU and recorded 40% fewer database diagnostic units per second in this pair. The CPU gate failed. The worst receiver's exact p95 was 48.2 ms with 1.24 ms or less of clock uncertainty. Both builds passed journal replay and hard restart. These figures cover discrete gestures, with no claim about sustained continuous drawing, larger boards or hosted performance.

**Two-minute confirmation.** With `RENDER_BENCH_SECONDS=120` and the same revised build, 720 gestures produced all 1,440 expected remote draws. Exact-position p95 / p99 was 48.4 / 51.9 ms, committed p95 / p99 was 283.2 / 295.5 ms and durable ACK p95 / p99 was 271.4 / 285.0 ms. Mean host CPU was 0.0941 cores, sampled peak RSS was 133.9 MiB and database activity was 23.80 units/s. Replay and hard restart passed. CPU was the only failed acceptance gate. Reaching 0.08 cores requires about a further 15% reduction from this result. The public configuration remains unchanged.

The reference server was rebuilt from the pre-change sync sources in the workspace's local build source maps. Both clients collected the first pose for up to 8 ms. The last revision also suppressed identical quick-release samples, so this comparison includes changes to both client traffic and server processing. The local MongoDB replica set, browser processes and load driver are separate from the measured Node host. CPU includes worker threads. Database units count application-side command activity. Moving work into MongoDB lookups can reduce that count while still using database CPU. The benchmark measures neither Atlas utilization nor Render network latency.

The earlier 158.1 ms **committed** p95 used a development CPU allowance of 0.25 cores. The corresponding strict run recorded 344.8 ms and 0.0997 cores. Both are historical context. In this series the original server varied from 0.1188 to 0.2115 cores across sessions and power conditions. The laptop switched to external power during one comparison, so the table uses the repeat on external power. The changes in CPU cannot be isolated from clock speed and background load in a single run.

The initial 375 ms grouping trial with reduced previews delivered all 1,080 positions at an exact p95 of 85.9 ms, but the committed p95 rose to 484.2 ms. With grouping restricted to pressure periods, another 375 ms trial missed one intermediate committed draw. The affected receiver had shown the correct preview in 119.7 ms and journal replay passed. The miss still counted against the completion gate. The final scheduler caps grouping at 225 ms and uses observed arrival spacing to choose a pair or a triple.

The workspace check passed typecheck, lint, 13 deployment checks, 173 tests across 19 files, all builds and the frontend secret scan. The new cases cover fresh membership and session checks, CPU-limited relay and expired permissions, short-gesture coverage ordering, and bounded collection deadlines. Protocol tests use isolated CPU accounting. Performance runs use the unmocked host sampler. All seven browser fidelity groups passed on the revised build, including actual pixels before settlement, transforms, pen scaling, export isolation, undo, offline replay and hard restart.

To repeat the revised run after the workspace build, use the following in PowerShell from the project root. The local fixture supplies its own credentials and test data.

```powershell
. .\scripts\env.ps1
$env:RENDER_BENCH_LABEL = 'cpu-recheck'
$env:RENDER_BENCH_SECONDS = '90'
$env:RENDER_BENCH_RATE = '6'
$env:RENDER_BENCH_WARMUP_MS = '30000'
$env:RENDER_BENCH_PREVIEWS = '1'
$env:RENDER_BENCH_ENV_JSON = '{"SYNC_ADAPTIVE_BATCHING":"0","SYNC_BATCH_DELAY_MS":"250","SYNC_LATENCY_BATCHING":"1","SYNC_CPU_BUDGET":"0.08","SYNC_PREVIEW_AUTH_CACHE":"1","DB_COMMAND_METRICS":"1","SYNC_PREVIEWS":"1"}'
node.exe --import tsx scripts/render-atlas-latency.mjs
```

## Local collaboration preview checks — December 23, 2026

The [local report](local-preview-architecture-2026-12-23.md) and [sanitized results](local-preview-results.json) record the preview implementation and its independent performance/resource failures. Nothing was deployed. Public Render/Atlas figures below remain the hosted baseline; local preview results must not be compared directly with those Internet measurements as a deployment speedup.

The full check passed typecheck, lint, **13 deployment checks, 169 tests in 19 files**, workspace builds and the configured-secret frontend scan. Full backend coverage also passed the existing thresholds: **85.01% lines, 82.36% statements, 82.53% functions and 74.84% branches**. Fourteen preview protocol/reconciliation cases include permission revocation, mixed clients, serving-generation overlap, ingress coverage binding, stale settlement, bounded abandoned barriers, cross-board cancellation, exact final samples and reconnect/local-manipulation suppression. Protocol tests isolate their process CPU sampler; separate performance hosts use real, unmocked CPU accounting.

The seven-group browser fidelity run on 300 objects with camera caching passed actual preview/restored committed pixels and attached arrows, resize/rotation, real pen-point scaling, JSON/SVG/viewport-PNG isolation while a source durable frame is withheld, remote-safe local undo, offline IndexedDB replay and hard host restart. The source remains unsaved until the real journal ACK. Eight relevant production-HTTPS browser suites passed across three-user collaboration, canvas tools, layer order, line/pen/label/export fixes, image assets, edge auditing, P2 workflows and live comments. One initial tools check selected a layer by numeric index; it was corrected to find the Transformer layer and all eight original anchor assertions passed on repeat.

All performance cohorts retain the full scheduled population, both receiving browsers and a 20-second penalty for missed committed positions. A visible preview can pass its own endpoint measurement while an intermediate committed draw remains missing; the latter is reported separately as a failed observation. Development CPU budgets do not change the 0.08-core free-tier acceptance gate. The three-by-fifteen-minute hosted trials, physical-device/network cohorts, live resource dashboards and same-region migration/recovery rehearsal have not been completed.

The final sequential, frozen-build trials completed **2,280 native gestures and 4,560 receiving draws**, with zero missing first/exact/committed positions and successful journal replay/hard host restart in all four runs. At six gestures/second, baseline exact P95 was **350.09 ms**; the development profile reached **36.19 ms exact / 158.08 ms committed / 151.10 ms durable ACK P95**, at 0.1473 average CPU cores. The strict one-gesture/second trial passed all measured local gates (**26.12 ms exact P95**, 0.0446 cores). The strict six-gesture/second trial failed the 200 ms and CPU gates (**340.62 ms exact P95**, 0.0997 cores), with committed fallback for 1,046/1,440 first draws. Per-receiver percentiles, uncertainty, resource costs and earlier failed iterations are retained in the linked result summary. No hosted improvement is claimed.

## Proposed remote canvas updates under 200 ms

The [real-time collaboration acceptance plan](real-time-collaboration.md#8-how-to-demonstrate-the-result) measures the first visible edit, exact target, committed draw and durable acknowledgement independently. A separate 80-sample diagnostic on the hosted QA board measured 95.8 ms p95 for WebSocket ping and 145.8 ms p95 for cursor receipt on a second connection on the same workstation. These transport timings exclude scene drawing. The prior hosted edit results below remain the benchmark. Preview performance and interpolation are estimates pending implementation and hosted trials.

## Public Render / Atlas / Brevo acceptance — December 22, 2026

SyncTeam is live at [syncteam-kyup.onrender.com](https://syncteam-kyup.onrender.com), using Render Free Singapore, Atlas Free MongoDB 8.0.40 Mumbai and real Brevo transactional email. Application commit `cabc10b` passed both GitHub Quality jobs and is deployed. Three actual inbox/code-verification flows, 10 parallel three-user collaboration groups, 9 P2 workflows and 6 connector/image groups passed. After a hosted restart, 10 QA boards and 8 image payloads retained identical hashes; an earlier twelve-object board also survived the release unchanged. Public HTTPS/cookie/origin/access/metrics guards and the deployed-JavaScript secret scan passed.

The parallel-login timeout fix is deployed: all three requests completed (4.346–9.488 seconds), with password cost and worker limits preserved. Actual warm remote-draw performance differs from local testing: the one-edit/second trial recorded 0.871 s P95 with 0 unobserved positions; at six edits/second, 510/1440 exact intermediate receiving positions were not observed, so that completeness/sub-second gate failed despite matching final states. Missing targets retain the documented failure penalty. No cloud sub-second or crowd-capacity guarantee is made.

Google owner login passed; its application remains in Testing. GitHub linking correctly refused a provider with a different verified primary email. Owner admin enrollment requires a personally chosen password in the owner's approved browser. Scheduled off-host backups/live restoration, wider OAuth audience, public reset/resend code-entry repetition and independent alerts remain outstanding. Only Render's two outbound IP ranges remain allowed in Atlas. All private files/test profiles remain inside the workspace. See the [hosted acceptance report](hosted-deployment-2026-12-22.md) and [sanitized evidence](hosted-deployment-results.json). Earlier dated preparation/local-only records below describe their original stage and are superseded by this hosted record.

## Render and Brevo preparation checks — December 21, 2026

The Render build, typecheck and lint pass. All **12 deployment configuration cases** pass, covering automatic/custom HTTPS origins, Atlas URI validation, independent secrets, separate owner enrollment, unsafe/placeholder configuration rejection, preflight failure before app startup, and Brevo account/sender inspection with sanitized provider errors.

The new Brevo-mode browser run passed **14 account groups** against the production compact host, authenticated MongoDB replica set and certificate-validated HTTPS provider fixture. It includes the real 60-second resend cooldown, signup/sign-in verification gates, offline code-entry reload, wrong/replaced codes, secure-cookie sign-in, password reset and session revocation, replay rejection, destination preservation and cross-browser confirmation. The first provider request returns HTTP 429: access remains blocked until the durable outbox retries the same message and the user enters its code. With `WEB_ORIGIN` absent, the Render-provided HTTPS origin also works. These are isolated provider tests, not live Brevo inbox results. Evidence: `.cache/render-preparation/brevo-account/results.json` and `brevo-account.log`.

The complete `npm run check` passed: typecheck, lint, 12 deployment cases, **155 tests in 18 files**, all workspace builds and the configured-secret frontend scan. The separate existing SMTP browser flow passed all **12 groups**. Full and production dependency audits each found **zero vulnerabilities**. The PowerShell setup script parses successfully; its live credential prompts have not been exercised without account credentials.

An isolated source copy completed the exact Render build commands (`npm ci --include=dev`, build, prune). A Windows prune cleanup warning left an empty development-package directory; a second prune completed cleanly. Development tool entry points were absent afterward. The pruned host passed **10 three-browser collaboration groups**, durable protocol convergence, image retrieval and hard-restart recovery. A Node resolution guard rejected fallback to the main workspace's node_modules, including in application workers. The test used a local authenticated replica set and the same compiled frontend; it does not certify Render Linux or Atlas 8 execution. Evidence: `.cache/render-preparation/release-build.log`, `prune-confirm.log`, `pruned-runtime.log`, `.cache/free-tier-render-pruned/results.json` and its `browser/results.json`.

`render.yaml` also passed local validation against Render's published draft-2020-12 JSON schema. This checks Blueprint structure, not account permissions or service provisioning. No project dependencies were added for validation; the CLI and schema were confined to the workspace cache.

No Render service has been provisioned, no Brevo credential has been supplied, and no Atlas application connection has been tested. The earlier Atlas cluster remains active, but its database user and Render outbound-IP rules are outstanding. Public readiness, cloud latency, inbox delivery, backup restoration and cold-start behavior must be checked after those account steps. See the [setup and acceptance guide](render-brevo-deployment.md).

## Earlier Oracle + Atlas deployment access check — December 21, 2026

Both consoles initially displayed sign-in pages. After the user signed in to Atlas, the cluster creation form was explicitly switched from paid M10 to Free, named `syncteam`, and set to AWS Mumbai. Sample data and automatic user/IP setup were disabled. The overview subsequently displayed **ACTIVE**, **FREE**, MongoDB **8.0.40** and “Your cluster is ready to use!” No database credential or IP access rule was added by this pass. Oracle signup remains at address and payment/identity verification; no VM, application connection or public URL exists yet. The `3caafb0` source archive was generated from Git inside `.cache/deployment/oracle/`, and its SHA-256 was recorded in private `.data/oracle/` state. No local server/database state was changed and no hosted performance or full deployment success is claimed. See the [deployment record](oracle-atlas-deployment.md). No application code changed or previously passing functional suites were rerun for these account/resource steps.

## Final website verification — December 21, 2026

The [detailed feature/latency report](final-qa-2026-12-21.md) and [public-safe machine-readable results](final-qa-results.json) record this review. Typecheck, lint, all workspace builds, five database-startup cases, clean lockfile installation and both full/production dependency audits passed. The final suite passed **155 tests in 18 files** with **84.70% line, 82.07% statement, 81.86% function and 73.73% branch coverage** under the updated coverage engine. A separate **10,000-run four-replica convergence** check passed. Thresholds and audit severity were preserved.

The final coverage run also passed without loading a private `.env`. A forced-delay first-join regression reproduced HTTP 503 before the fix; sharing the in-flight local ownership claim fixes it, and all 17 coordinator tests pass. All 11 rebuilt distributed HTTPS groups passed, including 100 boards/400 sockets and the 2,000-object board. That functional run shared the workstation with coverage and recorded **3,116.04 ms P95 ACK**, retained separately from sequential timings. Evidence: `claim-race-before.log`, `claim-race-after.log`, `coverage-post-claim.log` and `admission-regression/results.json` in the final QA cache. Durable ACK/fencing requirements were preserved; admission rejection diagnostics exclude credentials and tickets.

An isolated post-fix three-minute native three-user repeat passed all gates: **1,080 edits / 2,160 receiving draws**, zero misses, mean **238.88 ms**, P95 **335.47 ms**, P99 **349.87 ms**, with durable replay/restart. Average application CPU was **0.0772 cores**, peak RSS **159.02 MiB**. It ran after coverage/load generators closed; it does not repeat the earlier 15-minute renewal or one-hour offline durations. Evidence: `.cache/render-atlas-post-claim-dec21/results.json`.

The first GitHub Linux attempt found a private-environment dependency in the new cleanup fixture (153/154 tests passed). The fixture now generates an ephemeral test secret and pins its own scheduler/provider settings. The full 154-test coverage run subsequently passed with dotenv loading an empty workspace file and no inherited JWT secret; typecheck and lint also passed. The application still refuses a missing/invalid server secret. Evidence: `.cache/final-qa-2026-12-21/github-linux-first.log` and `coverage-without-private-env.log`.

A later Windows run exposed a repeated-restart fixture bug: signal-terminated processes with null exit codes could be selected again, producing a duplicate listener and `EADDRINUSE`. The helper now selects a live/non-killed process, and the Redis-outage test asserts changed node identities after repeated restarts. All 11 distributed groups then passed locally with the unchanged 400-socket workload and zero load errors. Repeat heavy-load durable-ACK P95 was **1,326.83 ms**, so that separate workload still does not consistently meet one second. Evidence: `github-windows-second.log`, its downloaded server logs and `restart-regression/results.json` under the final QA cache.

All **17 compact HTTPS browser suites**, three distributed browser suites, final dashboard tests in all three engines, and account/OAuth-mock/comment/image/monitoring checks passed. Final compatibility passed eight groups per engine and five reloads each; an additional ten-reload WebKit probe passed. **45 desktop/phone page and popup states** had zero axe violations or positive horizontal overflow. An earlier WebKit fetch/access-control failure was not reproduced in the isolated or final repeated runs; its cause remains undetermined and its evidence is retained.

The three-user 15-minute native-input trial completed **5,400 edits / 10,800 remote draws**, zero misses, mean **243.06 ms**, P95 **343.25 ms**, P99 **355.90 ms**, including in-place session renewal and durable restart recovery. A full **3,600-second offline** test completed 5,000 native operations and nine offline reloads, then converged with two online peers. Capacity refusals preserve local edits, but waiting for an idle compact room took **62.26 seconds**. Bounded compact probes measured **636–660 ms P95**; distributed probes measured **253 ms P95** with 100 background sockets and **560 ms** with 400. The separate 400-socket overlapping-write backend probe converged at **1,002.32 ms P95 ACK**.

The review fixed and regression-tested menu focus, modal/background keyboard isolation, nested confirmations and accessible names/landmarks. All final functional checks passed within the supported profiles. Rendering measured roughly 50–58 draws/second rather than uniform 60 fps. Live host/Atlas/email/OAuth, real devices, off-host backups and external alerts still require deployment checks. The compact four-room/16-socket/64-MiB limits remain; comment editing/threaded replies remain absent. No public deployment or local Docker run was performed. Detailed passing and failed-attempt evidence is retained under `.cache/final-qa-2026-12-21`, with long performance trials in `.cache/render-atlas-final-qa-dec21` and `.cache/free-tier-final-qa-dec21`.

## CI production-audit remediation — December 21, 2026

`npm audit --omit=dev --audit-level=high` now completes with exit code 0 and **zero production vulnerabilities**. A separate clean production `npm ci` from the updated manifests/lockfile, with no local prefix environment override, installs MongoDB 7.10.1, passes the same audit and emits no project-prefix warning. semver resolves to patched 7.8.6, with development-only 6.x copies patched to 6.3.2. The production audit threshold and CI checks were retained.

TypeScript, ESLint, all **151 tests across 18 files with coverage**, and all workspace production builds/client-secret scan passed. Backend coverage is **88.1% lines/statements, 92.12% functions and 81% branches**, exceeding the existing enforced thresholds. All **five local-startup tests** passed, including transactional persistence through a database restart and rejecting an unrelated occupied port without modifying that server. MongoDB server 7.0.24 remains pinned; the upgraded helper downloads and validates its executable in the separate workspace cache rather than replacing the legacy executable used by the running development database.

All **11 distributed production HTTPS groups** passed with load checks enabled: routing/cookies/access controls, private images across replicas, coordinator/Redis interruption, killed-server recovery, malformed input bounds, logout/throttling, backup restoration, 100-board/400-socket convergence and the chunked 2,000-object board. The compact HTTPS smoke, three-users and p2 browser suites also passed (**27 workflow groups**), covering live text/object edits, durable recovery, offline reload/reconnect, board/workspace actions, guests, comments and export/import. No uncaught browser errors were reported, and owned fixtures were closed.

Evidence: `.cache/dependency-fix/production-audit.json`, `clean-install.json`, `audit-summary.json`, `browsers/results.json`, `.cache/production-verification/results.json` and `.cache/coverage/backend/coverage-summary.json`. This stage fixed the production dependency gate; its full audit still reported 16 development-tool advisories (four critical), subsequently resolved in the final website review above. No forced audit upgrade, audit exclusions, integrity-check bypass, database schema change, public deployment or local Docker run was used.

## README refresh and publication validation — December 18, 2026

The README now describes the interactive homepage, rotating Brainstorm/Flowchart/Sprint planning templates, saved-canvas browsing, account-provider state and the implementation layers without local installation or startup instructions. Four fresh captures show the current homepage, a seven-canvas dashboard, its phone layout and three real editors sharing a launch-plan canvas. The images use isolated demonstration accounts and boards rather than a public deployment.

The full `npm run check` completed successfully: TypeScript, ESLint, all 18 test files and all workspace production builds/client-secret scan. The ten-group native three-user HTTPS browser regression passed, including simultaneous text/object edits, offline reload/reconnect and identical durable recovery. A separate shared launch-plan capture verifies three participants and twelve synchronized objects after native text edits. All screenshots were visually reviewed. Evidence: `.cache/readme-refresh/capture.json`, `collaboration-capture.json`, `three-users/results.json` and `docs/images/readme/`. Screenshot fixtures were closed and the original PRD was preserved. Repository visibility remains public per the user's explicit clarification.

The public staged-file review found no configured secrets, credential material or local tool/cache/database files, and all README media/document links resolve. The separate production dependency audit still reports the existing critical MongoDB and moderate semver advisories; the suggested MongoDB fix is a major driver upgrade. This is an unresolved release/CI audit gate, not a passing part of `npm run check`. Dependency versions were preserved in this documentation-and-publication pass. Evidence: `.cache/readme-refresh/staged-scan.json` and `dependency-audit.json`.

## Full-stack QA and measured performance — December 18, 2026

The full check passed 151 tests across 18 files, TypeScript, ESLint and all workspace builds. All 17 compact HTTPS browser suites and five account/OAuth/comment/image/compatibility suites passed, including Chromium, Firefox and WebKit compatibility. Nine distributed HTTPS backend groups passed. A separate targeted keyboard probe reproduced Options → Enter → Tab advancing to the next card while the menu stays open. The production npm audit reports one critical package entry (mongodb) and one moderate (semver). Three editors at six total edits/second on 200 objects for 180 seconds produced 2,160 receiving draws with zero misses, P95 336.20 ms and P99 349.39 ms, 0.0754 mean app CPU cores and 157.42 MiB peak RSS. A 500-object/60-second protocol run acknowledged all 360 edits with P95/P99 291.64/311.07 ms and 0.0801 mean cores. Hardware-accelerated Chromium pan/zoom at 2,000/10,000 rectangle-text objects produced 51.73–56.55 active draws/second. A missing TypeScript loader on the first rendering invocation was corrected and the retry passed. All fixtures completed and were closed. Public deployment, Internet latency, hosted CPU quotas, physical devices, real provider/email delivery and long session endurance were not established by this review.

See the [full QA report](qa-audit-2026-12-18.md) and [machine-readable evidence](../.cache/qa-dec18/summary.json).

## Earlier optical end of the right fade — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan, formatting and diff checks passed. All **22 Chromium dashboard groups** passed against an isolated compact production HTTPS fixture, with no uncaught page errors. Desktop and phone screenshots were visually reviewed: the desktop/tablet neighboring-card strip now reaches full transparency before the search field's right border, while phones retain their existing narrower preview fade. First/middle/last states, five responsive widths, scrolling direction, page counts, card sizing/hover, menus and navigation retain their passing checks. The CSS mask is the only application behavior changed in this pass.

Evidence: `.cache/right-fade-finish/chromium/dashboard/results.json` and responsive screenshots; the [review gallery](design-review.md) is refreshed. The owned fixture was closed and the existing development server retained. Other browser engines and backend tests were not rerun for this small mask adjustment.

## Native vertical scrolling, optical fade and theme counter — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan, formatting, script syntax and diff checks passed. All **64 dashboard groups** passed across Chromium (22), Firefox (21) and WebKit (21) on isolated compact production HTTPS fixtures, with no uncaught page errors. In a 700-pixel-high viewport, wheel-down and wheel-up over a canvas card both move the document while shelf `scrollLeft` stays zero. A separate horizontal wheel gesture moves the shelf continuously. Firefox's driver separates those native wheel gestures by its wheel-target transaction interval. Mouse dragging, horizontal touch swiping, arrow buttons and keyboard navigation retain their passing checks.

The counter is verified to inherit the heading's font family and render at 14 pixels/weight 600 in the existing muted color. Desktop/tablet measurements verify the shelf's six-pixel optical edge allowance relative to the right-hand template card; the main column positions and 90% card sizing remain unchanged. First/middle/last/two-page and 320/390/768/1024/1440-pixel captures were reviewed, including the narrower phone fade. Existing card containment, previews, page counts, filtering, menus, profile actions, creation, recency, rotation and slide transitions continue to pass.

Evidence: `.cache/dashboard-scroll-fade/{chromium,firefox,webkit}/dashboard/results.json`, responsive captures and the refreshed [review gallery](design-review.md). Owned fixtures were closed; the existing development server was retained. No backend unit, public deployment or capacity tests were rerun for these scoped dashboard changes.

## Dashboard card alignment and page counter — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan, formatting, browser-script syntax and diff checks passed. All **64 dashboard groups** passed against isolated compact production HTTPS fixtures: Chromium (22), Firefox (21) and WebKit (21), with no uncaught page errors. Desktop/tablet checks measure the first card against both the canvas heading and featured-template left edge, and verify matching column positions between rows. Screenshots were visually reviewed at desktop, tablet and phone sizes.

The muted page count is measured to sit before the previous/next buttons. Fourteen canvases show 1/2/3 of 3 on desktop, with six/six/two visible cards; a seven-canvas filtered list shows 1/2 of 2 and its single final card remains visible. Manual continuous scrolling and Home/End update the active page, filtering resets it, and single-page/empty results remove the paging group. Across 320/390/768/1024/1440-pixel widths the denominator follows the two/four/six-card page size and resets correctly when resized. Existing page arrows, real adjacent-card fades, hidden scrollbar, wheel/drag/touch input, 90% sizing, hover containment, profile/menu actions, creation, recency and page slides retain passing checks.

Evidence: `.cache/dashboard-alignment/{chromium,firefox,webkit}/dashboard/results.json`, `two-page-layout.json`, first/middle/last/two-page captures and responsive screenshots. Current alignment examples are in the [review gallery](design-review.md). Owned fixtures were closed and the existing development server retained. This checks local production-build UI behavior; backend unit tests, public deployment and load capacity were not rerun for this change.

## Gentler side-template hover — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan, formatting, script syntax and diff checks passed. All **21 Chromium dashboard groups** passed against an isolated compact production HTTPS fixture, with no uncaught page errors. The updated browser checks exercise both side templates across all three featured states and at 320/390/768/1024/1440-pixel widths. They measure a positive, subtle lift and verify that the illustration background and every visible SVG rectangle, text and path stay inside the card. Hover screenshots for Brainstorm, Flowchart and Sprint planning were visually reviewed. Featured-template peeks, saved-card peeks, rotation, creation, scrolling, menus and navigation retain their existing checks.

Evidence: `.cache/side-template-hover/chromium/dashboard/results.json` and `side-template-*-hover.png`. The owned fixture was closed. This scoped CSS adjustment was rerun in Chromium; other engines and backend unit tests were not rerun.

## Rotating template workspace dashboard — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan, formatting and diff checks passed. The compact production HTTPS dashboard driver passed **61 browser groups** across Chromium (21), Firefox (20) and WebKit (20), with no uncaught page errors. It checks the reference layout, one top-right blank-canvas action, exactly three template actions, per-visit rotation across three reloads, unchanged spotlight during search/filter rerenders, foreground/connected-art hover motion and the retained account-menu-only settings entry. Five widths (320, 390, 768, 1024 and 1440 pixels) retain readable cards and no document-wide horizontal overflow.

Fourteen saved canvases now occupy six/six/two desktop slots without a creation tile. Exact page arrows, two faded real neighboring cards at each available edge, hidden shelf scrollbar, continuous wheel/trackpad/mouse/keyboard input and a native Chromium touch swipe pass. Search clears stale pagination when the shelf disappears, and Clear search restores it. Card scale, readable titles, persisted thumbnails, menus, rename/archive/unarchive, recency, profile keyboard interactions, real logout/retry and both slide directions remain covered. WebKit's logout fault-injection context blocks service workers only to keep interception deterministic; production service-worker behavior is unchanged.

The new HTTPS **dashboard-templates** driver passed all **four functional groups** in Chromium. Brainstorm creates four objects, Flowchart nine (including three attached connectors), and Sprint planning thirteen (three columns with headings and six task notes plus a board heading). Every template journals, creates a loaded thumbnail and reopens after reload with the same object IDs and no duplicate seeding. A Sprint note is edited through the actual canvas text editor; a rectangle is created, undone and redone, and both edits survive reload. Return controls, browser Back, reload and a subsequent real password sign-in each advance the spotlight exactly once. The stored rotation is local to this browser/account, not synchronized between devices.

The compact HTTPS **home-invites** (five groups), **p2** (nine) and **smoke** (eight) regressions also passed in Chromium. These cover sidebar invitations/acceptance/decline/cancellation, workspace selection and board actions, guest permissions, comments, minimap/follow, auto-layout, PDF/JSON, multi-user edits and offline reload/reconnect. A stricter full-viewport invitation check at 320 pixels exposed two pixels of clipping: the stable scrollbar gutter shrinks the root's bounding box while `clientWidth` remains unchanged. Sidebar surfaces now use the smaller available root width. The final desktop/320/390 checks pass with the complete inbox and acceptance controls in view, and the body portal avoids sidebar clipping.

Desktop/phone, all three spotlight hovers, invitation and edited-Sprint screenshots were visually reviewed. Evidence: `.cache/dashboard-redesign/{chromium,firefox,webkit}/dashboard/results.json`, `chromium-final/dashboard-templates/results.json`, `chromium-final/home-invites/results.json`, `chromium/p2/results.json`, `chromium/smoke/browser-results.json` and screenshots. The [review gallery](design-review.md) contains current dashboard captures. Owned test fixtures were closed; the existing development server was retained. All storage remains under `D:\SyncTeam`. This validates the exercised UI and durable template workflows on local production-build HTTPS fixtures; backend unit tests, public deployment and crowd-capacity measurements were not rerun for this redesign.

## Removed duplicate sidebar account shortcut — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan, formatting and diff checks passed. The compact HTTPS dashboard navigation run passed all **12 Chromium groups**. It verifies that the duplicate sidebar button is absent, the avatar remains anchored near the bottom at 1440/390/320-pixel widths, and Account settings remains visible in its in-viewport menu. Account navigation, keyboard dismissal/focus, creation, recency, page transitions and explicit sign-out/retry also pass. Desktop and phone screenshots were reviewed. Evidence: `.cache/sidebar-account/results.json`, `dashboard/results.json` and `sidebar-*.png`. The fixture was closed and the development server retained. No backend unit or public deployment tests were rerun for this UI removal.

## Faded adjacent canvas cards and hidden shelf scrollbar — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan, script syntax and diff checks passed. The compact HTTPS dashboard suite passed **61 browser groups** across Chromium (21), Firefox (20) and WebKit (20), with no uncaught page errors. Tests measure two partially visible real cards at the right edge on the first page, both edges on a middle page, and the left edge on the last page. They verify the corresponding mask states and hidden scrollbar, including five responsive widths (320, 390, 768, 1024 and 1440 pixels). Filtering to a single-page result removes both cues and paging controls.

Thirteen saved canvases plus the first creation card retain their five/six/two saved-card paging, with short final pages stacked for the two edge previews. Next/previous movement remains exactly one responsive page. Wheel/trackpad, mouse dragging, Home/End and arrow keys pass; a native Chromium touch swipe also passes without accidentally opening a card. Card sizes, typography, thumbnails, hover artwork, menus, profile actions, creation, recency, reload and page-slide checks also pass. The body-portalled menus remain above the masked shelf.

First/middle/last and phone screenshots were visually reviewed. WebKit's existing injected logout-error check initially bypassed request interception; blocking service workers in that UI test context made the failure injection reliable, and the full rerun passed. Production service-worker behavior was not changed. Evidence: `.cache/dashboard-peeks/results.json`, per-engine `dashboard/results.json`, `review/*` and the [review gallery](design-review.md). Owned fixtures were closed and the development server retained. No backend unit, offline, public-hosting or capacity claim is made for this presentation change.

## Linked provider state and future sign-in — December 18, 2026

All **27 account integration tests** passed against a real local MongoDB replica set, including new tests for authenticated/provider-only connection listing, cross-user isolation, revoked-session rejection, Google/GitHub linking to an existing password account, same-user/same-canvas access on later provider login, preserved password login, and cancellation without an identity write. Existing OAuth-only signup, email mismatch, unverified provider email, PKCE, browser binding and replay checks also pass. Cookie-authenticated test requests include the required Origin header; CSRF protections were retained. TypeScript, ESLint, all workspace production builds, the client-secret scan and diff checks passed.

The expanded HTTPS OAuth browser suite passed **14 groups** in Chromium, seven per provider. Verified password accounts are seeded as fixture data; the browser then performs real password sign-in, creates and journals a rectangle on an owned canvas, cancels and retries linking, and checks the actual MongoDB provider-to-user mapping. Linked controls are disabled, gray, and contain exactly the same pixel-icon markup as the sign-in controls. A raw pointer click on a disabled linked control starts no linking request. Desktop and 390-pixel phone captures fit without horizontal overflow. Reload and a failed connection-read/retry retain authoritative state.

After signing out and restarting the production host, each provider login returns to the same user ID and saved one-object canvas, without a duplicate user, using Secure/HttpOnly cookies and no URL token. Ordinary password sign-in still opens that same canvas and its hash is unchanged. Public cancellation and cancelled linking show usable errors in their respective pages. No uncaught browser errors occurred; screenshots were visually reviewed.

Evidence: `.cache/oauth-connections/browser/results.json`, linked-account screenshots and `tests/account-auth.test.ts`. This is real browser/HTTPS/cookie/MongoDB verification with isolated provider authorization and token/profile mocks, not live Google/GitHub consent. The fixture uses a higher test-only auth limit for its repeated flows; product limits were unchanged. Owned test services were closed and the development server retained. The [review gallery](design-review.md) includes the linked states.

## Dashboard priorities: creation, readability and profile — December 18, 2026

TypeScript, ESLint and the web production build/client-secret scan passed. Browser driver syntax and diff checks passed after replacing the removed Blank-template entry with the existing creation card. The final compact production HTTPS **dashboard** and **p2** suites passed all **29 Chromium groups** (20 and nine), with no uncaught page errors.

Dashboard checks verify one dotted creation card, exactly two illustrated templates named Brainstorm and Flowchart, first-slot placement, blank creation, recency updates and persistence. Rendered title/metadata sizes measure 15.75/12.6 pixels at the 90% card scale; search measures 14 pixels. Loaded blank covers are shallower than drawing previews. Five widths (320, 390, 768, 1024 and 1440 pixels) retain readable cards, continuous paging, hover artwork and no document-wide horizontal overflow.

Opening the avatar sends no logout request. Enter, arrows, Home, Escape with focus restoration, Tab exit and the Account settings action pass. Menu items remain inside the viewport and are hit-tested near all four corners at each width. Visual review found an initial phone stacking problem; a body portal fixed it, and the final screenshots and hit tests pass. An intercepted failed logout leaves a visible retryable error; a real successful retry revokes the session and protected navigation requires sign-in. The p2 suite also validates board/workspace actions across sign-out/sign-in, guests, synchronization, comments, minimap/follow and exports/imports.

Desktop/phone screenshots were visually reviewed, including shallow blank covers and the profile menu. Evidence: `.cache/dashboard-priorities/chromium/results.json`, per-suite reports, `review/*` and the updated [review gallery](design-review.md). Owned fixtures were closed and the existing development server retained. Only Chromium was rerun for this pass; no backend unit, public deployment or load-capacity claim is made. The other review items remain deferred according to the user's selected scope.

## Creation card first, latest canvas second — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan, formatting and diff checks passed. The compact production HTTPS dashboard suite passed all **17 Chromium groups**. It verifies a single dotted plus card in the first slot and no header creation button, including empty and filtered lists. Thirteen saved canvases occupy five, six and two slots across three desktop pages; the creation card uses the remaining first-page slot. Five responsive widths retain 90% card sizing, two-row paging and no document-wide horizontal overflow. Continuous wheel/drag/touch scrolling, menus, hover artwork and page transitions still pass.

The creation card opens a synchronized blank canvas. Returning places the new saved canvas immediately after creation; it remains there after reload. A real rectangle edit on an older flowchart journals successfully and moves that canvas into the second slot, also after reload. The browser test waits for the existing list to load before comparing saved-card counts. Desktop and phone screenshots were visually reviewed. Evidence: `.cache/dashboard-create-card/results.json`, `dashboard/results.json` and screenshots. The fixture was closed; the existing development server was retained. No backend unit tests or public deployment tests were rerun for this dashboard change.

## Restored canvas creation option — December 18, 2026

TypeScript, ESLint, the web production build/client-secret scan and formatting checks passed. The compact production HTTPS dashboard suite passed all **16 Chromium groups**. The restored button is visible on empty and populated dashboards and stays in view at five widths (320, 390, 768, 1024 and 1440 pixels). Clicking it from a populated list opens a synchronized, empty canvas; returning adds a saved card, and that card survives reload. Existing six-card paging, continuous scrolling, hover artwork, menus, 90% sizing and page transitions also passed. Desktop and phone screenshots were visually reviewed. Evidence: `.cache/dashboard-create/results.json` and `dashboard/results.json` with screenshots. The fixture was closed and the development server retained. No backend unit tests or public deployment tests were rerun for this UI restoration.

## Dashboard card sizing and invitation panels — December 18, 2026

TypeScript, ESLint, the web production build and the client-secret scan passed. The dashboard HTTPS browser suite passed **43 groups across Chromium, Firefox and WebKit**, including six/six/one paging for thirteen persisted canvases, continuous wheel/drag/touch scrolling, portalled menus, hover artwork, page transitions and reduced motion. All five responsive widths (320, 390, 768, 1024 and 1440 pixels) fit without document-wide horizontal overflow. Thirty-nine card measurements cover saved canvases, templates and empty-state creation; rendered sizes match the 90% target within three CSS pixels of native border/text rounding.

The Chromium invitation suite passed all **five groups** with two independent accounts: pre-signup invitations survive reload, acceptance joins a real collaborative canvas, new invitations appear while editing, decline denies access and owner cancellation clears the badge. Additional appearance checks confirm mint controls, the dashboard label, the canvas bell with its pending badge, and the absence of both removed lines. Dashboard and canvas inboxes were checked on desktop and phone, and screenshots were visually reviewed.

The size comparison holds dashboard width fixed while measuring so a scrollbar appearing at full size cannot change the available space in WebKit. A Firefox animation snapshot sampled after completion during concurrent fixture startup; its sequential rerun passed without application changes. These were test-measurement adjustments. Final evidence is in `.cache/dashboard-invitations/results.json`, per-engine `dashboard/results.json`, `chromium/home-invites/results.json` and the updated [review gallery](design-review.md). Fixtures were closed; the existing development server was retained. Backend unit tests were not rerun for these scoped presentation changes. This is local production-build HTTPS verification, not a public deployment or capacity test.

## Auth returns and toolkit column spacing — December 18, 2026

TypeScript, ESLint and the web production build/client-secret scan passed. All **24 navigation groups** passed across Chromium, Firefox and WebKit (eight each). Tests measure outgoing/incoming transforms at the actual animation midpoint, exercising sign-in and sign-up home controls, browser Back/Forward and reduced motion, together with the existing canvas-return/interruption cases.

All **18 toolkit groups** also passed (six per engine), measuring **60 responsive layouts** across desktop/tablet/phone and short landscape windows. The test checks 28-pixel desktop/20-pixel phone gutters, visible shape/attached-arrow/multi-selection controls, no toolkit scrollbar, no undo/zoom collision and matching map/zoom widths. The narrow alignment-button sizing and left-control clearance were corrected after initial checks found clipping/overlap. WebKit layout measurements wait for the panel animation to finish instead of sampling a partially scaled frame. Screenshots were visually reviewed.

The compact HTTPS **smoke** and **p1-canvas** suites also passed, including offline reload/reconnect, permissions, shape-library dismissal, drag/resize panel visibility, groups/guides, presence and checkpoint restore/undo. Evidence: `.cache/auth-toolkit/summary.json`, `results.json`, `navigation/*/dashboard/results.json`, `regressions/results.json` and screenshots. Current auth-return midpoint and toolkit captures are in the [review gallery](design-review.md). Fixtures were closed and the development server retained. No new backend/unit coverage or public-hosting claim is made for these UI changes.

## Reverse canvas return slide — December 18, 2026

TypeScript, ESLint and the web production build/client-secret scan passed. The existing dashboard driver now has direction-aware motion checks and a navigation-only mode. All **18 focused groups** passed across Chromium, Firefox and WebKit (six each), against isolated compact production HTTPS fixtures.

The test pauses the actual outgoing/incoming root pseudo-element animations at 210 ms and measures their transform matrices. Return navigation has positive outgoing X and negative incoming X, opposite the forward direction; both layers remain fully opaque and retain the 420-ms duration. The desktop back arrow and phone-layout SyncTeam logo both passed. Browser Back/Forward select the correct direction, Back during an unfinished opening keeps the requested dashboard route and clears transition state, and reduced motion prevents both forward and return animations. No uncaught page errors occurred.

The compact HTTPS **smoke** and **p2** suites also passed, covering account/dashboard flows, editing, sharing, guest viewing, workspace/board actions, history, comments, minimap/follow, exports/imports and offline reload/reconnect. Midpoint screenshots were visually inspected. Evidence: `.cache/canvas-return/results.json`, per-engine `dashboard/results.json`, `regressions/results.json` and the [return midpoint](images/theme/canvas-return-midpoint.png). Fixtures were closed and the development server retained. This pass validates navigation/UI behavior, not public hosting or capacity.

## Canvas shelf and template motion — December 17, 2026

**147 tests across 18 files**, TypeScript, ESLint, all workspace production builds and the client-secret scan passed. Existing SVG export tests still pass after the shared thumbnail-padding constant was introduced. The permanent dashboard suite is registered in the HTTPS regression runner and supports Chromium, Firefox and WebKit.

All **22 focused browser groups** passed: eight in Chromium, seven each in Firefox/WebKit. Thirteen real, persisted boards produce desktop pages of six, six and one. Buttons move one page and disable at edges; vertical mouse-wheel and horizontal trackpad-wheel events, direct mouse dragging and keyboard navigation move the shelf without mandatory snapping or accidental board opening. A trusted native touch swipe also passed on the Chromium phone viewport. Search resets paging, exactly six desktop matches hide paging controls, and empty results retain creation. Body-portalled menus rename/archive/unarchive through the real APIs, and the extra Chromium pass checks menu positioning on the second page.

Saved-thumbnail colored pixels were measured above the card border, along with all three brainstorming note bounds, matching raised shadows. Five widths (320, 390, 768, 1024, 1440) fit without document-wide horizontal overflow. Template creation and saved-card opening exercise the shared page-slide code; reduced motion disables slides and hover motion. No uncaught page errors occurred.

The compact HTTPS **smoke, p2, canvas-assets and home-preview** suites also passed, covering account entry, board/workspace CRUD, sharing and guest permissions, comments, image upload/transparent thumbnails, minimap/follow, offline reload/reconnect, exports/imports and the restricted landing demo. Desktop/mobile captures were visually reviewed and saved in the [review gallery](design-review.md). The seven-board populated gallery uses a fixture-only MAX_ACTIVE_ROOMS=16 override so all demonstration rooms can remain warm; the product's compact capacity defaults were not changed. This is UI/functional verification, not public hosting or load-capacity validation.

Evidence: `.cache/dashboard-layout/quality.log`, `build.log`, `quality.json`, per-engine `dashboard/results.json`, `regressions/results.json` and screenshots. All fixtures were closed; the development server was retained.

## Dashboard banner removal — December 17, 2026

TypeScript, ESLint and the web production build/client-secret scan passed. Existing compact production HTTPS **smoke** and **p2** suites passed after their canvas-creation selectors were updated to the existing A blank canvas starter. Smoke checks that the welcome block is absent and the starter section is visible. Account entry, template/blank creation, workspace and board CRUD, sharing, guest access, comments, offline sync/reload and the other existing scenarios remain covered. No new unit tests were added for this UI removal.

Desktop and 390-pixel phone screenshots were captured and visually reviewed for both empty and populated dashboards. A real nine-object flowchart was saved, its thumbnail decoded, and the populated dashboard captured without the removed banner. The [review gallery](design-review.md) has updated dashboard screenshots. Evidence: `.cache/dashboard-banner/https/results.json`, suite reports and screenshots. Fixtures were closed and the development server retained.

## Warmer canvas background — December 17, 2026

TypeScript, ESLint and the web production build/client-secret scan passed. The existing compact HTTPS **canvas-layers** and **canvas-tools** suites passed all 13 browser groups: overlapping layers and rendered object colors, undo/redo, peer sync/reload, grid visibility and snapping, flowchart tools, text, arrows/lines and touch drawing. No additional unit tests were added for this scoped CSS color adjustment.

The production-build screenshot was visually inspected: warmer drawing paper with the existing cream panels and unchanged colored artwork. Evidence: `.cache/canvas-warmth/https/results.json`, suite reports and screenshots. The [canvas screenshot](images/theme/canvas.png) and [layer screenshot](images/theme/canvas-layers.png) show the updated paper. Fixtures were closed and the development server retained.

## Single-layer stacking — December 17, 2026

The complete quality command passed: **147 tests across 18 files**, TypeScript, ESLint and all workspace production builds, including the client-secret scan. Eight new shared-model regression tests cover both directions, repeated clicks, no-op boundaries/missing selections, all 32 selection subsets in each direction, stable contiguous selections, undo/redo with a remote property edit, and legacy missing/duplicate/stale ordering entries.

The new permanent **canvas-layers** compact production HTTPS suite passed all **five browser groups** with two separate Chromium accounts. Three offset, overlapping mint/yellow/pink rectangles reproduce the reported stack. Assertions inspect both rendered object order and actual canvas pixels: sending the top object backward exposes the middle yellow rectangle while retaining the bottom mint rectangle below it. Bringing it forward restores the pink top object. The bottom object needs two forward clicks to become topmost, with independent Undo/Redo steps. Boundary clicks leave the order unchanged; multiple selections retain their internal order. JSON exports, live peer rendering and both accounts' reloads preserve the resulting stack. No uncaught page errors occurred.

Evidence: `.cache/canvas-layers/quality.log`, `quality.json`, `https/results.json` and the [overlapping-layer screenshot](images/theme/canvas-layers.png). The browser suite is registered in the HTTPS regression runner, and the existing canvas audit now asserts three-object single-step ordering. Test fixtures were closed, and the development server was retained.

## Canvas controls, responsive toolkit and clipped scrolling — December 17, 2026

The full quality command passed: **139 tests in 17 files**, TypeScript, ESLint and all workspace production builds. Typecheck/lint were repeated during final UI validation; the final web build/client-secret scan also passed.

All **18 focused browser groups** passed over Chromium, Firefox and WebKit (six per engine), using an isolated compact production HTTPS fixture. Each engine checks seven base viewports from 320×568 through 1440×900, including 844×390 landscape. Attached-arrow routing/anchors and multi-selection arrangement/auto-layout are checked at five sizes each; minimap layouts at three sizes bring the total to **20 measured layouts per engine**. Controls remain inside the expanding toolkit without a scrollbar; undo, tools, zoom and map do not overlap in these layouts. The map and zoom bar match toolkit width. A narrow Arrange selector overflow and cramped compact spacing found during testing were corrected.

Other checks cover the removed captions/footer, actual clickable SyncTeam logo, mint/yellow invitation states, Share styling, square grid toggles, functional opacity endpoints and full-width track, menus beside their invoking buttons, and bounded scroll regions inside rounded shortcut/share/workspace dialogs. A short 390×360 shortcut dialog scrolls to the end. Native scrollbars retain the existing theme and platform visibility/shape fallback. No uncaught page errors occurred. Screenshots were visually reviewed.

The eight compact HTTPS regression suites **canvas-tools, canvas-fixes, p1-canvas, p0, p2, smoke, three-users and canvas-assets** passed. Coverage includes drawing/snap/resize, text and formatting, connected arrows and lines, SVG/PDF/JSON exports, history restore/undo, comments, minimap/follow, permissions, persisted uploaded images, three simultaneous users and offline convergence. Later adjustments were limited to responsive spacing/animation and were covered by the final focused browser pass.

Evidence: `.cache/canvas-chrome/results.json`, `quality.json`, `https/results.json` and screenshots. The [review gallery](design-review.md) includes the updated canvas controls. Fixtures were closed; project artifacts stayed in D:\SyncTeam. This is local HTTPS validation, not a public deployment or load test.

## Preview palette, focused canvas lists and themed dialogs — December 17, 2026

The complete quality command passed: **139 tests across 17 files**, TypeScript, ESLint and all workspace production builds. Two added regression cases verify server-assigned/persisted palette values, owner-only validated updates and legacy compatibility, plus transparent thumbnail paper with retained custom background and foreground object colors. Ordinary SVG exports retain their paper background. The final web build/client-secret scan, formatting and `git diff --check` also passed.

All **18 focused browser groups** passed across Chromium, Firefox and WebKit (six per engine), against an isolated compact HTTPS fixture. Tests cover all twelve preview colors, white title panels, decoded transparent thumbnail corners and visible artwork, unchanged journaled objects, stable legacy/card colors through filtering and reload, and automatic scrolling to the canvas heading in all/recent/empty-archive views.

Dialog checks include workspace creation and editor/dashboard renaming through the real APIs, disabled empty-name submission, Enter submission, Escape/Cancel without writes, trapped/restored focus, an inert background, and cancellation on browser Back. Deletion initially focuses Cancel: pressing Enter there performs no DELETE; explicit confirmation issues exactly one DELETE. Five viewport sizes, including a 390×360 short window, were checked. Long unbroken canvas names wrap inside confirmations, including resizing while the dialog is open. No native JavaScript dialogs or uncaught page errors occurred. Desktop/mobile card and dialog screenshots were visually inspected.

The compact production HTTPS suites **p2, p1-canvas, canvas-assets, three-users and home-preview** all passed. These include workspace/board CRUD, guest viewing, live comments, history restore with local undo, uploaded image thumbnails, concurrent three-user drawing/text/dragging, offline reload/merge and the restricted landing preview. All test data stayed in isolated fixtures under the project folder; fixtures were closed and the development server retained. The PRD and dependency manifests were unchanged. No public hosting or live-provider validation is claimed.

Evidence: `.cache/card-dialogs/results.json`, `https/results.json`, `build.log`, screenshots, the updated browser drivers and new unit/integration cases. The [review gallery](design-review.md) and [machine-readable summary](theme-verification.json) include the current card design and themed workspace/deletion dialogs.

## Dashboard refinement and native square scrollbars — December 17, 2026

All **15 focused browser groups** passed (five each in Chromium, Firefox and WebKit) against an isolated compact production HTTPS fixture. They verify that the marked dashboard sections are absent; saved cards match starter outlines, corner geometry and desktop preview heights; title panels use stable theme colors; and filtering does not recolor a canvas. A real nine-object flowchart was journaled, its thumbnail decoded and checked for colored pixels, and its persisted preview objects compared before/after the UI operations. The artwork remained unchanged.

Menu bounds and selector containment passed at **six viewport sizes per engine**, including 320px phones and a 480px-high desktop window. Tests cover long workspace names, Escape dismissal with focus restoration, outside clicks and a real move to Personal canvases followed by workspace filtering. Native scrollbar styles match between landing and dashboard. Chromium/WebKit report 14px detailed native styling with zero thumb radius; Chromium's standard color override is explicitly reset so the detailed styling actually paints. Firefox uses its standards-based native colors and platform scrollbar shape. Wheel and Page Down passed across engines, and Chromium also passed dragging the visible native thumb. Native thumb and desktop/mobile menu/card screenshots were visually inspected.

The compact-host HTTPS suites **p2, canvas-assets, home-invites and home-preview** all passed. These cover workspace/board management (rename, archive, restore, deletion), guest access, canvas operations, image upload/placement and persisted thumbnails, invitations, restricted landing-preview interaction and moving ribbons. Typecheck, ESLint, web production build/client-secret scan, formatting and `git diff --check` passed. No backend, dependency or PRD changes were made; the full backend suite was not repeated for this frontend refinement. Fixtures were closed and the development server retained.

Evidence is under `.cache/dashboard-refinement`: `results.json`, `https/results.json`, `build.log`, screenshots and the native scrollbar crops. The [page gallery](design-review.md) now includes updated dashboard, empty/recent/archived views and option-menu screenshots. Results are also recorded in [the machine-readable summary](theme-verification.json). These are local HTTPS checks, not public-deployment or capacity validation.

## Account illustration and leftward navigation — December 17, 2026

All **45 focused checks** passed across Chromium, Firefox and WebKit (15 per engine). Desktop and mobile page clicks were sampled mid-animation: the outgoing snapshot translated left, the incoming snapshot translated from the right, and both remained fully opaque. The tests cover landing → sign-up, landing → sign-in, switching both account forms, returning home, rapid competing clicks, browser Back during an unfinished slide, normal Back/Forward, retained protected invite destinations, reduced-motion navigation and an unavailable-API fallback. No duplicate live forms or uncaught browser errors were observed.

For each account page, the illustration was checked at seven widths from 601 to 1895 pixels: the arrowhead is outside and before the pink card, vertically points toward it, and the card fits inside its panel. The removed star and paragraph are absent. Desktop end-state and paused transition screenshots were visually inspected. The existing **162 layout combinations** passed again across three engines, both entry forms, zero/one/two providers and nine phone/desktop sizes, retaining the single-screen layouts and short-screen accessibility fallback.

Production-build compact-host HTTPS suites `home-invites`, `home-preview` and `smoke` all passed, including registration, invite acceptance, live canvas delivery, offline reload/recovery, revoked access, restricted preview manipulation and uninterrupted ribbons. All **12 email verification/recovery scenarios** passed again with isolated TLS SMTP, including the real resend cooldown and protected return destination. Typecheck, ESLint, web build/client-secret scan, formatting and `git diff --check` passed. The backend suite was not repeated for this frontend routing/illustration change. No public hosting or live provider behavior was tested. Fixtures were closed and the development server retained.

Evidence: `.cache/auth-slide/results.json`, `https/results.json`, `accounts/results.json`, `build.log`, midpoint screenshots and `.cache/auth-refinement/results.json`. Account review images and the [machine-readable summary](theme-verification.json) were refreshed.

## Compact account entry forms — December 17, 2026

Sign-up/sign-in no longer render the bottom tagline, feature strip or resend-verification button. Pixel Google/GitHub symbols appear before the configured provider labels. Verification/code pages retain their resend controls.

The focused layout audit passed **162 combinations**: Chromium, Firefox and WebKit; sign-up and sign-in; zero, one or two configured providers; and nine viewport sizes from 320×568 to 1895×900. Every case had no horizontal or vertical document overflow and all form controls stayed within the viewport. Decorative SVGs do not alter accessible link names, sit left of their labels, and provider links remain keyboard focusable. An additional 320×320 check confirms a virtual-keyboard-sized viewport can scroll to required fields instead of clipping them. Desktop/mobile screenshots were visually inspected and the four account-page review images were refreshed.

All **12 email verification/recovery browser scenarios** passed against the compact production host and isolated TLS SMTP receiver, including the real 60-second resend cooldown and the standalone resend page. All **eight provider browser scenarios** passed with isolated Google/GitHub mocks (not live provider accounts): callback, secure-cookie reload, explicit account linking and cancellation for each provider. Typecheck, ESLint, the web production build/client-secret scan, formatting and `git diff --check` passed. Backend code, dependencies, the PRD and landing-page behavior were unchanged; the full backend suite was not repeated for this scoped frontend refinement.

Evidence: `.cache/auth-refinement/results.json`, `accounts/results.json`, screenshots, and `.cache/feature-work/oauth-browser/results.json`. The [page gallery](design-review.md) includes the updated sign-up/sign-in layouts. Provider availability still depends on actual configuration. The development server was kept running and isolated fixtures were closed.

## Connected-page theme — December 17, 2026

The landing-page theme was extended across the account, workspace, canvas, invitation, guest and admin interfaces. The complete route/panel inventory and desktop/phone screenshots are in [the page review](design-review.md). This is local isolated HTTPS verification of production builds, not a public deployment or Internet capacity test.

| Validation                             | Result                                                                                                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript and ESLint                  | Passed                                                                                                                                                            |
| Unit/integration regression            | **137 tests passed**, across 17 test files                                                                                                                        |
| Workspace production builds            | Passed; client bundle scan found none of the configured server secrets                                                                                            |
| Existing HTTPS browser regressions     | All **14 suites passed** after targeted reruns of updated visual assertions                                                                                       |
| Email account flows                    | **12 scenarios passed** with real browser pages, secure cookies and an isolated TLS SMTP receiver; no external provider delivery claimed                          |
| Cross-browser account/canvas workflows | **18 checks passed**: six each in Chromium, Firefox and WebKit                                                                                                    |
| Responsive page/panel review           | **26 checks passed**; 24 screen/state layouts checked at 320, 390, 768, 1024 and 1440 pixels, plus new/legacy artwork and mobile settings navigation              |
| Landing-page creator credit            | **12 checks passed** across Chromium, Firefox and WebKit; fixed hover positions, keyboard reveal, yellow text, no underline and exact external URL with no opener |

The browser regressions cover three simultaneous users, concurrent Y.Text edits, presence, local undo, offline reload/merge, authorization, invitation acceptance/decline/cancellation, guest viewing, images, comments, history, drawing/transforming, text on shapes, grid/snapping, attached arrows, layout and exports. The focused theme audit checks that the editor has no CSS zoom, new shapes use the brand defaults, and imported legacy colors survive durable reload unchanged. Visual inspection caught and corrected a clipped mobile settings button and indistinct grid toggles. Existing artwork text retains its Arial metrics.

The initial shared-model text-color default was removed after it changed the undo contract; optional legacy text color remains optional. Tests now choose the intended pink preset, decode the visible SVG grid to verify line/interior pixels and retain snapping/zoom assertions, and wait for Konva animation-frame painting before comparing label alignment pixels. Geometry, color-area and alignment thresholds were not reduced. The full unit suite and the affected browser suites subsequently passed.

The [machine-readable summary](theme-verification.json) records the results. Raw evidence is under `.cache/app-theme`: `unit-results.json`, `https/results.json` plus `https-final/results.json` (latest result per suite), `accounts/results.json`, `compatibility/results.json`, `review/results.json`, `footer-results.json` and screenshots. The small final starter-illustration path fill correction was included in the final web build and screenshot/layout pass. Formatting and `git diff --check` passed. Test fixtures were closed; the development server was retained. The PRD and dependency manifests were unchanged. Native browser dialogs/file pickers and external provider pages retain their own appearance.

## Creator-credit hover wording — December 17, 2026

The footer hover/focus text now keeps the prefix: “made with love by @snehadrigaveup.” The explicit handle underline was removed. The pixel heart/Instagram swap, yellow hover color, stable icon/text anchors, corner position and full clickable profile link remain.

All **12 focused checks across Chromium, Firefox and WebKit** passed again, including ten viewport widths per engine, fixed hover coordinates, keyboard reveal and the exact profile URL opened with no popup opener. Added assertions verify the complete hover phrase, yellow text and no underline on either the link or its label. The external response is locally intercepted; live Instagram availability is not tested. Typecheck, ESLint, the web production build/client-secret scan, formatting and `git diff --check` passed. The hover screenshot was visually inspected and homepage screenshots refreshed. Evidence is under `.cache/footer-copy` (`results.json`, `browser.log`, `typecheck.log`, `lint.log`, `build.log` and screenshots). Backend code, dependencies and the PRD were unchanged; broader backend/HTTPS suites were not rerun for this text/decoration refinement.

## Anchored creator credit and landing scrollbar — December 17, 2026

The creator credit now sits closer to the footer's bottom-right corner. Its two overlaid rows are left-aligned in the same reserved width, so the heart/Instagram icons share one position and both labels start at the same point. The shorter Instagram handle no longer pulls the visible content to the right. Phone/tablet offsets also keep the credit near the footer corner without overlapping the wordmark.

The landing page now themes its native document scrollbar with a yellow thumb, cream track and stable gutter. Native-pseudo-capable engines add the black outline and mint/pink hover/pressed colors; other engines use standards-based scrollbar colors. The `html:has(.home-page)` condition removes these styles automatically on account/editor pages, rather than replacing scrolling with a custom JavaScript control.

All **12 creator-credit checks across Chromium, Firefox and WebKit** passed again. At ten viewport widths, the link stays within the footer, remains at least 44 pixels tall, avoids the wordmark and sits within 20 physical pixels of the right and bottom edges. Additional assertions compare the individual icon and label coordinates before/after hover and between both states, within 0.1 pixels. Keyboard reveal, exact external URL and null-opener behavior still pass; the external profile response is intercepted locally.

All **10 native-scrollbar checks** passed across the same three engines: applicable computed native styling, wheel scrolling, Page Down and removal of landing-specific settings after navigation to Sign in. Chromium additionally passed dragging the actual native thumb, with the test browser's scrollbar-hiding flag disabled. Desktop scrollbar and default/hover credit screenshots were visually inspected. These checks exercise browser engines, not every operating system's overlay-scrollbar presentation.

Typecheck, ESLint, all workspace production builds, the client-secret scan, formatting and `git diff --check` passed. The seven-group compact-host HTTPS preview suite passed again, including pointer/keyboard/native touch manipulation, content restrictions, responsive layout, in-page links and running ribbons. The PRD, dependencies and backend were unchanged; backend unit tests were not rerun for this CSS-only update. Test fixtures were closed and the development server retained.

Evidence is under `.cache/footer-scrollbar`: `results.json`, `scrollbar-results.json`, `typecheck.log`, `lint.log`, `build.log`, `https/results.json`, audit scripts and screenshots. Updated [desktop](images/homepage.png) and [mobile](images/homepage-mobile.png) product images include the latest footer placement and scrollbar.

## Pixel creator credit — December 17, 2026

The footer now shows a small pixel heart and “made with love by Snehadri Nandi” in its lower-right desktop space. Hover and keyboard focus reveal a pixel Instagram icon and `@snehadrigaveup` in the same link area, without shifting layout. The link targets exactly `https://www.instagram.com/snehadrigaveup/`, opens a separate tab and uses `noopener noreferrer`. Narrow layouts place the credit below the wordmark so neither overlaps. The artwork is inline SVG; no external image/font dependency or Instagram embed is loaded.

All **12 focused browser checks passed across Chromium, Firefox and WebKit**. Each engine checked ten viewport widths (1895/1440/1101/1024/901/900/801/768/390/320 pixels) for footer/viewport bounds, text overflow, wordmark overlap and a minimum 44-pixel link height. Default and hover states, stable hover geometry, keyboard reveal and Enter navigation were checked. The external response was intercepted locally to verify the exact URL and a null popup opener; these tests do not verify the Instagram account's live availability. Desktop default/hover and mobile screenshots were visually inspected.

An initial WebKit Tab check skipped the implicit link. Explicit `tabIndex={0}` made it reachable in the ordinary Tab sequence, and the complete three-engine run then passed. The earlier logs/results and the diagnostic focus probe are retained. Typecheck, ESLint, all workspace production builds and the client-secret scan passed; another typecheck, focused lint and web build/secret scan passed after the keyboard adjustment. The seven-group compact-host HTTPS preview suite also passed, covering existing restricted interactions, bounds, native touch, page links and continuous ribbons. Formatting and `git diff --check` passed. Backend unit tests were not rerun for this footer-only change; the PRD, backend code and dependencies are unchanged.

Evidence is under `.cache/footer-credit`: `results.json`, `browser.log`, `typecheck.log`, `lint.log`, `build.log`, `final-typecheck.log`, `final-web-build.log`, `https/results.json`, diagnostic logs and footer screenshots. Updated [desktop](images/homepage.png) and [mobile](images/homepage-mobile.png) product images include the credit. Test fixtures were closed and the existing development server was left running.

## Understated preview and message bubbles — December 17, 2026

The preview now starts with no selected object, no selection outline and no resize handles. Its ordinary title, “Our next big thing,” replaces the visible editing instruction. After interaction, selection uses a thin green outline and small handles; the extra heavy black button-focus ring is suppressed within the preview. Leaving focus clears selection, while keyboard selection and handle indicators remain available. The normal outlines that form the sample artwork are retained. Alex's message is now a content-sized bubble aligned left and Jamie's mint reply is aligned right; both are capped at 82% of the example's width.

Typecheck, ESLint, all workspace production builds and the client-secret scan passed, as did formatting and `git diff --check`. The permanent preview regression now also asserts the clean initial state, absent handles and normal top-bar title. Its seven workflow groups passed on the development page and the built HTTPS application, including moving/resizing, bounded geometry, fixed content, reload reset and native touch. The existing three-engine audit passed **18 checks across Chromium, Firefox and WebKit**. The HTTPS homepage/invitation suite passed four groups, with five additional signed-in homepage checks and no uncaught browser errors.

A focused appearance audit verified initial/selected states, a one-pixel physical selection outline at 90% zoom without the extra body focus ring, and clearing when focus leaves. Its first measurement needed conversion from zoom-adjusted computed CSS units; the corrected physical-width check passed. At 1440/1024/801/768/480/390/320 pixels, Alex's bubble meets the left edge, Jamie's meets the right edge, each remains below the width cap and neither text nor page overflows. Initial/selected preview and desktop/mobile message screenshots were visually inspected.

Evidence is under `.cache/home-discovery`: `typecheck.log`, `lint.log`, `build.log`, `preview/results.json`, `cross-browser-results.json`, `appearance-results.json`, and `https/results.json`. The initial measurement log is retained as `appearance-first.log`. The [desktop](images/homepage.png) and [mobile](images/homepage-mobile.png) screenshots show the clean initial preview. The PRD, backend and dependencies were unchanged; backend unit tests were not rerun for this frontend refinement. Test fixtures were closed and the existing development server retained.

## Feature-card and footer refinement — December 17, 2026

The drawing card now uses wider, equally sized nodes and continuous arrow connectors that meet the node edges. Desktop/tablet diagrams run horizontally; phone diagrams stack vertically so the labels keep their width. The comment example now has two outlined message cards with avatar initials and a mint reply. The offline example uses a solid black border, mint fill, framed icon and solid offset shadow. The footer's two bottom taglines, separator and associated layout rules were removed; the wordmark and navigation remain.

Typecheck, ESLint, all workspace production builds and the client-secret scan passed. Prettier and `git diff --check` passed. The source PRD, backend code and dependencies were unchanged. A focused geometry/layout audit passed at 1440/1024/801/768/480/390/320 pixels: connectors meet adjacent node bounds within one pixel, horizontal nodes occupy more than 75% of the diagram span, phone layouts use wide vertical nodes, the footer strip is absent and the page does not overflow horizontally. Desktop and phone card/footer screenshots were visually inspected.

The existing three-engine audit passed **18 checks across Chromium, Firefox and WebKit**, including card/page layout across six widths, preview drag/resize, fixed demo content, moving ribbons and the closing preview link. The isolated compact-host HTTPS run passed `home-preview` (seven workflow groups), `home-invites` (four groups) and five additional signed-in homepage checks. Mouse/keyboard/native touch preview manipulation, account routes, invitation acceptance/decline/cancellation and inbox layout/focus behavior still work without uncaught browser errors. External mail was disabled, test fixtures closed and the development server retained. Backend unit tests were not rerun for these presentational changes.

Evidence is under `.cache/home-card-refinement`: `typecheck.log`, `lint.log`, `build.log`, `cards-results.json`, `cross-browser-results.json`, and `https/results.json`, with card/footer screenshots and per-suite artifacts. Updated [desktop](images/homepage.png) and [mobile](images/homepage-mobile.png) images show the refined page.

## Product landing page and restricted preview — December 17, 2026

The remaining reference sections are now adapted into product feature panels, capability cards, an unnumbered getting-started section, a closing preview call to action and an expanded footer. Marketing copy describes existing SyncTeam functionality; the references' invented customer/funding/review statistics and unrelated services were not copied. Header account actions remain distinct, while the new in-page links all resolve to actual sections. Desktop/mobile screenshots were inspected at 90% page scale.

The old lower preview caption and ribbon pause button are removed. At the user's request, both ribbons continue in opposite directions even with the reduced-motion preference set. The hero preview now allows selection, movement and resizing of six fixed sample objects. Four corner handles, pointer capture, bounded geometry and keyboard movement/resizing are implemented; connected arrows follow shape changes. Text, colors and object count remain fixed. The playground is local to the page and resets on reload.

Typecheck, ESLint, all workspace production builds and the client-secret scan passed. The final keyboard-focus adjustment was followed by another typecheck, focused component lint and web production build/secret scan. Formatting, JavaScript syntax and `git diff --check` passed. No backend model/protocol code, dependencies or source PRD changed.

The new permanent `scripts/browser-home-preview.mjs` suite passed **seven workflow groups** against both the development page and the built HTTPS application. It checks actual drag deltas at 90% scale, resized dimensions, all four corner handles, selection of all six objects, attached arrows, keyboard movement/resizing, minimum sizes and board bounds. Delete, Backspace, typing and double-click cannot alter text, colors or object count; manipulation makes no board/asset API writes. Reload resets geometry, product links resolve, the closing action returns to the preview, ribbon controls/caption are absent, and native Chromium touch events move and resize on a 390-pixel screen. Layouts fit 320/390/768/1024/1440/1895 pixels. The suite is registered in the default HTTPS regression runner.

A separate three-engine audit passed **18 checks across Chromium, Firefox and WebKit**, covering scaled drag coordinates, real resizing, fixed content, product-card/page layout across six widths, continuously moving ribbons and the closing preview action. These are headless browser-engine checks, rather than physical-device certification.

The final isolated compact-host HTTPS run passed `home-preview` (seven groups), `home-invites` (four groups) and `smoke` (eight groups), plus five signed-in homepage checks. Registration, invitation acceptance/decline/cancellation, collaborative edits, offline shell/IndexedDB reload, reconnect convergence, durable reload and revoked-access recovery passed without uncaught browser errors. External email was disabled and test fixtures were closed; the user's development server was retained. Historical backend unit-suite results below were not rerun for this frontend-only change.

Evidence is in `.cache/home-product`: `typecheck.log`, `lint.log`, `build.log`, `final-typecheck.log`, `final-web-build.log`, `preview-final/results.json`, `cross-browser-results.json`, and `https/results.json` with per-suite artifacts. Current [desktop](images/homepage.png) and [mobile](images/homepage-mobile.png) images show the complete product page.

## Moving homepage ribbons — December 17, 2026

The user confirmed adding the two reference ribbons below the SyncTeam hero. The existing header, hero, illustration, feature cards, footer and 90% page scale retain their styling. The new black/yellow bands use real feature descriptions and opposing continuous CSS animation, with a Pause/Resume control and a static reduced-motion presentation.

Typecheck, ESLint, all workspace production builds and the client-secret scan passed. Formatting, the changed browser script's syntax check and `git diff --check` also passed. The homepage regression now counts its two visitor actions within account navigation, allowing the separate ribbon pause control without relaxing the distinct Sign in/Sign up route assertions.

An isolated ad hoc audit passed **30 checks across Chromium, Firefox and WebKit**. Each engine checked 320/390/768/1024/1440/1895-pixel layouts for horizontal overflow, matching repeated groups wide enough to cover the ribbon, unchanged account actions and a pause target of at least 44 pixels. Timed transform samples confirmed opposing movement; keyboard activation froze both tracks and resumed both. Advancing each animation across its loop boundary matched the repeated content positions within two pixels. Reduced-motion emulation removed both animations and hid the pause control. Desktop and mobile screenshots were visually inspected, with no uncaught browser errors.

The compact-host HTTPS `home-invites` suite passed its four workflow groups, including distinct account routes, real invitations, acceptance into a collaborative canvas, decline/cancellation and keyboard/mobile inbox behavior. Five additional signed-in homepage checks passed real inbox display at 1440/768/390/320 pixels, popup bounds, Escape focus restoration, action colors and My workspace navigation. External mail was disabled; test fixtures were closed and the existing development server was left running. Backend code was unchanged; historical unit-suite results below were not rerun for this frontend addition.

Evidence and audit scripts are under `.cache/home-ribbons` (`typecheck.log`, `lint.log`, `build.log`, `browser/results.json` and `https-final/results.json`). The current [desktop](images/homepage.png) and [mobile](images/homepage-mobile.png) screenshots include the ribbons; the screenshots are static samples of the tested animation.

## Compact homepage and design-pattern review — December 17, 2026

The landing page now renders at **90% by default**. A 100-pixel probe inside it measured 90 physical CSS pixels in Chromium, Firefox and WebKit; browser zoom preferences were not changed. All **36 browser checks** passed across ten viewport widths per engine (320–1895 pixels), including layout bounds, note clipping, account target sizes, visible keyboard focus and distinct keyboard-operated sign-in/signup routes. An initial audit found that scaling also reduced the focus outline; its width now compensates for the page scale, and the complete three-engine audit passed again. Account controls retain at least 45-pixel targets.

The user's fourteen-pattern checklist was reviewed for the landing page and its invitation controls:

| Pattern                         | Current homepage                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Templated display-font defaults | Uses system Segoe UI / Arial; no imported display fonts.                                                                        |
| Hero font/color mix             | One typeface, weight and black color throughout; highlighted word removed.                                                      |
| Violet CTAs and links           | Primary actions are black; illustration selection/cursors use green. Invitation actions and notices follow the neutral palette. |
| Gradients                       | Both dot patterns use a solid-color SVG tile. No gradient backgrounds or text.                                                  |
| Colored card-edge stripe        | Feature cards have uniform black borders on all sides.                                                                          |
| Glass panels                    | Panels are opaque; no backdrop blur.                                                                                            |
| Colored glow                    | Shadows are solid black with zero blur.                                                                                         |
| Emoji navigation                | Text and SVG icons only.                                                                                                        |
| Centered generic-font hero      | Headline and description stay left-aligned.                                                                                     |
| Permanent dark background       | The page retains its cream paper background.                                                                                    |
| Numbered marketing steps        | None.                                                                                                                           |
| Promotional statistic banner    | None; the short reassurance row describes editing/offline behavior.                                                             |
| Headline pill                   | Removed. The canvas illustration retains its own decorative collaborator caption.                                               |
| FAQ accordion                   | None.                                                                                                                           |

Typecheck, ESLint, all workspace production builds and the client-secret scan passed. After the final focus-outline adjustment, the web production build/secret scan passed again, followed by the four-group `home-invites` HTTPS suite and five additional signed-in homepage checks. These cover account routes, real invitations at 1440/768/390/320 pixels, popup bounds and Escape focus restoration, acceptance into a live shared canvas, decline/cancellation, and My workspace navigation, with no uncaught browser errors. The fixture used isolated data and disabled external mail; it was closed afterward, while the user's development server remained running. The previous full unit-suite result below is historical; backend code was not changed or rerun in this CSS/markup pass.

Final visual review also found a legacy violet Decline-button rule in the shared invitation stylesheet. A homepage-specific override now gives it the neutral action color. The final web build/secret scan and a separate signed-in HTTPS audit passed again; that audit checks actual button/link text and background colors for violet in addition to the existing four-width inbox checks. User-chosen avatar colors and saved artwork remain independent of the interface palette.

Evidence is under `.cache/home-refinement`: `typecheck.log`, `lint.log`, `build.log`, `final-web-build.log`, `final-colors-build.log`, `layout/results.json`, `https-final/results.json` and `final-https-inbox/results.json`. The initial focus audit is retained separately in `layout-first.log` / `layout-first-results.json`. The [desktop](images/homepage.png) and [mobile](images/homepage-mobile.png) screenshots reflect the final appearance. Remaining pages still await the planned design extension; this review does not claim that their older designs have already been replaced.

## Homepage design verification — December 17, 2026

The homepage redesign passed `npm run check`: TypeScript, ESLint, **137 Vitest tests across 17 files**, all workspace production builds and the client-secret scan. Typecheck and the changed component's lint check passed again after the final SVG icon adjustment. Formatting and `git diff --check` passed; the PRD and dependency manifests are unchanged.

An ad hoc browser audit passed **33 layout/navigation checks** across Chromium, Firefox and WebKit. Each engine checked widths 320, 360, 390, 480, 768, 800, 801, 1024, 1440 and 1895 pixels for horizontal overflow, clipped note text and account controls smaller than 44 pixels. Keyboard focus and Enter navigation to distinct sign-in/signup routes were checked with reduced motion enabled. Desktop and phone screenshots were visually inspected. Computed palette contrast ratios are 6.90:1 for body copy, 5.96:1 for primary-button text and 16.77:1 for headings; this is not a complete accessibility audit.

The isolated compact-host HTTPS `home-invites` suite passed its four workflow groups, covering registration/navigation, pre-signup invitations, acceptance into a shared canvas, delivery while editing, decline, cancellation and mobile inbox/keyboard behavior. The eight-group HTTPS smoke suite passed collaborative edits, offline shell reload, IndexedDB recovery, reconnect convergence, durable reload and revoked-access recovery, without uncaught browser errors. These tests use isolated accounts and databases with external mail disabled.

Visual inspection found that a wrapped signed-in mobile header could be covered by its invitation menu. Homepage menus and invitation notices now anchor below that header on phones. After this CSS adjustment, the web production build/client-secret scan and the four-group HTTPS homepage suite passed again. A separate signed-in HTTPS audit verified a real invitation at 1440, 768, 390 and 320 pixels, dropdown bounds, Escape focus restoration and My workspace navigation. On phones it also requires the dropdown to start below the complete header; desktop dropdowns remain anchored to their invitation button.

Raw logs, browser results, audit scripts and screenshots are retained under `.cache/home-theme` (`check.log`, `layout/results.json`, `https/smoke/browser-results.json`, `https-final/home-invites/results.json` and `https-inbox/results.json`). An intermediate ad hoc assertion incorrectly required desktop menus to clear the entire header; that failed run is retained separately and is not counted as passing. Current [desktop](images/homepage.png) and [mobile](images/homepage-mobile.png) product images were refreshed. The user’s existing development server was left running; test fixtures were closed. This pass covers the homepage review, not the deferred design extension to other pages.

## Cross-platform CI repair validation — December 5, 2026

The first push of `ca4ad9a` failed Linux's primary-kill test with an ended MongoDB socket and Windows's HTTPS fixture readiness probe. The affected five-test production suite passed locally after adding a replacement-primary readiness barrier on the existing client. It still verifies both pre-crash and post-election objects. A distributed fixture with three MongoDB replicas also reached certificate-validated HTTPS successfully.

A controlled CRLF-input fixture reproduced Caddy startup failure when its default admin port 2019 was occupied; the same fixture reached HTTPS 200 after the newline fix while that port remained occupied. Typecheck and ESLint passed. Evidence is retained in `.cache/ci-fix` (failed job logs, before/after CRLF probes, distributed startup, production suite and check logs). These local checks do not substitute for the actual Linux coverage/container builds or the complete Windows runner suites; consult the [Quality workflow](https://github.com/SUNNY20052006/syncteam/actions/workflows/ci.yml) for their status. Durability assertions and CI gates were retained; no real application database or local Docker setup was changed.

The dependency audit also identified the installed `ws` 8.22.0 as affected by [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). After the 8.23.1 update, `npm run check` passed **137 tests across 17 files**, typecheck, ESLint, every workspace build and the client-secret scan. `npm audit --omit=dev --audit-level=high` passed with zero known vulnerabilities at the time checked. Logs are `.cache/ci-fix/release-check.log` and `audit-fixed.json`. Linux/Windows Actions remain the source for hosted coverage, container and browser results.

The next Linux runs exposed a nondeterministic differential-cache assertion in regular and coverage modes: a valid concurrent value could hide an invalid one, yielding no intended reload. Causally ordering the malformed edit makes the scenario deterministic; all eleven focused cache/lifecycle/controller tests passed with assertions requiring each of the twelve malformed batches to reload. No production memory limit, validation rule or coverage threshold was relaxed. Failed runner job logs remain under `.cache/ci-fix`.

With that correction, the full V8 coverage run passed **137 tests across 17 files**: **88.26% lines/statements, 92.06% functions and 80.62% branches**. The existing 80% line/statement/function gates passed. The full log is `.cache/ci-fix/coverage.log`, with detailed data in `.cache/coverage/backend`. Browser artifacts now also retain screenshots from the isolated test profiles for diagnosing runner layout failures.

The hosted `check` job on `3f7200a` passed unit tests, coverage, audit and both container builds. Its Windows job passed twelve browser suites but found an offline-delete test navigating away before local save confirmation. The test now waits for the pin removal and persisted pending action before/after reload, and its queue-drain matcher handles both `change` and `changes`. All eight focused distributed HTTPS follow-up checks then passed locally (`.cache/ci-fix/followup-durable-replay`). The original failed screenshot/log and the corrected run are preserved; no production deletion or IndexedDB persistence code was changed.

## Homepage simplification verification — December 5, 2026

Typecheck, ESLint, all workspace production builds and the client-secret scan passed. After the final narrow-screen illustration adjustment, the web production build/secret scan and the HTTPS `home-invites` suite passed again. Its four workflow groups cover distinct sign-in/signup routes, signup opening an empty dashboard, signed-in homepage/workspace navigation, explicit canvas creation, pre-signup invitations, collaborative editing, invitation acceptance/decline and owner cancellation. No uncaught browser errors occurred. These checks used isolated accounts/databases with external mail disabled.

Screenshots at 1440, 768, 390 and 320 pixels were captured; desktop and the narrowest phone layout were visually inspected. The phone/tablet checks verified exactly two public homepage buttons, no redundant links, no horizontal overflow and no clipped text in the preview's pink note. Final evidence is in `.cache/homepage-simplification/https-final` and its adjacent build/check logs. The user's running development server was left running; only the isolated test fixture was closed. No deployment, dependency installation, PRD edit or existing database change was needed.

## Persistent development startup verification — December 5, 2026

`node --test scripts/local-mongo.test.mjs` passed **five focused tests**: majority-journaled transactions survive a persistent restart without changing replica configuration; an occupied standalone port is rejected without adopting/stopping that server; transient code 76 during configuration/initialization is retried; saved configuration mismatches cannot trigger forced reconfiguration; a persistently unavailable replica fails within the bounded retry path. These are separate Node tests, not an addition to the earlier 137-test Vitest count.

The actual `scripts/dev.ps1` command started MongoDB, API, sync and Vite. Six smoke checks passed: API health/readiness returned 200, homepage and sign-in/sign-up forms rendered without uncaught browser errors or sending email, and the existing database reported a writable `syncteam-local` primary. It contained 33 users and 24 boards. Two subsequent database starts preserved those counts and the existing configuration version. Ctrl+C stopped all services; no project service/listener remained. Typecheck, ESLint, all workspace production builds and the client-secret scan passed. Script syntax, formatting and `git diff --check` passed. Evidence is retained in `.cache/startup-fix` (`tests.log`, `website-smoke.json`, `existing-restart.json`, build/check logs and the pre-diagnostic database copy).

The original `NoReplicationEnabled` exception was not reproduced in the first diagnostic startup. Its transient recovery path is tested through injected server responses; port collision and persistence checks use real isolated MongoDB processes. This is local startup validation, not a new hosted-performance or production acceptance result. Existing application data was retained; no production deployment or database migration was performed.

## Feature update verification — December 5, 2026

The [report](feature-updates-report.md) and [result artifact](feature-updates-results.json) record the exact scope, measurements, failures corrected and remaining limits. The automated suite passed **137 tests across 17 files**, typecheck, ESLint, all workspace builds and client-secret scan. After final rendering hit-test/culling corrections, typecheck/lint/builds passed again; all thirteen final production HTTPS suites passed **124 scenarios**. Account verification/recovery passed twelve checks, and Chromium/Firefox/WebKit passed six checks each. Focused OAuth, live-comment and automatic image recovery suites passed eight, four and five checks respectively; secure configuration passed five checks without modifying the real `.env`.

All twenty-four comment receiving draws completed (165.7 ms mean, 194 ms p95, 200 ms maximum), with the server recovery interval set to sixty seconds. Add/delete delivery, viewer rejection, idle request suppression and reconnect refresh passed. The image browser suite exercised the actual automatic maintenance timer, immutable IDs, offline placement, exact-byte re-upload and reload; backend tests cover transactional quota/reference/race protections and valid-contributor isolation.

Large-board rendering was measured before/after with the same 60-Hz input workload. At 10,000 objects zoom increased from 42.04 to 51.76 scene draws/s and gesture stalls shortened, while pan fell from 52.61 to 48.71 draws/s and initial readiness slowed. The strict 60-fps goal remains unmet. A separate 120-Hz input calibration is recorded separately. The result artifact includes a short three-user default-profile collaboration check and each resource/latency gate; these local measurements do not establish public hosting or crowd capacity.

The final 60-second three-editor check completed all 360 native edits / 720 receiving draws: 337.8 ms mean, 346.0 ms median, 501.2 ms p95, 803.2 ms p99 and 1,048.5 ms maximum, with no missing observations or errors. Durable replay and hard restart recovery passed. The p95 gate passed, but application CPU averaged 0.176 cores against a 0.08-core budget. Peak application RSS was 133.9 MiB and database units averaged 33.7/s, passing their gates. The prior short November 29 check's 431.1 ms p95 was lower; these separate-date measurements do not establish the cause of that difference.

Raw final evidence is under `.cache/feature-work/critical-https`, `remaining-https`, `account-browser`, `compatibility`, `oauth-browser`, `comments-browser`, `image-recovery-browser`, `rendering-final-60`, `rendering-final-120` and `.cache/render-atlas-feature-updates-default`. Exploratory/failed results remain preserved and are excluded from final claims. Test databases, browser profiles and outputs stayed in `D:\SyncTeam`. No real database cleanup, provider registration, live OAuth authorization or deployment was performed. Published/recovery image payloads, legacy/other stores and the 64 MiB default quota remain as documented in the [retention policy](image-cleanup.md).

## Refactor verification — November 29, 2026

The [refactor report](refactor-report.md) and [result artifact](refactor-results.json) record the preserved pre-change source, 7,850 before/after comparisons/validations, byte-identical SVG output, source/bundle sizes and seven interleaved operation timing rounds. The complete automated check passed **125 tests across 15 files**, TypeScript, ESLint, all workspace production builds and the client-secret scan; a focused fifteen-test geometry/canvas-validation rerun also passed. Formatting checks passed for all 39 changed code/test/script files, and changed JavaScript scripts passed syntax checks.

The final compact-host HTTPS browser run passed **all thirteen suites / 124 scenarios**. Separate account verification passed twelve browser checks with isolated TLS SMTP; Chromium, Firefox and WebKit each passed six account/canvas checks. The final layout change has randomized graph equivalence, permanent cyclic/long-chain tests and browser layout/undo/sync coverage. Dense three-user input retained three curved 42-point strokes and identical state hashes after offline merge/reload. All 60 protocol edits acknowledged and matched durable replay after drain; a 4,002,288-byte PNG remained byte-identical after hard host restart and all three editors reconnected. Desktop canvas and mobile homepage screenshots were inspected.

A separate 60-second fixed-250-ms default check completed **360/360 native edits / 720/720 receiving draws**, with zero missing draws, durable replay and hard restart recovery. Mean was **310.2 ms**, median **309.2 ms**, p95 **431.1 ms**, p99 **455.8 ms**, maximum **479.2 ms**. This is a local short regression check, not a replacement for the sustained architecture trials or public capacity acceptance. Average application CPU was **0.214 cores**, above the **0.08-core budget**; sampled peak RSS was **135.1 MiB**, and database diagnostics were **38.55 command-units/second**. Operation speedups do not establish lower server CPU or a whole-site speedup. No public deployment or live mail/OAuth provider test occurred.

An interrupted overnight browser rerun and an intermediate benchmark collected alongside other browser activity are preserved and excluded from passing/performance claims. The completed fresh browser run is `.cache/refactor-audit/verified-https`; other raw evidence is under `.cache/refactor-audit`, `.cache/free-tier-refactor-final` and `.cache/render-atlas-refactor-default`. Earlier verification records below remain historical evidence.

## Render and Atlas architecture verification — November 28, 2026

The [selected architecture](render-atlas-architecture.md) is implemented locally. Validation covers retained-worker commit/discard/reload, worker replacement and stale replies, decoded-state/RSS/idle bounds, stateless differential validation, uncertain database commit outcomes, session renewal/expiry/revocation and bounded password hashing. Sustained browser measurement counts every scheduled source gesture and both receiving scene draws, including timeouts as failed observations. It also verifies durable replay and host restart. The new measurement report supersedes the older compact-host sizing results below for this workload; those historical records remain preserved. No deployment or hosted latency measurement has been performed.

The original specification's planning figures are not benchmark results. CPU, memory, database diagnostics, omissions, restarts and latency percentiles are evaluated separately; passing a local p95 does not demonstrate capacity under a free hosting CPU quota or public Internet latency.

The [measured report](render-atlas-report.md) and [result artifact](render-atlas-results.json) record three independent 15-minute trials, each with three native browser editors, 200 objects and six aggregate position edits/second. All **16,200 scheduled gestures / 32,400 receiving draws** completed; none were missing. Combined p95 was **428.6 ms**, p99 **449.9 ms**, mean **303.8 ms**, median **302.9 ms**, and observed maximum **648.7 ms**. Per-trial p95 was **426.4 / 429.5 / 429.7 ms**. Durable replay, a hard host restart, one-message browser flow control and in-place session renewal passed in every trial. All 36 background login/reset-outbox checks completed against an isolated mocked HTTPS-email provider.

Compared with the preserved earlier baseline, observed p95 improved **6.1%** and p99 about **41.3%**. That baseline had 23 missing draws and token-expiry reconnects; its failed result and synthetic timeout penalties remain visible. Sequential runs occurred at different times rather than being interleaved. Approximate block-bootstrap intervals and measured clock uncertainty are published in the result artifact; they do not establish public Internet variability.

`npm run check` passed **123 tests across 15 files**, typecheck, lint, all builds and the client secret scan. Additional room capacity is configured only in the multi-node correctness fixture, which deliberately keeps many boards open; cache/admission capacity has separate tests. New steady-trial CPU averaged **0.154–0.160 cores**, above the **0.08-core gate**. Peak sampled RSS was **173.1–177.7 MiB**, and database diagnostics were **38.84–38.85 command-units/second**. The compact default remains fixed 250 ms. These were local production-mode HTTPS tests on Windows with authenticated MongoDB 7.0.24 replica sets; no provider CPU cgroup, Atlas or public deployment was tested.

Two separate mixed-edit browser passes completed **10 checks each**. The dense curved-pen pass offered 1,440 native pointer moves, including 360 pen moves, plus 1,152 concurrent Y.Text characters. Three curved strokes retained **42 points each** after simplification; final canvas JSON was 9,328 bytes and all three exported state hashes matched after offline merge and durable reload. Screenshots were inspected for rendered curves, shapes, live presence and selection. The first straight-line pass simplified to two points per stroke and is retained separately rather than presented as a large-stroke test. These bursts do not establish long-document or large-board capacity.

The separate image/reconnect test uploaded a **4,002,288-byte, 1,000×1,000 PNG**, verified byte-identical authenticated retrieval after a hard host restart, and reconnected all three editors. Peak application RSS was **188.0 MiB during upload** and **162.9 MiB during restart/reconnect**, sampled every 100 ms in those phases. All **360/360** offered protocol edits acknowledged and converged with durable replay after drain. Memory/burst fixtures used a one-member authenticated MongoDB replica set; the sustained latency fixtures used three members. This is not a hard RSS guarantee or Atlas storage/throttle test.

The compact host passed **all 12 required-verification browser checks** using isolated certificate-validated loopback SMTP: pending signup/login gates, offline code-form reload, resend cooldown and code replacement, automatic verified sign-in, secure HttpOnly cookies, code-based password reset, revocation, replay rejection, create-canvas destination preservation and standalone resend in another browser. No external email or OAuth account was contacted. Raw evidence is in `.cache/free-tier-render-atlas-functional`, `.cache/free-tier-render-atlas-dense-pen` and `.cache/render-atlas-account-browser`; summaries are included in the result artifact.

A separate **60-second check of the actual fixed-250-ms default** completed all **360 native edits / 720 receiving draws**, with no missing draws or errors: mean **315.6 ms**, median **315.0 ms**, p95 **439.1 ms**, p99 **464.0 ms**, observed maximum **499.4 ms**. Durable replay and hard restart recovery passed. This short default-profile result is recorded separately from the three sustained adaptive-controller trials and does not replace their duration or establish hosted performance. Raw evidence is in `.cache/render-atlas-default-profile`.

## Free-tier feasibility and compact host — November 27, 2026

The [deployment assessment](free-tier-deployment.md) and [compact result record](free-tier-results.json) distinguish provider documentation, local measurements and hosted estimates. The final typecheck, ESLint, all workspace builds (including `apps/host`) and client-secret scan passed. The automated suite passed **102 tests across 13 files** in 121.05 seconds. Six new tests cover MongoDB image persistence across connections, immutable/idempotent uploads, concurrent quota enforcement, authenticated image reads, unified static/sync routing with protected metrics, and HTTPS email acceptance/failure contracts. Existing tests include 1,200 hostile/valid validation batches, four-replica convergence, revoked access, durable ACKs, transactional compaction and primary failure. HTTPS mail contract tests mock the provider; none sends mail externally.

Sequential authenticated HTTPS resource audits tested the original four Node processes and compact host. Each 180-second protocol phase offered **1,080 position edits from three editors at six aggregate edits/second**, received every ACK and verified equality against durable journal replay. At 500 objects the original application peaked at **512.5 MiB**, averaging **0.278 CPU cores**, versus **188.2 MiB / 0.119 cores** for the compact build. The compact 200-object run peaked at **175.3 MiB / 0.075 cores**. Its durable-ACK p95/p99 were **293.6/306.2 ms**; the compact 500-object values were **300.6/313.5 ms**. These are ACK measurements and cannot be compared directly to old remote-draw figures. All ten three-user browser checks passed in each successful audit; the final small-board build used 120-step continuous drawing and passed concurrent Y.Text, offline reload/reconnect and identical durable reload checks. Compact audits also killed and restarted the host, then retrieved the uploaded image and identical canvas state without persistent application disk.

The final light-load scene-draw trial used three visible Chromium editors plus four background clients on another board, with a three-member MongoDB replica set. It recorded **240/240 successful receiving-browser observations**, **340.4 ms mean, 566.4 ms p95 and 633.2 ms p99**, no errors, all background writes acknowledged and convergence after drain. Achieved background rate was 1.96 edits/second over 25.5 seconds. Browser transport traces independently confirmed at most one in-flight edit message on each foreground connection. This is one short local trial; it does not establish a stable p99, hosted performance, sustained heavy-load capacity or the earlier sub-700-ms heavy mean gate.

The compact host also passed the required-verification browser flow: pending signup/login gates, real resend cooldown, code entry, automatic sign-in, secure cookies, password reset, revocation and code replay rejection through isolated certificate-validated loopback SMTP. Provider inbox delivery and public TLS/proxy/Atlas behavior remain untested. Resource figures include application worker-thread RSS but exclude MongoDB, Redis, TLS/static proxies, browsers and the generator; no Linux cgroup memory/CPU limit was imposed. MongoDB fixtures use 7.0.24, while Atlas Free currently advertises 8.0. No Docker or non-workspace test storage was used.

A later account rerun exposed a real resend race: a code entered before the resend HTTP response completed could be cleared afterwards. Code clearing now happens when the resend starts. The final browser regression deliberately holds response processing until a code has been entered, then checks rejection of the replaced code and successful use of the fresh one. The failing screenshot/log remain under `.cache/free-tier-account-final`; an initial delay-injection attempt also failed because Node could not resolve the browser-only fixture hostname. The corrected harness delays the response in the browser, keeping real HTTPS and SMTP transport.

Logs and raw artifacts are under `.cache/free-tier-*`. The first 250 ms batching audit completed all edits but failed its post-run harness because the sampler queried a deliberately restarting host and the replay check used a nonexistent `/objects` endpoint. Those failures are preserved in `.cache/free-tier-compact-batched/results.json`; the sampler is now stopped before restart, and the check uses the actual `/preview` endpoint with equality validation. The subsequent compact audits passed. Original baseline database-command instrumentation was unavailable; a raw zero there is not evidence of zero database operations.

## Code entry and automatic sign-in follow-up

The [current email flow report](email-verification.md) describes the automatic code-to-session flow and code-based password recovery. The earlier verification-only results below are preserved as historical evidence. This follow-up specifically tests initiating-browser cookie binding, cross-browser password fallback, expired pending logins, reset-code guessing/replacement/expiry, code-entry visibility, warm offline shell reload, and automatic dashboard/canvas navigation.

Final validation passed **96 automated tests across 11 files**, including **22 account/relay tests**, in a 241.23-second test phase. Typecheck, ESLint, API/sync/web builds and the configured client-secret scan all passed. The emitted service worker contains a concrete build revision instead of its source placeholder. All **12 production-HTTPS browser checks** passed with two API replicas and authenticated, certificate-validated loopback SMTP: signup code entry without an authenticated session; direct-navigation denial; visible code entry after a warm offline shell reload; unverified sign-in opening the code form; invalid/old codes and a real 60-second resend wait; automatic verified sign-in; secure HttpOnly cookies; recovery code/new-password entry and automatic sign-in; old-session revocation and old-password rejection; reset-code replay denial; automatic entry into the requested live canvas after signup verification; and a standalone resend/code/password flow in another browser. No browser page errors were recorded. The verification and recovery forms were also inspected in the captured screenshots.

Evidence: `.cache/auth-flow-final-check.log`, `.cache/auth-flow-browser.log`, `.cache/account-browser/results.json`, `.cache/account-browser/verification-form.png`, and `.cache/account-browser/reset-form.png`. The original running frontend that reportedly lacked a code box was not available for capture. A stale release is a possible cause, not an established diagnosis; the current release was exercised through warm-shell reloads. This pass did not send additional live Gmail messages, repeat latency/hour-long offline benchmarks, or use a public deployment. Earlier Gmail inbox confirmation remains the live-delivery evidence.

## Required email-code verification — November 16, 2026

The [email verification report](email-verification.md) describes the current flow and provider boundary. Live Gmail authentication passed, the provider accepted the delivery-test message, and the recipient confirmed inbox arrival. Credentials remain in the ignored private environment file. No external OAuth provider or public deployment was used.

The current backend suite adds mandatory verification by default, expiry, leading-zero/address binding, five-attempt exhaustion, concurrent one-time confirmation, shared replica throttling, unverified access/refresh/WebSocket denial, and recovery bypass prevention. Relay checks cover encrypted durable retry/restart, multiple replicas, expired/corrupt messages, slow-delivery lease renewal and replaced-job completion fencing. The production HTTPS account browser script checks the real sixty-second resend delay and authenticated, certificate-validated TLS SMTP.

Final validation passed **92 tests in 11 files**, including **18 account/relay tests**; the full test phase took 228.36 seconds. Typecheck, ESLint, all production builds and the client secret scan passed. Typecheck/lint were repeated after strengthening the replaced-job assertion. All **nine HTTPS account browser checks** passed with two production API replicas and isolated authenticated TLS SMTP: no pre-verification session; reload/direct navigation denial; correct-password login remaining pending; invalid/old code and real cooldown-protected resend; usable code delivery; verified secure-cookie sign-in; recovery revoking old sessions; reset replay rejection; and preservation of the create-canvas destination through verification, sign-in and a connected canvas. Direct root navigation remained gated while pending, and an unauthenticated boards request returned 401.

The browser fixture and Vitest environment explicitly clear operator SMTP settings unless a suite supplies its own loopback SMTP fixture. The expected 550 recipient rejection in the invitation test came from that local fixture. An earlier full check was stopped while confirming isolation; `.cache/email-final-check-interrupted.log` preserves that attempt. The completed run is `.cache/email-final-check.log`; the browser log is `.cache/email-final-browser.log` and the nine-check result is `.cache/account-browser/results.json`. These runs did not repeat the historical latency or one-hour tests and make no new performance claim.

## Remaining-feature pass — November 15, 2026

The [current report](remaining-work-report.md) records the feature-by-feature outcomes, account/provider boundaries, native monitoring pipeline, browser engines, backend coverage, one-hour offline evidence, rendering measurements and latency comparison. Earlier dated results below are historical evidence and are not current missing-feature lists.

The real-hour run completed 5,000 browser edits in 3,600,585 ms, survived nine offline reload checkpoints, and converged with two online teammates after reconnect; all three then reloaded consistently. Reconnect-to-remote draw measured 1,033 ms. This does not replace measured online steady-state latency.

The final build passed all 13 HTTPS suites, including eight new editor/offline/cache checks and the ten-check three-user workflow. Nine independent short latency trials produced 720 receiving-browser observations per load: light mean/p95 **119/213 ms**, moderate **178/469 ms**, heavy **533/1,565 ms**. No timed receiving observation was missed, every background editor remained connected, and all offered background updates were acknowledged before convergence checks. One separate database preflight failed with zero timed samples and was preserved before resuming. This is not sustained/public-Internet acceptance. The report includes each trial, startup failure, measured recovery and rendering limitations.

The final expanded coverage run passed **84 tests in 11 files**: **85.67% lines/statements, 91.28% functions and 78.58% branches**, including API, sync, shared server utilities and protocol/model source. A separate current-model run passed **10,000 randomized four-replica convergence simulations** plus the other convergence tests. Final desktop smoke checks passed on Chromium, Firefox and WebKit; verification/recovery browser checks passed through isolated TLS SMTP. Typecheck, lint and all builds passed.

## Coordinator redesign — November 12, 2026

The initial [architecture redesign](sync-architecture-redesign.md) rollout is implemented. The [full comparison report](redesign-report.md) and [compact measurements](redesign-results.json) supersede the earlier baseline as the latest performance evidence while preserving its original failures.

| Load     |      Previous mean | New mean |       Previous p95 |  New p95 |
| -------- | -----------------: | -------: | -----------------: | -------: |
| Light    |             821 ms |    68 ms |           1,640 ms |   136 ms |
| Moderate |           3,627 ms |   168 ms |           7,669 ms |   461 ms |
| Heavy    | At least 14,651 ms | 2,389 ms | At least 20,000 ms | 8,442 ms |

New results pool three independent fresh fixtures per traffic level, 20 foreground rounds each, and 2,160 receiving-browser observations in total. No receiving observation missed its deadline. All background clients remained connected, all submitted updates acknowledged after draining, and replicas on every background board converged. Each heavy trial includes four 400-edit bursts, versus one burst and only three rounds in the preserved heavy baseline. The report retains each trial's duration, generated traffic, pending messages, schedule lateness and sender/receiver results.

Heavy performance remains inconsistent: trial means were 6,106, 550 and 511 ms, with p95 values 10,379, 1,631 and 1,666 ms. None meets the one-second p95 objective. These are shared-workstation HTTPS comparisons, not hosted Internet measurements or the design's three ten-minute sustained acceptance trials. Generator lateness and the pending queues at phase end are visible; a successful drain does not establish a capacity pass.

`npm run check` passed typecheck, ESLint, **66 automated tests across eight files**, and the API, sync and web builds with the client secret scan. Seven coordinator tests cover competing claims, deterministic worker distribution, stale and alternate writer fencing, mixed-source durable metadata and compaction, invalid contributor isolation, replacement recovery, expired serving authority, independent presence during blocked catch-up, and fenced service when new migrations are disabled. The new memory-reservation regression reproduced a premature cleanup before the final guard and passed after it.

All **116 HTTPS browser scenarios across 12 suites** passed during the initial rollout. After the catch-up reservation guard, P2 and three-user HTTPS suites were repeated, along with the **eight backend HTTPS scenarios**. These include actual coordinator process termination, MongoDB replay of acknowledged state, Redis interruption, malformed documents, memory bounds, cross-API logout, shared throttling and encrypted restore. Restore assertions also check that owner, editor and compaction leases cannot be reused. A subsequent comparison-gate correction is covered by the new coordinator regression and the full check. The latency table predates these narrow corrections; its normal small-edit path with coordinator mode enabled is unchanged.

The coordinator and batching mechanisms retain majority/journaled commit before ACK, full validation, fresh MongoDB writer/recipient checks, Y.Text, local undo and IndexedDB recovery. Incremental validation, CPU workers, durable authorization barriers and permission caching remain later gated work. Configured Redis is still required at worker startup; already-running owned rooms survived its interruption. The four-editor admission limit remains.

Evidence is in `.cache/redesign-after/results.json`, `.cache/redesign-final-check.log`, `.cache/redesign-browser-a.log`, `.cache/redesign-browser-b.log`, `.cache/redesign-final-browser.log`, `.cache/redesign-final-production.log`, and the reservation regression's before/after logs. The source PRD is unchanged, and project files, tools, databases, profiles, caches and temporary outputs remain within `D:\SyncTeam`.

One final-check attempt stopped with an interrupted write concern during production-test replica-set index initialization, before those five scenarios ran. The log is preserved in `.cache/redesign-final-check-interrupted-index.log`. The unit fixture was aligned with the existing HTTPS fixture's 10-second election timeout before rerunning the full check; this failure did not occur in a timed latency trial.

## Three-person edit-to-render latency — November 11, 2026

The [full latency report](three-user-latency.md) and [compact results](three-user-latency-results.json) cover three real, hardware-accelerated Chromium browser users on one canvas. Source input events were timed through to the corresponding remote Konva scene draw, with final pixel checks outside the timed phase. The application used production builds, Caddy/Nginx TLS, two API nodes, two sync nodes, Redis and three authenticated MongoDB members. All services and browsers shared one Windows computer. These are local HTTPS observations, not Internet or hosted performance measurements.

| Traffic level                                                                        | Receiving observations | Mean delay |    p95 | Slowest / deadline | Deadline misses |
| ------------------------------------------------------------------------------------ | ---------------------: | ---------: | -----: | -----------------: | --------------: |
| Light: 4 additional editors, 2 background edits/s                                    |                    240 |     0.82 s | 1.64 s |             2.74 s |               0 |
| Moderate: 100 additional editors, 25 requested background edits/s                    |                    240 |     3.63 s | 7.67 s |             9.32 s |               0 |
| Heavy: 400 additional editors, 100 requested background edits/s and a 400-edit burst |                     36 |   ≥14.65 s |  ≥20 s |              ≥20 s |              16 |

The heavy values are lower bounds, assigning only 20 seconds to missing observations; their actual arrival time was not established. The first heavy attempt was stopped after repeated deadline misses and excluded from the final table. The controlled replacement used three rounds; light/moderate each used 20. Heavy had a smaller canvas, 53–62 shapes versus 53–113 for the other scenarios. Earlier instrumentation and software-graphics pilots are excluded. This is one completed run per traffic level, not a stable estimate of production averages.

The background workload also failed to remain connected: 100 moderate clients fell to 77 at the end of the measured phase, and 400 heavy clients fell to 222. There were 23 and 179 STALE_REVISION rejections respectively. After up to 120 seconds of draining, 45 moderate and 1,184 heavy transmitted updates still lacked an acknowledgement in their test clients. Protocol clients do not automatically reconnect; the real web client does. Requested rates include attempts after disconnect and are not achieved throughput. These results do not prove database loss, but they show responsiveness and stability gaps requiring further work.

After measurement, npm run check passed typecheck, ESLint, all 59 automated tests across seven files, and API/sync/web production builds, including the client secret scan. These correctness checks do not override the latency and stability failures above.

The source PRD was preserved. No application behavior was changed. The new measurement scripts, test fixture adjustment, profiles, temporary databases, raw observations and report artifacts stayed inside D:\SyncTeam. The repeatable runner is scripts/three-user-latency.mjs; scripts/report-three-user-latency.mjs generates the report and handles censored deadlines without averaging only successful deliveries.

## Production hardening and HTTPS regression — November 11, 2026

The ten deployment and backend gaps are described in the [production hardening report](production-readiness.md). The public domain and hosting account remain placeholders as requested. These tests used production-mode applications and an actual HTTPS reverse-proxy path on this computer. They did not use a public Internet deployment.

`npm run check` passed TypeScript, ESLint, **59 automated tests across seven files**, and the API, sync, and web release builds. The five production consistency tests exercised concurrent distributed editor admission, valid and expired lease renewal, user/client matching, fenced writes, concurrent checkpoint compaction and reads, shared rate-limit counters, cross-replica session revocation, and survival of acknowledged updates after killing the elected MongoDB primary. The compaction test retained all 40 objects while pruning the acknowledged journal and limiting retained checkpoints to three in its fixture. Release builds scanned the browser output for configured server secret values. `npm audit --omit=dev` reported **zero known vulnerabilities**. Compose, CI, Prometheus, and alert-rule YAML parsed successfully; this does not substitute for running the Linux deployment.

**116 Chromium scenarios across all 12 suites passed through HTTPS**, with zero uncaught browser errors. Each suite used an isolated authenticated MongoDB replica set, Redis, two API processes, two sync processes, actual Caddy TLS termination, and actual Nginx serving the built client. The test hostname was `syncteam.test`. A generated test CA and the certificate's specific public-key fingerprint provided test trust. Test DNS stayed in the browser, and the system hosts file was not changed.

| Feature area                | Passing browser scenarios | Exercised behavior                                                                                                                                                                                                   |
| --------------------------- | ------------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P2                          |                         9 | Workspaces, private board visibility, accountless read-only guests, auto-layout, laser/highlighter, minimap/follow, comments, offline arrival outlines, full-board PDF, JSON with images, search and board lifecycle |
| Account and offline smoke   |                         8 | Registration/sign-in, board sharing, live changes, reconnect, local recovery and durable reload                                                                                                                      |
| Homepage and invitations    |                         4 | Public landing page, account destinations, addressed invitation inbox, accept/decline/cancel                                                                                                                         |
| Admin                       |                         5 | Owner enrollment, password and browser approval, delegated invitations, online/canvas/collaboration totals, phone-width layout                                                                                       |
| Three simultaneous editors  |                        10 | Independent accounts, presence, concurrent drawing and color changes, shared Y.Text character editing, local undo, offline reload/merge and identical durable state                                                  |
| P0                          |                         7 | Arrows, object culling, touch pinch, member role changes, scalar conflict review, cached reopening and denied access                                                                                                 |
| P1 canvas                   |                         5 | Picker dismissal, panel hiding, grouping, smart alignment, editing indicators and checkpoint preview/restore/undo                                                                                                    |
| Toolbox                     |                         8 | Shape icons and geometry, text over shapes, touch input, grid visibility/snapping, attached arrows and lines                                                                                                         |
| Geometry and export repairs |                         7 | Signed line endpoints, pen scaling, connector typography, SVG geometry/text/opacity and fit to content                                                                                                               |
| Canvas assets               |                         6 | Routed edges, PNG/JPEG/WebP placement, collaborator rendering, offline cached images, dangling-edge repair, thumbnails and cross-board paste                                                                         |
| Main canvas audit           |                        37 | Drawing tools, fill/stroke colors, selection and transforms, text, undo/redo, navigation and exports                                                                                                                 |
| Edge canvas audit           |                        10 | Edge labels, transforms, routing, styling, persistence and SVG output                                                                                                                                                |

The [HTTPS regression runner](../scripts/production-regression.mjs) executes the existing browser suites against the release deployment path. Browser test probes for uploaded thumbnails, PDF pixels, and JSON import were adjusted to respect the production content security policy. A real application defect was fixed in JSON image import, which previously tried to fetch a `data:` URL blocked by that policy. Embedded PNG bytes now decode locally. Production builds also explicitly select React's production mode.

The [backend production-path suite](../scripts/production-verification.mjs) passed **all ten scenarios** with three authenticated MongoDB members and the same Caddy/Nginx request path:

1. HTTPS hostname routing, HSTS, Secure/HttpOnly/SameSite cookies, wrong-origin rejection, blocked configuration-file requests and absence of fixture secrets from served assets.
2. A normalized PNG larger than 1 MB uploads through both proxies, stays private, and returns identical bytes through both API replicas.
3. Distinct sync nodes exchange committed edits while Redis is stopped, then continue after Redis restarts.
4. A killed sync worker recovers acknowledged board state after restart.
5. Malformed CRDT roots never enter the journal. Multiple incomplete 16 MB streams hit the node-wide assembly budget and are refused without saving corrupt state.
6. Logout invalidates existing access tokens and refresh cookies across both API replicas.
7. Encrypted backup restoration recovers canvas objects, BSON records, indexes and image bytes in a new database. Reusable sessions are excluded. A wrong encryption key is rejected before any target data is written.
8. Authentication throttling is shared across API replicas and remains effective with forged forwarding headers.
9. Four hundred WebSocket clients on 100 boards converge after overlapping edits, with no protocol errors.
10. A 2,000-object board with 2,517,559 encoded bytes loads through chunked frames and converges after subsequent edits across nodes.

The final non-profiled workload ran on Windows with Node 22.23.4, an Intel i5-1235U, 12 logical CPUs, and 16 GB RAM. All services, database members and clients shared this machine and its loopback network. It opened four editor connections per initially empty board and issued one edit from each connection simultaneously. All 400 edits converged in **4.15 seconds**. Durable acknowledgement latency was **p50 2,010 ms, p95 3,604 ms, p99 3,714 ms**. These numbers do not establish the PRD's remote-render or load-latency targets. They show that burst latency still needs improvement and benchmarking on the selected host. Profiling led to batched board-head polling and lease renewal, revision hints, and fewer redundant database reads; acknowledgement durability was preserved.

Across the four application processes, the CPU-time delta over that burst averaged about 1.85 cores. Their combined resident-memory sample after the burst was about 478 MiB. These are application-process samples, not system peaks, and exclude MongoDB, Redis, proxies and clients. The separate 2,000-object test observed ten edit-and-convergence checks between **171 and 312 ms**, including a 30 ms polling interval. It used two protocol clients. It did not measure browser frame rate or 100 large boards.

The machine-readable record is [production verification](production-verification.json). Raw browser records remain in `.cache/*verification/` and `.cache/canvas-audit/`, with final runner logs in `.cache/production-browser-final-a.log` and `.cache/production-browser-final-b.log`. All test tools, profiles, certificates, databases, caches, logs and temporary output remained under `D:\SyncTeam`. The source PRD was preserved.

The following work remains outside the passing results:

- Public DNS, Internet reachability, ACME certificate issuance, host networking, and Linux Docker image/Compose execution require a selected host. Docker was not installed or run because its storage has not been scoped to this workspace.
- External SMTP delivery, private S3 permissions, off-host backup delivery, and external alert routing require provider credentials and verification. Filesystem image persistence and encrypted local backup/restore were tested. A loopback SMTP receiver was exercised by the existing integration suite.
- Three MongoDB containers on one Compose machine provide process failover, not survival of the whole host. Prometheus rules are supplied; an external alert receiver and Grafana dashboard are not configured.
- The 400-editor burst latency does not meet the PRD's intended performance level. Sustained load, same-region Internet latency, browser 60 fps with 2,000 objects, 10,000-object usability, and a one-hour offline session are not established by these runs.
- Physical phones and browsers other than Chromium remain unverified. No coverage percentage or immunity to compromise is claimed.
- Google/GitHub OAuth, email verification, and password reset remain deferred as requested. An unverified email address does not prove ownership of that mailbox, and there is currently no self-service password recovery.

The private `.env.production` contains generated deployment secrets and owner enrollment values; it is excluded from Git and Docker build contexts. `npm run check:production` deliberately fails until the requested domain and certificate-contact placeholders are replaced. Putting secrets in an environment file is one part of the deployment controls, not a guarantee against attacks.

## P2 implementation and full browser regression — November 10, 2026

`npm run check` passed TypeScript, ESLint, **54 automated tests across six files**, and the API, sync, and web production builds. The new integration test verified simultaneous attempts to use the last guest invitation slot, board-scoped read-only access, and session expiry. Existing integration tests also exercised durable sync acknowledgements, access and role changes, SMTP with a loopback receiver, offline edge detachment, and the four-editor cap. The 5,000-operation offline convergence test runs against the Yjs model.

Nine focused Chromium scenarios in [the P2 suite](../scripts/browser-p2.mjs) passed against the built web client, actual API and WebSocket processes, and isolated MongoDB. They exercised:

- Workspace creation, multiple boards, move and filter controls, recent visit ordering, and isolation of private boards.
- Display-name-only guest entry, read-only permissions, live updates, and session recovery on reload.
- Layered layout following arrow connections, remote delivery, and undo/redo as one operation.
- Temporary highlighter and laser marks on a teammate's canvas, expiry, and exclusion from saved objects.
- Minimap click, drag, and keyboard navigation, live viewport following, and stopping follow.
- Comment pin persistence after reload, visibility to peers and a guest, author deletion, and peer deletion restrictions.
- An offline edit merging into the board and receiving a temporary highlight on a connected teammate’s canvas.
- Whole-board PDF on phone width, including a pixel check on an embedded image outside the viewport. JSON import rejects invalid backups, remaps attachments, embeds images on a new board, and survives undo, redo, and reload.
- Board search, rename, archive and read-only access, unarchive, delete, and normal account sign-out and sign-in.

The P2 record is in `.cache/p2-verification/results.json`. [The regression runner](../scripts/browser-regression.mjs) starts a separate test database and stack for each suite. After initializing the workspace and building, run `node.exe scripts/browser-regression.mjs` for the full suite or append suite names such as `p2` and `three-users`. Test browser profiles and output are workspace-local. The existing app at `http://localhost:5173` uses its own database.

**116 browser scenarios passed across 12 suites**, with zero uncaught browser errors. The count includes the nine focused scenarios above, eight account and offline smoke checks, four homepage and invitation checks, five admin checks, ten simultaneous-editor checks, seven P0 checks, five P1 canvas checks, eight toolbox checks, seven geometry and export checks, six image and routing checks, and 47 primary and edge canvas audit checks. The primary audit initially timed out trying to open a new arrow’s label. Its test now waits for the rendered arrow’s hit target before clicking. The rerun passed all 37 checks, and the separate arrow-label and SVG suites passed.

Tests used desktop Chromium with phone-sized viewports and emulated touch. Physical devices, other browsers, one-hour browser editing sessions, external mail, and Redis multi-node behavior were outside this run. Google and GitHub sign-in, email verification, and password reset remain deferred.

## Board thumbnails, canvas images, and routed edges

`npm run check` passed typecheck, lint, **53 automated tests**, and the API, sync, and web builds. Integration tests verified disk-backed PNG storage, editor and viewer permissions, thumbnail data from the durable journal, and offline edge cleanup. The sync test checked both clients and a replay of the journal after acknowledgement. The repair retained the route, fallback coordinates, and the surviving attachment, and left a reference to a not-yet-seen ID alone.

Six Chromium scenarios in `scripts/browser-canvas-assets.mjs` passed using isolated workspace storage. They covered elbow and curved routes on new arrows and lines, JPEG upload and SVG embedding, PNG and WebP transparency, image movement and cross-editor rendering, cached image reload while offline, a deleted endpoint detaching across two editors and reload, dashboard thumbnails reflecting saved content, and cross-board image paste. The ten three-editor checks, five P1 canvas checks, and eight toolbox checks also passed. The results are in `.cache/canvas-assets-verification/results.json`.

## Canvas grid and connection tools

`npm run check` passed typecheck, lint, **51 automated tests**, and API, sync, and web builds. The Chromium toolbox suite verified that grid visibility works independently of snapping, both sides of a drawn shape land on the intended grid lines, a small drag stays visually in the same cell, movement and resizing save snapped coordinates to both browsers, and the visible grid scales with zoom. It also checked backward loose arrows, existing shape anchors taking priority over the grid, and removal of the dedicated connector tool and `C` shortcut.

The built preview passed **69 Chromium checks** across the toolbox, primary and edge canvas audits, geometry and export repairs, and P0 suites. Those suites use Arrow for new connections. The geometry and export suite uses a saved connector from the app’s flowchart template to verify routed geometry, styling, and curved SVG output. No uncaught browser errors were reported.

## Canvas polish and first P1 features

`npm run check` passed typecheck, lint, **51 automated tests**, and API, sync, and web builds. The added integration test verified membership enforcement on checkpoint previews, exact object and order restoration, and local undo.

Five focused Chromium scenarios in `scripts/browser-p1-canvas.mjs` passed on the built app with isolated MongoDB. They verified picker dismissal and temporary panel hiding during real drag and resize, persistent groups and independent duplication, alignment-guide drawing and snapping, the remote text-editing indicator clearing, and an automatic checkpoint preview and restore across two editors with undo. Raw results are in `.cache/p1-canvas-verification/results.json`.

The six toolbox checks, ten edge audit checks, and ten three-editor checks also passed. These exercised centered text over shapes and empty space, emulated touch, larger text, text and connector styling, concurrent Y.Text editing, and offline reload and merge. The four suites reported no uncaught browser errors. The one-hour offline editing target was outside this run.

## Admin dashboard

`npm run check` passed typecheck, lint, **50 automated tests**, and the API, sync, and web builds. The API tests verified one-time owner enrollment, denial on an unapproved browser even with the correct password, rejection of a copied session without its browser approval, same-origin enforcement, logout and sign-in, owner-only invitations, recipient matching and replay rejection, deduplicated presence, and expiry filtering. Admin invitation delivery passed with a loopback SMTP receiver.

Five Chromium scenarios in `scripts/browser-admin.mjs` passed on a built preview with an isolated MongoDB database. They covered owner setup and sign-in, rejection from a separate browser, delegated access and phone-width layout, online and duplicate-tab counts, and collaboration totals changing when users join or leave a shared canvas. The 10-scenario three-editor regression also passed, including offline reload and merge. Both browser suites reported zero uncaught errors. The admin browser results are in `.cache/admin-verification/results.json`.

## Canvas toolbox, text placement, and attached edges

`npm run check` passed TypeScript, ESLint, **48 tests in six files**, and the API, sync, and web builds. The geometry tests cover both lines and arrows following moved or resized targets, preserving the last endpoint after target deletion, and reattaching on undo.

`scripts/browser-canvas-tools.mjs` passed six focused scenarios with Chromium and the local API, WebSocket service, and MongoDB. It exercised all ten flowchart-library choices, immediate text focus over shapes and empty space, touch text entry and arrow drawing, the snap preview, attachment follow-through on two clients and after reload, SVG path and arrowhead fidelity, and endpoint detachment, reattachment, and undo. Touch input was emulated. The browser record is in `.cache/canvas-tools-verification/results.json`.

The 37 canvas audit checks, 10 edge audit checks, and seven geometry/export browser checks also passed. The built preview passed 10 three-editor checks and seven P0 checks, including concurrent Y.Text edits, offline reload and merge, pinch, and cached board reopening. The suites reported zero uncaught browser errors.

The local login origin probe returned `403 ORIGIN_DENIED` at `http://127.0.0.1:5173` and reached request validation at the configured `http://localhost:5173`. It used an empty test payload and made no admin or configuration edits.

## P0 product gaps — November 7, 2026

Typecheck, ESLint, **46 automated tests across six files**, and API/sync/web builds passed. The added tests cover scalar-conflict retention/resolution/undo, a late concurrent replacement, choice validation, arrow bounds/SVG, anchored pinch limits, real local SMTP delivery and failure fallback, and owner role changes with durable WebSocket write enforcement. The final frontend adjustments were rechecked with typecheck, lint, the web build, and the relevant browser suites.

The built preview passed **seven focused P0 browser scenarios**: standalone arrow transforms/export/reload, object culling during pan, touch pinch and mobile status/pending edits, live member role changes, offline/online same-field conflict resolution and JSON backup, cached reopening on HTTP 503/429 with an online browser, and explicit board denial. SMTP was checked with a loopback receiver, with no external mail sent.

The regression runs passed 47 canvas audit checks, seven line/pen/SVG/fit checks, ten three-user collaboration checks, four homepage/invitation checks, and eight two-user/offline smoke checks. The combined run hit the local sign-in rate limit. The affected smoke and repair suites passed on a fresh preview after adding the transient HTTP 429 cache fallback; the P0 suite was also rerun against that build. No uncaught browser errors occurred in the passing runs.

See the [feature-by-feature report](p0-report.md), [raw P0 results](p0-verification.json), and [regression summary](p0-regressions.json). Browser tests use Chromium and emulated touch, not physical phones or other browsers. No latency, catch-up duration, or frame-rate target was inferred from these tests. The PRD stayed unchanged; source, tools, databases, caches, profiles, and verification outputs stayed under `D:\SyncTeam`.

## Canvas geometry, connector labels, SVG, and fit repairs — November 6, 2026

The final full `npm run check` passed typecheck, lint, **38 Vitest tests across five files**, and API/sync/web production builds. Seven new tests cover signed/rotated bounds, live attached connector geometry, specialized SVG paths, Bezier/arrowhead/style/opacity preservation, supplied text layout, escaping, smoothed pen paths, and negative-coordinate export bounds.

The built app was tested with the real local backend and workspace MongoDB:

- The original canvas and edge audits now report **47 passes, zero failures**, including all seven assertions that previously exposed the five requested bug groups.
- `scripts/browser-canvas-fixes.mjs` passed **seven focused scenarios**: persisted line drag/resize/rotation/undo/redo with collaborator equality and reload; horizontal/vertical/backward line transforms; scaled pen point arrays and rendered extents; visibly styled/aligned connector labels; SVG paths/labels/curves/opacity/wrapping; and fit over backward-line/rotated-shape pixels.
- The SVG was parsed and rasterized in Chromium, then visually inspected against the canvas. A unique-color wrapped text block's SVG/canvas bounds differed by **0–1 px** in the exercised case. This is a local layout observation, not a cross-viewer pixel-perfect guarantee.
- The ten-scenario three-user test passed again after the changes. The original collaboration regression also passed with `TEST_OFFLINE_RELOAD=1`, including actual offline refresh, reconnect, durable reload, and revoked-access protection.
- No uncaught browser errors occurred in these runs. All storage/artifacts remained inside `D:\SyncTeam`, no dependencies were added, and the PRD remains unchanged. Temporary workspace services were stopped after verification.

Evidence: [focused results](canvas-fixes-verification.json), [SVG text comparison](svg-text-comparison.json), [canvas audit](canvas-audit-verification.json), [edge audit](canvas-edge-verification.json), [three users](three-user-verification.json), [SVG render](images/svg-export.png), and [remaining missing features](canvas-feature-audit.md). The initial failing audit is preserved separately in `canvas-audit-before-fixes.json` and `canvas-edge-before-fixes.json`.

## Three simultaneous users — November 6, 2026

`scripts/browser-three-users.mjs` exercised the built app with three different accounts in isolated Chromium contexts, real WebSocket connections, one local API/sync node, and the workspace MongoDB. **All 10 browser scenarios passed**, with no uncaught browser errors:

1. Register three independent accounts and join one owner-created board as editors.
2. Verify every browser shows three-person presence and has its own sync connection.
3. Draw rectangles, ellipses, and pen strokes concurrently for three rounds; all replicas contain the same nine objects.
4. Change colors simultaneously and verify delivery to all users.
5. Move three objects concurrently and verify every browser receives the saved positions.
6. Have all three edit different fields on one object; retain the chosen fill, stroke, and thickness together.
7. Have all three type into the same Y.Text label for three overlapping rounds; preserve each user's three characters and converge to identical text.
8. Observe live incoming cursor/selection presence for all three users and capture the rendered canvas in each browser.
9. Disconnect the third user, make edits in all three browsers, reload the offline browser from its local cache, reconnect, and merge all twelve objects.
10. Reload all three browsers online; compare complete normalized object data and verify identical SHA-256 hashes, synced status, and three-person presence.

The report records overlapping action intervals so the workload is demonstrably concurrent rather than three sequential editors. These intervals and whole-scenario durations are **not edit latency measurements**. The test does not establish Internet latency, cross-device/browser compatibility, production capacity, or Redis multi-node behavior.

The six existing `durable WebSocket sync` integration tests also passed, including persistence-before-ack, reconnect/journal recovery, viewer and revoked-user protections, and the four-editor admission cap. Eleven unrelated integration tests were skipped by this targeted invocation, not counted as newly run passes.

See [three-user verification](three-user-verification.json), [screenshot](images/three-users.png), and the raw artifacts/final canvas export in `.cache/three-user-verification`. Only the verification harness and documentation changed; application code and dependencies were left unchanged. All artifacts and test storage stayed under `D:\SyncTeam`. The temporary workspace test stack was stopped afterward.

## Canvas colors and feature audit — November 6, 2026

The full check passed typechecking, ESLint, **31 Vitest tests across 4 files**, and API/sync/web production builds. Four added color tests cover legacy text contrast, visible color channels, optional color validation, replica merging, and local undo preserving a remote fill change. Final color helper/tool-selection adjustments were followed by typecheck, lint, the four color tests, and a fresh web build.

In the initial color-only audit, two browser scripts exercised the canvas against real backend/MongoDB services. Their **47 checks produced 40 passes and 7 recorded failures** across five bug groups, which were left unchanged until the user's subsequent repair request. The repairs and current passing results are above. All color checks passed at that baseline. Neither audit produced an uncaught browser error. Historical evidence: [primary report before repairs](canvas-audit-before-fixes.json) and [edge report before repairs](canvas-edge-before-fixes.json).

The existing two-user regression also passed on the built app, including `TEST_OFFLINE_RELOAD=1`: collaboration, actual offline refresh, reconnect convergence, reload, and revoked-access rejection with retained local export. Desktop and phone-size screenshots were visually inspected. Testing uses Chromium; real touch gestures, other browsers, and production capacity remain unverified.

Everything created for the tests stayed under `D:\SyncTeam`; the PRD remains 30,381 bytes. No dependencies were added. The test stack was temporary and was stopped afterward.

## October 28, 2026 baseline

These are observed checks from the local Windows workspace, not the PRD's aspirational performance targets.

## Homepage and invitation update

The current application passes TypeScript checking, ESLint, **27 Vitest tests across 3 files**, and all three production builds. This update ran the default **1,000** randomized convergence simulations, along with the existing 5,000-operation offline test; the earlier 10,000-run baseline below is retained as historical evidence for the unchanged shared CRDT model.

Seven new API integration tests verify recipient-private inboxes, no access before acceptance, exact assigned roles, invitations sent before registration, duplicate-send coalescing, decline, owner cancellation, sender authorization, expiry/deleted-board rejection, simultaneous acceptance, revoked-access rejection, and preservation of an existing member's role. Integration coverage now has 17 tests; convergence has 4 and geometry/protocol has 6.

`scripts/browser-home-invites.mjs` exercises the public homepage on desktop and mobile, signup/sign-in navigation, create-canvas intent across registration, a persistent top-right invitation badge/popup, pre-signup delivery, acceptance into a live shared board, notification delivery while editing another board, decline, owner cancellation, mobile inbox layout, and isolation of inbox keyboard events from canvas shortcuts. Escape closes the popover and returns focus to the invitation button. Browser results are in [home-invitations-verification.json](home-invitations-verification.json); screenshots are in `docs/images` and `.cache/home-invitations-verification`.

The existing two-browser canvas regression harness was updated for the public homepage and explicit auth routes. Its prior collaborative editing, offline/reconnect, durable reload, revoked-access export, and mobile-layout scenarios continue to be checked separately.

Invitations refresh through authenticated REST polling every five seconds and on focus/online events; these checks do not imply a sub-second notification service or email delivery. No new dependencies or external services were installed for this update.

## Original large-convergence baseline

The following completed with exit code 0 using the portable Node **22.23.4** runtime:

```powershell
. .\scripts\env.ps1
$env:CONVERGENCE_RUNS='10000'
npm.cmd run check
```

- TypeScript type checking: passed.
- ESLint: passed.
- Vitest: **20 tests passed across 3 files**, with no unhandled errors.
- API, sync, and web production builds: passed. The built Node entry points were also started and exercised through the browser, rather than only checking that bundling succeeded.
- Production dependency audit (`npm audit --omit=dev`): **0 known vulnerabilities** at the time of verification. This does not substitute for an application security review or a development-dependency/image audit.

### Test coverage by behavior

| Suite                         | Tests | Verified behavior                                                                                                                                                                                                                                                                          |
| ----------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Convergence                   | 4     | Concurrent character insertions and field merges; local-only undo; 5,000 offline operations; 10,000 four-replica randomized simulations with delayed/reordered/duplicated updates                                                                                                          |
| API and WebSocket integration | 10    | Request validation; board privacy; refresh rotation/reuse detection; Origin checks; invites and privilege boundaries; journal recovery; two-client delivery; offline catch-up; viewer/revocation rejection; simultaneous four-editor admission; prevention of delivery to a revoked viewer |
| Geometry and protocol         | 6     | Rotated anchors; connector detachment; stroke simplification; bounded large-update chunking and byte-exact reassembly; invalid chunk order; invalid geometry                                                                                                                               |

The 10,000-run convergence test took about **144 seconds** on this machine. That is test execution time, **not edit latency**. The test yields periodically so the runner can process its reporting messages. Its fixed operation seed makes the generated workloads repeatable; no claim is made about exhaustive CRDT or adversarial coverage.

## Browser verification

The production build was served locally with the real API/sync services and the project-local MongoDB. Two isolated Chromium contexts performed the workflow below:

1. Register an account and open the dashboard.
2. Create a flowchart from the starter and share an invite link.
3. Register a second teammate through that link; verify both people appear in presence.
4. Create/edit a sticky note in one browser; verify the other browser receives the extra object.
5. Disconnect the second browser; draw a rectangle while offline.
6. **Reload while still offline**; verify the application shell loads and the unsynced object survives in IndexedDB.
7. Reconnect; verify the first browser receives the offline object and the sender reaches “All changes synced.”
8. Reload online; verify durable board recovery.
9. Disconnect again, create another local object, revoke the teammate's membership, then reconnect. Verify the upload is rejected, the owner's document is unchanged, and the teammate can export a JSON copy containing the unsynced object.
10. Capture desktop and mobile layouts and verify no uncaught browser errors occurred.

All checks passed. The machine-readable result is [browser-verification.json](browser-verification.json). Raw screenshots and the revoked user's test export remain in `.cache/verification`; selected screenshots are copied to `docs/images`.

![The verified collaborative canvas](images/canvas.png)

## Storage boundary

All installed project runtimes, npm packages, downloaded test browsers/MongoDB binaries, application database files, browser test profiles, caches, temporary databases, and generated artifacts were created under `D:\SyncTeam`. The original `SyncTeam-PRD.md` remains unchanged at 30,381 bytes. No global packages, system database services, or Docker installation were created.

## Historical initial verification gaps

At the initial baseline, Redis multi-node behavior, containers, external CI, public TLS, crash recovery, load, rendering, latency and coverage were unverified. Later dated sections above and the current report supersede that list. Docker remains unexecuted. See [implementation status](implementation.md) before treating the repository as a finished production system.
