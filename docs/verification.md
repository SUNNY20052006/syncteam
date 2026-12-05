# Verification record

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
