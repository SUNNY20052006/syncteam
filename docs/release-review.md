# Release review after the architecture and Playful Canvas changes

Status: functional regression review passed locally on December 29, 2026. Performance acceptance remains incomplete; this is not an unconditional production approval.

The review compares the working tree with `0791fa42ef56689aea6e0cf02a0f561d37e50fdd`, the local upstream reference at the start of the review. It includes modified tracked files and new untracked feature files. No push or deployment is part of this review.

## Scope

- New architecture: durable journal acknowledgements, coordinator ownership/fencing, preview authorization, convergence, reconnect, offline recovery and restart behavior.
- Games: admission, private drawing isolation, timed/manual results, repeated turns, waiting-player live updates, held strokes crossing deadlines and rejected-write recovery.
- Reactions and stickers: live updates, permissions, independent copies, library editing, sharing, insertion, removal and retained images.
- Existing product: homepage, authentication/account flows, verification/reset delivery fixtures, dashboard, invitations, workspaces, canvas tools, layering, text, connectors, uploads, exports, comments, admin and cross-browser behavior.

The review runs source checks and the existing regression scripts on isolated local HTTPS fixtures. Email/provider behavior uses local fixtures; it does not establish live provider delivery or live OAuth registration. Tests use project-local databases, browser profiles, tools and artifacts.

## Release gates

Functional checks and performance acceptance are reported separately. A passing browser scenario does not certify arbitrary traffic capacity, hosted P95 or the free-tier CPU budget. Earlier measurements in [the handoff report](doodle-handoff.md) showed intermediate committed-render misses and CPU-budget failures; they remain open unless a new measured run resolves them.

## Validation results

- `npm run check`: typecheck, lint, 13 deployment configuration checks, 212 tests across 22 files, workspace builds and client-secret scanning passed.
- `npm run test:coverage`: all 212 tests passed. Statements 84.59%, branches 76.67%, functions 85.03%, lines 87.10%; configured coverage gates passed.
- Both `npm audit --omit=dev --audit-level=high` and the full dependency audit reported zero vulnerabilities.
- All 17 legacy HTTPS browser suites passed after repairs and targeted reruns. The original failed runs remain in the artifacts; they have not been replaced with successful records.
- All 14 additional architecture/feature suites passed: protocol, preview fidelity, Playful Canvas, game review, editor polish, round results, playable games, doodle synchronization, live comments, browser compatibility, account flows, Brevo transport, image cleanup and local database startup. Browser compatibility covers eight checks in each of Chromium, Firefox and WebKit.

These are repeatable scenarios, not proof that every possible user action or failure mode is covered. See [the machine-readable summary](release-review-results.json) for final run sources. Raw records remain in `.cache/release-review/`, `.cache/release-quality.log`, `.cache/release-coverage.log`, `.cache/release-audit.log` and `.cache/release-audit-all.log`.

## Feature findings

| Area                          | Locally verified behavior                                                                                                                                                                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Collaboration and persistence | Three-user simultaneous drawing and transformations, durable convergence, remote edits excluded from local undo, offline IndexedDB reload/recovery, reconnect and restart recovery. Temporary previews do not enter exports or durable recovery.                                          |
| Secret Drawing Reveal         | Separate participants can draw concurrently without seeing one another's private work. Timer and manual endings reveal participant results in the comparison view.                                                                                                                        |
| Pass the Doodle               | Three players receive three real ten-second turns each; waiting players see live growing strokes. A held stroke crossing the deadline does not disconnect clients. An intentionally rejected out-of-turn write stays rejected, preserves a local recovery and rejoins without navigation. |
| Draw This Together            | Prompt-driven shared drawing and results work; all participants receive the round result.                                                                                                                                                                                                 |
| Game UI                       | Centered round, tool access, permission indicators, result reopening, completed-round collapse and normal editing after completion are covered.                                                                                                                                           |
| Reactions and stickers        | Anchored reaction picker and animation, live placement, sticker insertion at viewport center, independent grouped copies, editing saved stickers, sharing permissions/link access, deletion and image references are covered.                                                             |
| Existing editor               | Colors, thickness/opacity, text and note finalization, region erasing, all shape tools, lines and connectors, resizing/rotation, one-layer ordering, grid/snapping, zoom/pan/pinch, minimap, image upload and exports passed the regression scenarios.                                    |
| Product flows                 | Landing preview/navigation, dashboard templates/cards/search/paging/workspaces, invitations, access changes, account menus, admin flows, verification/reset and session revocation passed their local fixtures.                                                                           |
| Backend operations            | Shared throttling/revocation, coordinator routing/fencing, Redis interruption, malformed document rejection, bounded catch-up, encrypted backup/restore and image recovery/cleanup passed.                                                                                                |

## Repairs made during this review

One application issue was reproduced: at a 320×568 viewport, dashboard navigation pushed the account control below the screen. The sidebar navigation now shrinks and scrolls when vertical space is tight. The dashboard browser suite passed after the change, including mobile navigation and account access.

Five older browser drivers needed updates for the current product: thickness is now a slider; connector selects have explicit accessible labels; the eraser masks a region rather than deleting a whole object; connector cleanup is tested with an explicit Delete action; and the touch-pinch test must close the pen picker before touching the drawing surface. The assertions still verify the intended behavior. The 37-group canvas audit and seven-group P0 suite passed. One attempted P0 rerun collided with the still-running review fixture on port 5443; it was rerun successfully after that fixture closed. This was a test orchestration failure, not an application outage.

## Measured performance and remaining release limits

| Local workload                                                                      | Result                                                                                           | Limit                                                                                                                |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Fresh Pass the Doodle ink, three users, 216 receiving observations                  | Visible/committed P95 569.7 ms; ACK P95 565.9 ms; zero missing observations                      | Local loopback and development hardware, not hosted Render/Atlas                                                     |
| Three simultaneous editors, default deployment switches, 720 receiving observations | Visible/committed P95 437.1 ms; mean CPU 0.231 cores                                             | Two intermediate committed positions missed; exceeds the configured 0.08-core budget                                 |
| Same workload with optimized preview/cache/batching switches                        | Visible preview P95 50.7 ms; committed P95 447.5 ms; mean CPU 0.181 cores                        | All preview targets shown, but four intermediate committed positions missed; CPU gate still fails                    |
| Current distributed protocol burst: 100 boards, 400 sockets, 400 overlapping edits  | Durable ACK P50 632.8 ms, P95 1,441.5 ms, P99 1,460.4 ms; no protocol errors; convergence passed | Exceeds one second; short protocol burst across two API/two sync processes, not a browser or free-tier capacity test |
| Current 2,000-object protocol board                                                 | Ten observed edits, maximum 249.5 ms                                                             | Does not measure browser frame rate or establish a 60-fps large-canvas result                                        |

The first three rows retain the previous isolated native-browser measurements in [the handoff report](doodle-handoff.md); this review did not rerun or relabel them as new benchmarks. The last two were measured in this release review. All final-state/restart checks passed in the three-user trials despite the intermediate committed-render misses. ACK latency, preview latency and committed visible latency are distinct metrics.

The current protocol run recovered acknowledged content after killing a sync process in about 5.94 seconds. Starting with Redis unavailable reached a durable remote edit in about 5.78 seconds. These are recovery observations, not normal edit P95.

Remaining limits before a strong production claim:

- The CPU budget and strict intermediate committed-render completeness gates are still unmet. A subsecond three-user P95 does not resolve them, and the 400-socket burst is above one second.
- This working tree has not been pushed or deployed. No fresh public Render/Atlas latency, CPU-capped capacity, cold-start or prolonged crowd test was performed.
- Email, OAuth and recovery scenarios here use isolated provider fixtures. They do not revalidate current live provider credentials, consent settings or inbox delivery.
- Linux container execution remains untested; Docker storage is not configured within the permitted workspace. The native compiled HTTPS fixtures do exercise real API/sync services and MongoDB, including distributed routing and Redis fault cases.
- Game session/result/draft collections currently have no automatic retention expiry. Stored game history can grow; retention and quota monitoring remain operational work rather than being silently introduced as destructive cleanup.

Functional findings support a GitHub review and a controlled deployment validation next. They do not support claiming that every feature is flawless under arbitrary traffic or that the current free-tier profile is fully certified. No push or deployment was performed in this review.
