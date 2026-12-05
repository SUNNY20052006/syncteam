# Remaining-feature implementation report

November 15, 2026. This report covers the remaining-work request, including the user's subsequent instruction to include account features. The original PRD is preserved. Public domain, hosting and provider credentials remain placeholders by request.

## Product behavior

| Area                       | Result and practical limits                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google and GitHub sign-in  | Both authorization-code flows implemented with PKCE, browser-bound one-use state and server-side token exchange. Provider identity and verified email are checked. Linking an existing local account requires signing in first. Provider responses are mocked in integration tests; actual Google/GitHub application registrations and callback allowlists are still needed. Buttons appear only when configured. |
| Email verification         | Required in the production template. Registration creates no signed-in session until verification. One-use proof links expire after 24 hours; proof hashes, rather than raw proofs, are stored. Browser flow passes through TLS SMTP in an isolated fixture. Real mailbox delivery remains unverified.                                                                                                            |
| Password recovery          | Generic request response, one-use 30-minute link, password validation, and transactional revocation of all old sessions. Tested with old-password rejection, session invalidation, replay rejection and a login/reset race.                                                                                                                                                                                       |
| Account email delivery     | Encrypted durable MongoDB outbox, bounded retries and multi-replica delivery leases. Failed jobs survive API restart. Successful sends remove queued ciphertext. SMTP acceptance is not proof of inbox delivery; a crash after SMTP acceptance can resend the same one-use link.                                                                                                                                  |
| Clipboard                  | Native copy/paste transfers structured objects across tabs/boards, preserving groups, attachments and formatting with fresh IDs. External text and PNG image paste work. Internal fallback is per user and handles unavailable storage. Cross-origin clipboard permissions still depend on the browser.                                                                                                           |
| Align and distribute       | Selection menu aligns all six directions and distributes horizontally/vertically. Groups move as units; attached edges follow their nodes. Changes sync and support local undo/redo. Distribution needs at least three independent units.                                                                                                                                                                         |
| Whole-board PNG            | Export menu includes both the viewport and entire canvas. Offscreen content and rich labels are included through the shared SVG renderer. Raster size is limited to 4096 pixels per dimension and 16 million pixels overall. Very large boards are scaled down.                                                                                                                                                   |
| Character-range formatting | Select characters while editing, then apply bold, italic, size or color. Y.Text attributes merge, sync, undo and survive reload/export. Relative positions preserve the selected characters across remote insertions. The canvas and formatted preview display styles; the native editing textarea remains plain. Alignment applies to the complete label.                                                        |
| Offline images             | New images and cross-board image copies queue locally under stable asset IDs, survive offline reload and publish idempotently on reconnect. Existing cached/queued bytes render offline. A never-downloaded remote image cannot be fetched while disconnected.                                                                                                                                                    |
| Offline comments           | Create/delete operations and comment previews persist locally. Reconnect retries are idempotent; server tombstones prevent deleted comments from reappearing. Pin delivery still uses polling, rather than instant socket fanout.                                                                                                                                                                                 |
| Pen streaming              | New strokes append point deltas through Y.Array instead of repeatedly replacing the entire point list. Existing array-based strokes remain readable. Final simplification, resize, export and local undo are retained. Updated sync validators must be deployed before clients that write the new format.                                                                                                         |

Offline storage is partitioned by user. The combined image/comment outbox is bounded to 500 operations and 64 MB. Permanent replay errors remain visible for retry. Clearing site data, browser eviction or storage exhaustion can remove/prevent local recovery; this is not an unlimited offline guarantee.

## Backend and operations

Validation now runs in a bounded CPU worker pool. Global document roots, size, object count, order and conflict metadata are always validated. Property validation can use the server-observed dirty-object set only against a fully validated owned base. Unresolved CRDT dependencies are rejected. A 1,200-case differential test compares full and incremental acceptance of valid and hostile changes. Invalid contributors are isolated from valid dependent updates in the same batch. Journal durability still precedes every ACK.

Authorization reads coalesce requests queued before a fresh database read starts. There is no reusable permission TTL cache. Both writers and post-commit recipients retain authoritative checks. The redesign's later permission cache with ordered revocation/serving barriers is still a separate correctness gate; this pass does not claim to implement that architecture stage.

The default owner lease is now five seconds with a conservative local serving margin and one-second renewal cadence. Node startup no longer waits indefinitely for optional Redis. Redis outage, cold startup, owner replacement, malformed streams, durable recovery and backup restoration are exercised in the production-path fixture. Measured recovery times are recorded below, rather than inferred from the configured lease.

Large-board camera gestures now use a bounded bitmap cache for the object layer, with overscan to reduce rebuilding while zooming. Object/image/visibility changes invalidate it; live cursors, comments and selection overlays remain separate. The object tree is retained when its inputs are unchanged, while event handlers read current selection/view state. Ordinary drawing returns at gesture end and viewport PNG explicitly bypasses the temporary cache. The cache uses a four-megapixel budget plus padding and skips oversized bounds. The temporary zoom preview can look softer; saved geometry and full-detail export are unchanged. Rapid wheel events now accumulate against current viewport state rather than overwriting earlier events in the same render interval.

Prometheus, Alertmanager and a provisioned 12-panel Grafana dashboard are supplied. Monitoring is private by default. Configured external notifications can use an HTTPS webhook or TLS SMTP. Native, checksum-verified binaries run from this workspace; Docker was not installed or run. A manual release workflow can publish revision-tagged service/web images and record registry digests. Registry publishing and deployment have not been executed.

## Verification

The native HTTPS fixture uses production builds, a private test hostname, TLS, Nginx/Caddy, two API processes, two sync processes, authenticated MongoDB and Redis. It exercises production routing/cookies rather than Vite's development proxy. All services still share this workstation; this is not a public Internet deployment.

- A real offline hour passed: **5,000 mouse-edit operations over 3,600,585 ms**, nine offline reload checkpoints, two online teammates, convergence and reload on all three clients. Reconnect-to-remote scene draw measured **1,033 ms**. The test started at 12:05 UTC and finished at 13:05 UTC. It used the new shared model/sync build before the later email-relay and UI hit-testing fixes.
- Chromium, Firefox and WebKit each passed six desktop checks: signup/session, durable drawing, text over shapes, undo/redo, reload and SVG download. Firefox/WebKit used a fixture-only CONNECT proxy for DNS and per-context trust of the private test certificate. Physical Safari, Edge, phones and tablets were not tested.
- Verification and password recovery passed five browser checks through real TLS SMTP on loopback. No outside email was sent. OAuth provider exchanges have integration coverage with mocked providers, not live Google/GitHub accounts.
- Editor regressions caught and fixed focus loss in range formatting, a pen point-container mismatch, and labels that rendered but did not receive clicks. Failed first runs remain in logs; clean rerun evidence is recorded separately.
- A new camera-cache browser check verifies a teammate's recolor appears in cached pixels, export returns to full-detail drawing, cache cleanup works, and a million-unit object skips bitmap allocation. The editor follow-up suite now has eight checks.

Typecheck, ESLint, all production builds and **84 tests across 11 files passed** in the clean final unit run. Expanded backend coverage includes API, sync, common server utilities and the shared protocol/model, including unimported startup entrypoints: **85.67% lines/statements, 91.28% functions, 78.58% branches**. CI checks the 80% line/statement/function floors and saves coverage artifacts. Bootstrap code executed only in child processes is not counted as covered by this in-process report. A separate run passed all four convergence tests with **10,000 randomized four-replica simulations** of delayed, reordered and duplicated updates. This took 176 seconds of test execution, not edit latency. The final editor also passed six smoke checks on each of Chromium, Firefox and WebKit, followed by five account browser checks. The production dependency audit reported zero known vulnerabilities on this date; that is not a security guarantee.

The production backend fixture passed nine checks, including immutable/private uploads, Redis interruption/cold starts, owner replacement, malformed/catch-up streams, revocation, encrypted restoration and shared throttling. The native monitoring fixture passed six checks, including a firing Prometheus rule delivered through Alertmanager. SMTP notification configuration also passed the native Alertmanager validator without sending external messages. Final editor-suite, rendering and latency outcomes are recorded below.

## Measured latency and rendering

The unchanged-build comparison measured today used the same three-browser source-input-to-remote-Konva-draw harness, 20 rounds per load, with 240 receiver observations each:

| Background load                                        | Baseline mean | Baseline p95 |
| ------------------------------------------------------ | ------------: | -----------: |
| Light: 4 users / 1 board, 2 edits/s                    |        118 ms |       216 ms |
| Moderate: 100 users / 25 boards, 25 edits/s            |        334 ms |       713 ms |
| Heavy: 400 users / 100 boards, 100 edits/s plus bursts |      3,141 ms |     5,940 ms |

The new build completed three independent trials per load, 20 rounds and 240 receiver observations per trial. No other CPU test jobs ran during these measurements. The comparison is one same-day baseline trial per load versus three new trials; it is not an interleaved controlled experiment. The earlier November 11/12 reports remain historical evidence.

| Load     | Before mean | New mean | Before p95 |  New p95 | New median | New observed maximum |
| -------- | ----------: | -------: | ---------: | -------: | ---------: | -------------------: |
| Light    |      118 ms |   119 ms |     216 ms |   213 ms |     103 ms |               739 ms |
| Moderate |      334 ms |   178 ms |     713 ms |   469 ms |     122 ms |               623 ms |
| Heavy    |    3,141 ms |   533 ms |   5,940 ms | 1,565 ms |     371 ms |             3,578 ms |

The light mean is essentially unchanged (0.8% higher), and its largest observation increased. Moderate mean decreased **46.6%** and heavy mean **83.0%**; heavy p95 decreased **73.6%**. These are observed comparisons on this workstation, not public-Internet guarantees or universal worst-case bounds.

| Load / trial |   Mean |      p95 |      Max | Background connected |  ACKed / sent | Converged boards |
| ------------ | -----: | -------: | -------: | -------------------: | ------------: | ---------------: |
| Light 1      | 118 ms |   186 ms |   239 ms |                  4/4 |         53/53 |              1/1 |
| Light 2      | 118 ms |   208 ms |   739 ms |                  4/4 |         52/52 |              1/1 |
| Light 3      | 122 ms |   219 ms |   302 ms |                  4/4 |         53/53 |              1/1 |
| Moderate 1   | 113 ms |   208 ms |   304 ms |              100/100 |       663/663 |            25/25 |
| Moderate 2   | 117 ms |   278 ms |   352 ms |              100/100 |       668/668 |            25/25 |
| Moderate 3   | 305 ms |   600 ms |   623 ms |              100/100 |   1,175/1,175 |            25/25 |
| Heavy 1      | 423 ms | 1,202 ms | 2,015 ms |              400/400 |   6,928/6,928 |          100/100 |
| Heavy 2      | 400 ms | 1,034 ms | 1,611 ms |              400/400 |   7,190/7,190 |          100/100 |
| Heavy 3      | 778 ms | 2,055 ms | 3,578 ms |              400/400 | 11,698/11,698 |          100/100 |

All **2,160** timed receiving observations rendered, with no measured protocol rejections or participant drops. Backlogs present at measurement end were drained and every offered background message was acknowledged before convergence checks. The intermediate heavy-load gate is **not passed**: trial 3 exceeded the 700 ms mean budget, and every heavy trial exceeded the 1,000 ms p95 budget. Timed workload blocks were short, not ten-minute sustained acceptance runs. All API, sync, database and browser processes shared an i5-1235U/16 GB Windows workstation with accelerated Iris Xe graphics.

One additional replica-set preflight timed out waiting for a primary before light trial 3 and produced zero timed observations. Its full failed record/log is preserved in `.cache/followup-after-startup-failure.*`. Cleanup was corrected to stop partially started members without masking the startup error; the three remaining trials then resumed on fresh fixtures. No timed samples were removed. This failed setup is not counted as successful availability testing.

The isolated recovery rerun measured **4,925 ms** from killing a sync owner to recovered content. Cold starts without Redis made both sync nodes ready in **1,135 ms**, with a durable remote edit by **1,537 ms**. Earlier concurrent-test recovery attempts varied, including a protocol probe that waited 30 seconds before noticing a closed connection. The corrected probe detects closure immediately and permits bounded reconnect retries while an old owner lease expires. These are measured examples, not recovery deadlines.

Rendering investigation preserved an initial sequential-automation run that was very slow at both object counts. Its small-wheel case was vertical panning, not actual zoom, and awaiting each automation command constrained input supply. It is not a comparable before/after FPS baseline. The final probe instead offers 120 native input events at 60 Hz without awaiting each event, checks actual wheel delivery, measures Konva scene draws, and separately records preparation/gesture-exit delays. Coalesced input counts, delayed draws and overruns remain in the results. No idle-animation-frame or physical-display FPS claim is made.

| Visible objects / gesture | Scene draws/s during input | Preparation | Gesture exit | Draw interval p95 |
| ------------------------- | -------------------------: | ----------: | -----------: | ----------------: |
| 2,000 / pan               |                       49.0 |      352 ms |       433 ms |           33.6 ms |
| 2,000 / zoom              |                       57.0 |      242 ms |       454 ms |           18.6 ms |
| 10,000 / pan              |                       54.1 |    1,401 ms |     1,626 ms |           26.8 ms |
| 10,000 / zoom             |                       16.1 |      979 ms |     1,188 ms |           41.6 ms |

Initial readiness measured 3.36 seconds at 2,000 objects and 6.40 seconds at 10,000. The **strict 60-fps goal remains unmet**, and 10,000-object zoom and gesture-transition delays remain visible limitations. These two-second rectangle/text probes do not establish complex-shape or physical-device performance. Functional persistence passing is separate from a rendering-performance pass.

## Remaining external setup and gates

1. Choose domain/hosting, provision public TLS and verify through the Internet from independent devices/networks.
2. Create Google/GitHub OAuth apps, enter private client credentials and register exact callback URLs. Configure SMTP and validate real mailbox delivery. See the [Google flow](https://developers.google.com/identity/protocols/oauth2/web-server) and [GitHub flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps).
3. Run Linux images/Compose, release publishing, S3 policy/credentials, off-host backups and external alert routing in the selected environment. These templates are not a deployment claim.
4. Complete sustained capacity acceptance and a separately provisioned backend experiment. Keep **four editors per canvas**; the separately gated 100-editor expansion is not enabled.
5. Complete ordered authorization-control barriers and partition tests before introducing reusable permission caching. Fresh checks remain active.
6. Verify physical browser/device performance and complex-shape workloads. The rendering harness measures actual scene draws during input, not idle animation frames.

## Reproducible artifacts

All files, tools, dependencies, databases, profiles and caches remain under `D:\SyncTeam`.

Selected measurements and validity checks are preserved in [machine-readable results](remaining-work-results.json). The original raw artifacts remain in the workspace paths below.

| Evidence                          | Workspace location                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| Unit/integration coverage         | `.cache/coverage/backend/coverage-summary.json`, `.cache/followup-fullscope-coverage.log` |
| HTTPS suite summary               | `.cache/https-regression/results.json`                                                    |
| New editor flows                  | `.cache/followup-browser-verification/results.json`                                       |
| Account browser flows             | `.cache/account-browser/results.json`                                                     |
| Browser matrix                    | `.cache/browser-compatibility/results.json`                                               |
| One-hour offline run              | `.cache/offline-hour/results.json`                                                        |
| Rendering input/draw measurements | `.cache/rendering-verification/results.json`                                              |
| Production-path backend           | `.cache/production-verification/results.json`                                             |
| Monitoring pipeline               | `.cache/observability-verification/results.json`                                          |
| Same-day latency baseline         | `.cache/followup-before/results.json`                                                     |
| New latency runs                  | `.cache/followup-after/results.json`                                                      |
