# OAuth, large canvases, live comments and image retention

Verified December 5, 2026. Changes were exercised locally through production HTTPS, the compact host and real isolated MongoDB replica sets. No deployment or real Google/GitHub account authorization was performed. The [machine-readable results](feature-updates-results.json) contain the detailed checks, measurements and remaining gates.

## What changed

| Area                  | Result                                                                                                                                                                                                                             | Remaining limitation                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google/GitHub sign-in | Authorization, PKCE, browser-bound state, explicit linking, cookie sessions and cancellation passed browser checks with isolated providers. Secure local configuration prompts and operator instructions are ready.                | You must register the real provider apps and enter their credentials locally. Live consent/sign-in remains untested.                                 |
| Large canvases        | Camera movement updates Konva directly; large-board React updates are throttled, valid raster caches survive idle transitions, the minimap avoids rebuilding unchanged shapes, and unreadably tiny labels are omitted at low zoom. | Strict 60 fps is still unmet. Some measurements improved and others became slower; see below.                                                        |
| Live comments         | Committed comment additions/deletions trigger MongoDB change-stream notifications and authorized WebSocket invalidation. Editor/viewer browsers refresh immediately and reconnect catches missed changes.                          | Recovery polling and a 30-second browser safety refresh remain. Internet and hosted performance have not been measured.                              |
| Safe image cleanup    | Bounded automatic MongoDB maintenance reclaims eligible old abandoned uploads and assets of permanently deleted boards. Offline cached payloads can be restored without ID reuse or duplicate quota charges.                       | Published/read/recovery data remains protected. Legacy assets and filesystem/S3 stores are retained. The default total payload quota remains 64 MiB. |

## Google and GitHub setup

Follow [the secure setup instructions](oauth-setup.md). Register the provider apps under accounts you control, copy the exact callback URLs printed by `node scripts/configure-oauth.mjs --status`, then use the hidden PowerShell prompts. Secrets go into the ignored local environment file; its replacement is restricted to the current Windows account before credentials are written. Restart the app and run the real login/link/cancellation checks in the guide.

The setup fixture passed five checks: invalid-input rejection, preserving unrelated settings, accurate status and leaving the real `.env` byte-identical. The OAuth browser suite passed eight checks: intended-canvas routing, verified-account creation, secure HttpOnly sessions surviving reload, explicit account linking and cancellation for both providers. Provider pages and token/profile responses were mocked; HTTPS, application routing, browser state/cookies and MongoDB were real. An already linked provider cannot silently verify a different stored email after its provider email changes.

## Large-canvas measurements

Before and after used the same Windows/Chromium workstation and rectangle/short-label workload, with 120 native input events targeted at 60 Hz. Rates count actual Konva scene draws during the gesture, including the measurement tail; they are not idle animation callbacks or physical display frames. Actual delivered inputs and interval distributions are in the JSON. These are single sequential trials, so small differences are not evidence of a stable improvement.

| Objects | Measurement             |       Before |        After |
| ------: | ----------------------- | -----------: | -----------: |
|   2,000 | Pan scene draws/s       |        52.21 |        52.20 |
|   2,000 | Zoom scene draws/s      |        48.28 |        48.83 |
|   2,000 | Pan preparation / exit  | 311 / 462 ms |  298 / 63 ms |
|   2,000 | Zoom preparation / exit | 265 / 472 ms |  70 / 240 ms |
|   2,000 | Initial ready           |     4,597 ms |     5,061 ms |
|  10,000 | Pan scene draws/s       |        52.61 |        48.71 |
|  10,000 | Zoom scene draws/s      |        42.04 |        51.76 |
|  10,000 | Pan preparation / exit  | 895 / 968 ms | 675 / 107 ms |
|  10,000 | Zoom preparation / exit | 937 / 898 ms |  77 / 222 ms |
|  10,000 | Initial ready           |     4,447 ms |     5,648 ms |

At 10,000 objects, zoom throughput improved about 23% and gesture completion stalls were much shorter. Pan throughput was about 7% lower and initial readiness took about 27% longer. This pass does **not** establish that every large-canvas operation is faster or that the 60-fps target is satisfied. A separate 120-Hz input calibration includes a small-board control; its results must not be compared to the 60-Hz baseline as a speedup.

At very small zoom levels on large boards, labels below roughly eight screen pixels are hidden; selected/standalone text and readable rich text remain visible. Stored text and full-board exports preserve their contents. Camera listening is disabled only during camera movement. Text placement on shapes, arrow attachment, selection, culling, cache invalidation, image tools and exports passed the final functional suites after regressions found during development were repaired. Complex shapes, image-heavy boards, physical devices, concurrent edits on 10,000-object boards and long sessions require further profiling.

## Live comments

Three browser sessions (owner, editor and viewer) exercised six additions and six deletions. All **24 receiving scene-draw observations** completed: mean **165.7 ms**, p95 **194 ms**, maximum **200 ms** from REST-request start to the recipient's canvas draw on the same workstation clock. Server recovery polling was set to 60 seconds, excluding it as the immediate delivery mechanism. An idle eight-second check caused no periodic comment REST request. Viewer write restrictions and reconnect catch-up passed.

The sync service watches committed board comment counters, rechecks recipient authorization and emits a WebSocket invalidation; recipients fetch the current authorized comment list. Deletes and their counters commit in one MongoDB transaction. The feed has bounded change-stream batches, active-room revision tracking and retry/catch-up behavior. A replica-set outage or standalone development database can use the recovery poll, so the subsecond local result is not an outage latency guarantee.

## Safe image cleanup and recovery

See [the retention policy and maintenance commands](image-cleanup.md). Maintenance starts one minute after startup and normally repeats hourly, considering at most twenty candidates per pass with a default thirty-day grace period. Only known abandoned uploads or sufficiently old permanently deleted boards are eligible. Current canvas/checkpoint references, read markers, active editor leases and durable publication pins protect data. Revision fencing, fresh checks and quota release occur transactionally; races and inconsistent accounting retain data or abort deletion.

Publication pins commit with the MongoDB journal **before acknowledgment**. Pins and immutable digest identities are bounded to 10,000 per board; exceeding the limit cannot commit or acknowledge a failing update. A valid teammate's edit is isolated from a batched contributor that exceeds recovery limits. Journal pruning, local undo, Y.Text and IndexedDB recovery semantics were preserved.

The browser recovery suite passed five checks using the automatic timer: it aged a never-published upload forty days in an isolated database, expired the simulated offline editor lease, observed quota reclamation, rejected different bytes under the same ID, placed the original cached image while offline, restored the exact payload once after reconnection and verified a fresh reload. Eight backend tests cover references/history, dry runs, concurrent collectors/uploads, quota accounting and transactional rollback; the coordinator suite covers contributor isolation.

Deleting a published image shape alone does **not** free its payload. Offline replicas and undo history have no expiration, so aggressive collection would risk data loss. Unknown legacy rows, filesystem assets and S3 assets are not automatically removed. The real project database was not cleaned or migrated. Browser storage eviction can still lose an unpublished local-only payload. The 64 MiB default app-wide payload quota was not increased or removed.

## Verification and remaining acceptance

The separate 60-second default-profile collaboration check used three real editors, 200 ordinary shapes and six aggregate native position edits per second, with background account work. All **360 edits / 720 receiving draws** completed with no missing observation or error. Native-input-to-remote-draw latency was **337.8 ms mean, 346.0 ms median, 501.2 ms p95, 803.2 ms p99 and 1,048.5 ms maximum**. Durable journal replay and hard restart recovery passed. This meets the p95-under-one-second gate, but not an every-update-under-one-second guarantee. The prior November 29 short check measured 431.1 ms p95; the current p95 is slower, and these separate-date checks do not isolate the cause.

Application CPU averaged **0.176 cores**, exceeding the **0.08-core budget**. Peak application RSS was **133.9 MiB**, and measured database units averaged **33.7/s**; those gates passed. CPU/RSS include application workers and exclude MongoDB, proxy, browsers and the generator. A short local check does not replace the earlier fifteen-minute trials or establish hosted capacity.

- Automated suite: **137 tests across 17 files passed**, including the provider-email guard, live-comment integration, safe image collection and contributor isolation.
- Typecheck, ESLint, all production builds and client-secret scan passed. The final frontend fixes were rebuilt and checked before the final browser runs.
- Existing end-to-end coverage: **13 production HTTPS browser suites / 124 scenarios passed**, covering account/navigation/invites, admin access, three-person editing, drawing tools, text/labels, transforms, grids, connectors, comments/images, history, clipboard, export and offline/reload workflows.
- Required-verification/password-recovery suite: **12 checks passed**, using isolated mail delivery. Browser compatibility: **6 checks each in Chromium, Firefox and WebKit**.
- Focused additions: OAuth **8**, live comments **4** (24 latency observations), automatic image recovery **5**, secure configuration **5** checks passed. These counts overlap feature coverage; they are not counts of distinct product features.

The JSON also records a separate short default-profile three-user collaboration regression, its durable-replay/restart checks, resource measurements and each acceptance gate. Passing functional checks does not imply that the CPU budget, strict rendering goal, arbitrary real-crowd capacity or public-network performance has passed. No live domain, provider registration, hosting deployment or real cloud load trial was used here. Failed and exploratory runs are retained under `.cache/feature-work` and excluded from final improvement claims.
