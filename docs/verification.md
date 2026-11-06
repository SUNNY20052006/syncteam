# Verification record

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

## Not yet verified

No Redis server or Docker daemon is installed in this workspace. Redis multi-node behavior, Docker images/Compose startup, external CI execution, public TLS deployment, process-kill crash recovery, 400-socket load, rendering FPS, measured edit-to-render latency, and the 80% backend coverage goal remain unverified. See [implementation status](implementation.md) before treating the repository as a finished production system.
