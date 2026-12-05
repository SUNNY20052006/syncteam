# Initial implementation status

The original PRD remains the source of requirements. This document distinguishes working functionality from follow-up engineering; no resume performance or coverage figures are assumed.

## Cross-platform CI startup and failover checks — December 5, 2026

The HTTPS fixture accepts LF and CRLF when inserting Caddy's isolated-test settings, so Windows checkout line endings cannot silently retain its default admin endpoint/HTTP redirects. Startup probes now watch their own child processes, report proxy/service log tails on early exit and retain the last readiness error. CI artifacts include fixture service logs and browser result JSON, excluding credential/certificate files. The MongoDB primary-kill test waits for the same client to discover an elected replacement before its post-failover write; acknowledged-state equality and majority/journaled persistence remain enforced.

The container build now includes the compact host workspace manifest before `npm ci` and copies its runtime into the service image. Local startup regression tests are part of the Linux CI job. Both existing Quality jobs, coverage thresholds, dependency audit and container build checks remain enabled. Local fixture/failover validation is recorded in [verification](verification.md); hosted runner results are available through the [Quality workflow](https://github.com/SUNNY20052006/syncteam/actions/workflows/ci.yml). No local Docker daemon or deployment was started.

The WebSocket dependency and lockfile were updated to `ws` 8.23.1, addressing the [automatic-pong memory-exhaustion advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). The fresh full local check passed 137 tests, typecheck, ESLint, all production builds and client-secret scanning; the production dependency audit reported zero known vulnerabilities.

Subsequent runner testing exposed a differential-validation test that relied on random concurrent Yjs conflict winners to trigger malformed-state recovery. Its hostile peer now observes the valid edit before writing the invalid field, making that rejection causally ordered. The test requires all twelve intended reloads among eighty batches and unchanged valid committed state. Production validation/cache limits and coverage thresholds remain unchanged. Artifact upload explicitly includes hidden paths within the selected coverage/results/log directories.

The offline replay browser test now waits for visible IndexedDB save confirmation before refreshing after a delete. Queue-drain checks recognize both singular and plural pending-action text, so one remaining action cannot be mistaken for an empty queue. Reload survival and remote replay assertions remain in place; the eight-check distributed HTTPS follow-up suite passed locally after the correction.

## Simplified homepage navigation — December 5, 2026

The public homepage now offers one Sign in action and one Sign up action. Repeated Create a canvas / Make room for an idea actions and the Take a little look link were removed. The logo and descriptive tagline are static on the homepage. Signed-in visitors have My workspace and invitations. Normal homepage signup opens the dashboard; canvas creation starts inside the workspace, while explicit canvas/invitation deep links keep their existing account-flow destinations.

The canvas illustration, product explanation and feature summaries remain, with adjusted spacing and unused action styles removed. Narrow-screen illustration text fits its sticky note. Production HTTPS browser checks passed across desktop, tablet and phone widths, including signup, workspace navigation, explicit canvas creation, invitations and real collaboration. Typecheck, ESLint, production builds and client-secret scanning passed; see [verification](verification.md).

## Persistent local MongoDB startup — December 5, 2026

The development launcher now uses [explicit persistent replica startup](../scripts/local-mongo.mjs) instead of the test replica-set helper's initialization/reconfiguration sequence. MongoDB starts with `--replSet syncteam-local` on fixed loopback port 27017; command-line settings are verified and application startup waits for a writable primary. Only an uninitialized replica is initiated. Existing configuration is checked and preserved; an occupied port or mismatched saved configuration produces an actionable error. Transient `NoReplicationEnabled` initialization responses are retried within a bounded startup deadline, with failed-start data retained.

The originally reported error did not recur in the first diagnostic run, so its exact trigger is unconfirmed. The focused tests deliberately inject that response and verify recovery and timeout behavior. Persistent transaction/restart, port-collision and configuration-protection tests passed. The normal `scripts/dev.ps1` command, API readiness, frontend forms and Ctrl+C shutdown passed; two additional starts preserved existing account/board counts and the replica configuration version. Database files remain in `.data/mongo`; a pre-diagnostic copy is retained under `.cache/startup-fix`. No data reset or deployment was performed.

## OAuth setup, large canvases, live comments and image retention — December 5, 2026

The [feature update report](feature-updates-report.md) and [measured results](feature-updates-results.json) record this implementation. Google/GitHub flows now have hidden local configuration prompts and [secure operator instructions](oauth-setup.md); the user chose instructions rather than providing real registrations. Mock-provider HTTPS browser flows passed. Live provider consent/sign-in remains unconfigured and untested.

Large-board camera movement updates Konva directly, limits React camera updates, retains valid raster caches and memoizes the minimap. Tiny unreadable labels are omitted at low zoom without changing model/export text. Gesture preparation/completion stalls improved, but the strict 60-fps target remains unmet; the report includes slower pan/startup measurements too. Final hit-testing, selection, arrow, text-on-shape, cache invalidation and small-board culling regressions passed after correction.

Comments use committed MongoDB change streams and authorized WebSocket invalidation, with reconnect refresh and recovery polling. Twenty-four local receiving draws measured 194 ms p95. MongoDB image maintenance has transactional revision fences, durable publication pins, immutable digest recovery and exact quota reclamation. The [retention policy](image-cleanup.md) is conservative: published/read/offline recovery data, unknown legacy rows and filesystem/S3 payloads are retained; the 64 MiB quota remains. No real database cleanup or deployment was performed. Current automated and browser evidence is detailed in [verification](verification.md).

The final short default-profile three-editor check completed 360 edits / 720 receiving draws with no missing updates, 501.2 ms p95 and successful durable replay/restart. Application CPU averaged 0.176 cores, above the 0.08-core gate; public hosting capacity remains unproven.

## Code simplification — November 29, 2026

The [refactor report](refactor-report.md) records shared API error/credential handling, common form controls and model definitions, single-pass geometry/document reads, endpoint lookups, narrower connector render dependencies and dependency-based automatic layout. Net production TypeScript/TSX is 46 lines shorter (15,411 to 15,365); compressed bundle size is effectively unchanged. Seven interleaved operation rounds measured faster layout, SVG export, grouped arrangement and document reads. These are operation timings, not whole-site speedups.

The complete check passed 125 tests, typecheck, lint, all builds and the client-secret scan. All thirteen final HTTPS browser suites passed 124 scenarios; required-verification flows passed twelve checks, and Chromium/Firefox/WebKit passed six checks each. The differential audit passed 7,850 comparisons/validations with byte-identical SVG output. Dense three-user drawing, offline merge, image retrieval after hard restart and durable replay also passed. The short default-profile latency check completed 720/720 receiving draws at 431.1 ms p95; the 0.08-core CPU budget remains unmet. Persistence acknowledgement, journal retention, local undo, Y.Text, IndexedDB recovery, provider credentials and deployment configuration were preserved. No deployment was performed.

## Render and Atlas architecture implementation — November 28, 2026

The selected [Render + Atlas architecture](render-atlas-architecture.md) is implemented locally. A validation worker retains a disposable staged Y.Doc keyed by board, owner epoch, committed sequence, worker generation and batch ID. Only an exact durable commit promotes it. Invalid combined changes fall back to the existing stateless contributor/dependency isolation path; uncertain commits reconcile with MongoDB; crashes and stale replies cannot promote a candidate. Full global/document-size validation and fresh writer/recipient authorization remain enforced. The coordinator document remains at committed state until persistence succeeds.

The worker cache has four entries, a conservative 24 MiB decoded-state estimate, idle eviction and a 300 MiB process-RSS admission guard. Prepared candidates remain pinned until their outcome resolves. Nonessential checkpoints defer during editing, with a 12-minute/1,024-batch bound; fenced transactional journal pruning and security/lease renewal are preserved. The adaptive controller uses a first-message monotonic deadline, 100 ms normal window, 250 ms ceiling and asymmetric pressure hysteresis. It is opt-in (`SYNC_ADAPTIVE_BATCHING=1`): the compact default remains 250 ms until CPU and database acceptance both pass. `SYNC_VALIDATION_CACHE=0` restores stateless validation.

Sustained browser testing exposed interference from bcrypt on the main event loop and forced JWT-expiry reconnects. The compact host now uses one additional password worker with a 32 MiB old-generation heap limit (eight admitted jobs, bcrypt cost 12 unchanged). Fresh same-session, same-account, board-bound one-use tickets renew WebSockets in place before access-token expiry. Expiry still closes an unrenewed socket; revocation, permissions and editor/owner leases remain enforced. This adds no reusable permission cache and does not increase a hosting CPU quota.

The [implementation and measurement report](render-atlas-report.md) records three 15-minute local trials: 32,400 receiving draws with none missing, combined p95 **428.6 ms** and p99 **449.9 ms**. The workload is one board, three real Chromium editors, 200 ordinary shapes and six aggregate native position edits per second, with background password login and a mocked HTTPS-email provider. CPU averaged **0.154–0.160 cores**, above the 0.08-core gate; faster batching therefore remains opt-in. Hosted performance, provider throttling, cold starts and the historical heavy-load target remain separate gates. No deployment has been performed. See the [verification record](verification.md) for functional results and limitations.

## Free-tier deployment profile — November 27, 2026

The [free-tier assessment and deployment guide](free-tier-deployment.md) documents the implemented `apps/host` entry point and current provider limits. It serves React, Express and WebSockets on one origin with a shared bounded MongoDB pool, one bounded validation worker, optional Redis, a 250 ms batching window and an advertised one-message browser in-flight limit. Browser edits made while waiting for durable acknowledgement merge into the next message. Final document validation is repeated only if reference repairs changed the validated candidate. The original separate API/sync entry points remain available.

MongoDB image storage now supports immutable IDs, idempotent uploads and a transactional 64 MiB payload quota, allowing an ephemeral application filesystem. Existing filesystem/S3 assets require deliberate migration when switching stores. HTTPS transactional email supports Brevo while retaining SMTP and required verification. Public compact-host metrics require a bearer token; frontend deep links and cached static assets share the API origin. The Render Blueprint provisions one free web service and requires external database and sender credentials.

The compact-host account retest found a timing race in code resend: completing the HTTP request could erase a code already entered by the user. Clearing the old code at request start preserves entry during a slow response; the browser regression deliberately reproduces that response ordering.

Local peak application RSS fell from 512.5 MiB across the four-process fixture to 188.2 MiB in the matching compact 500-object test. At 200 objects the compact host used 175.3 MiB peak and averaged 0.075 CPU cores during three minutes of six aggregate edits/second from three editors. The 500-object workload averaged 0.119 cores, leaving insufficient headroom on a nominal 0.1-CPU free instance. These are local sizing results, not cloud capacity guarantees. A separate short light-load browser trial measured 340 ms mean, 566 ms p95 and 633 ms p99 remote scene-draw latency. The historical heavy-load acceptance and large-board rendering gates remain unmet. No hosting account, public deployment, Atlas measurement or live HTTPS-email delivery was used for this assessment.

## Code entry and automatic sign-in follow-up

Signup and unverified password sign-in open a dedicated code form and automatically establish a session after correct confirmation. A restricted ten-minute HttpOnly pending-login cookie binds the original password check to the browser, account and credential version. Opening the email in another browser, or after that cookie expires, requires the account password with the code. `/resend-verification` uses the same form. Forgot password now sends its own ten-minute six-digit code and opens a code/new-password form; successful recovery proves inbox ownership, changes the password, revokes old sessions and signs in. New messages include direct code-page links.

The [current email flow report](email-verification.md) supersedes the earlier verification-only behavior below. Release builds version their service-worker shell from the built HTML and refresh authentication screens on controller changes; active canvases retain their editing session. The originally reported missing screen was not observed in its old running state, so stale UI is a possibility rather than a confirmed cause.

## Required email-code verification — November 16, 2026

The [email verification report](email-verification.md) describes the mandatory six-digit code flow, ten-minute expiry, one-time proofs, shared resend/attempt limits, encrypted durable email relay, and API/WebSocket session gates. Signup and correct-password login for an unverified account return a pending verification screen without a session; password recovery cannot bypass this requirement. Reloading or navigating directly to home/dashboard/canvas preserves the pending gate. Verified users continue through password sign-in to their original destination.

The chosen Gmail sender is configured only in the private environment file. Live SMTP authentication and provider acceptance of a delivery-test message passed, and the recipient confirmed inbox arrival. The local hidden-prompt setup script supports changing the Gmail sender later. Production requires configured mail when verification is enabled, which is now the default. OAuth remains deferred/unconfigured and no public deployment is available. Earlier dated provider limitations below describe their original runs.

## Remaining-feature pass — November 15, 2026

The [current feature and verification report](remaining-work-report.md) covers OAuth, verification/recovery, cross-tab system clipboard, alignment/distribution, whole-board PNG, Y.Text range formatting, offline image/comment replay, append-based pen streaming, validation workers and server-derived incremental validation. Fresh database authorization is coalesced without a reusable permission cache. Private Grafana/Alertmanager provisioning, a manual release workflow and backend coverage gates are included. Provider credentials and public deployment remain unconfigured.

A real one-hour browser run completed 5,000 offline edits, repeated offline reloads and three-client convergence. The report records measurements and distinguishes tested local production paths from unavailable public infrastructure.

Three new latency trials per load measured mean remote scene-draw latency of **119 ms light, 178 ms moderate and 533 ms heavy**, with zero missing timed observations. Moderate/heavy means were lower than the same-day baseline; light was essentially unchanged. Heavy p95 was **1,565 ms**, and one heavy trial exceeded the 700 ms mean budget, so the redesign's acceptance gate remains unmet. Large-board camera caching and wheel accumulation repairs are implemented; strict 60-fps and large-board zoom goals also remain incomplete.

The November 12 [redesign implementation and latency report](redesign-report.md) records the initial rollout of the [sync architecture redesign](sync-architecture-redesign.md). Canvases now have one fenced MongoDB-backed coordinator, private owner routing, bounded durable batches with original-message ACKs, fair scheduling, and independent presence delivery. The browser caches unchanged presentation objects and avoids unnecessary rectangle shadows. Ownership also gates compaction, alternative writers and restored transport state. No ACK precedes the durable journal commit.

The November 12 comparisons showed lower edit-to-remote-draw latency without establishing the heavy-load acceptance gate. The November 15 report records the follow-up measurements. Global document validation and fresh MongoDB writer/recipient authorization remain enabled; dirty-object property validation and CPU workers are now implemented. Ordered authorization barriers and reusable permission caching remain later gates. The four-editor limit remains; no 100-editor capacity claim is made. Sustained acceptance and a separately provisioned backend experiment remain outstanding.

The November 11 [production hardening report](production-readiness.md) supersedes the earlier deployment and distributed-systems limitations below. It describes transactional journal writes and compaction, shared editor leases and rate limits, session revocation, HTTPS deployment, persistent image storage, encrypted backups, and the production-path test fixture. The public domain and hosting provider remain configuration placeholders.

The earlier [three-person latency report](three-user-latency.md) is the preserved pre-redesign baseline. Light load averaged about 0.82 seconds and moderate load 3.63 seconds. Heavy load missed 16 of 36 receiving-browser render deadlines of 20 seconds. Moderate and heavy background clients also received STALE_REVISION errors and disconnected. The newer report compares the redesign with that baseline without rewriting or discarding those failures. Passing isolated functional tests does not establish production performance.

## P2 features

- **Share canvas → Copy guest link** lets an owner invite accountless viewers. Guests enter a display name and can view live changes on the invited board. A link expires after seven days or 20 joins. A guest session lasts up to 24 hours, bounded by the link expiry. Reload restores the guest session in the same browser.
- **New workspace** groups boards on the dashboard. Owners can move boards between their workspaces and Personal canvases. Teammates see workspace names for boards they can already access. **Recently opened** records actual visits and orders them by recency within the signed-in browser.
- **Canvas minimap** shows board and viewport bounds and supports click, drag, and keyboard navigation. **Follow teammate** mirrors another live participant’s pan and zoom until you stop following or move your own view.
- **Highlighter** (`M`) and **Laser pointer** (`K`) briefly appear on connected teammates’ canvases. Their marks expire within seconds and stay out of the saved board and exports. Connected teammates also get a brief outline on up to 100 surviving objects changed by a reconnecting user, after the server journals the update.
- Select two or more shapes and choose **Auto-layout selected** to arrange them in layers. Existing attached arrows and lines determine the order. The layout syncs as one undoable edit.
- **Pin comment** (`N`) places a note at a world position. Editors can post, viewers can read, and the author or owner can delete. Pins are stored separately from the canvas document and refresh about every 2.5 seconds while connected. Offline posts/deletes persist in a per-user IndexedDB outbox and replay idempotently.
- The **Export canvas** menu is available on phone widths. **PDF · entire canvas** fits the board onto one raster page. **JSON · local backup** includes canvas objects and available images. **Import JSON backup** appends objects with fresh IDs and remaps groups and attachments in one undoable action. Import restores canvas objects and images. Board membership, comments, history, and unresolved conflict alternatives are separate.

## Board thumbnails, canvas images, and routed edges

- Dashboard cards lazily render previews from the most recently journaled board content, including canvas images. The preview endpoint requires board membership. The API and sync server use the same checkpoint and retained-log replay code.
- Use **Image** (`I`) to choose a PNG, JPEG, or WebP file, then click or tap the canvas to place it. The browser converts the upload to a bounded PNG. Image files are stored in `.data/canvas-assets/<board-id>` and the canvas document carries only the asset reference. Editors can move and resize images. Same-board duplicates reuse the asset, while cross-board paste uploads a copy for the destination board. SVG and JSON embed available images.
- Previously loaded images remain available offline from the browser's local image cache. New uploads and cross-board copies queue in the per-user outbox and publish on reconnect. Browser storage limits and clearing site data affect local recovery.
- **Routing** in the style panel offers Straight, Elbow, and Curved for new arrows and lines. It also edits the selected edge’s route. Rendering, previews, bounds, and SVG use the same geometry.
- On reconnect, a new edge whose target was deleted retains its fallback position, route, and any surviving attachment. The sync server checks deletion history, clears stale references, and journals the repair before acknowledging the incoming edit. Missing targets without a known deletion are preserved for later updates.

## Canvas grid and connection tools

- The style toolkit has independent **Show grid** and **Snap to grid** controls. The visible grid is aligned to the canvas origin, with 20 canvas units per cell at any zoom.
- Grid snap rounds both corners of new shapes, the dragged object’s origin, the moving sides of a single unrotated shape on resize, and unattached line and arrow endpoints. Group moves keep relative offsets. Grid snap takes priority over smart alignment during moves. Attached endpoints still follow the shapes they connect to.
- **Arrow** and **Line** are the drawing tools for new shape connections. The former **Connect two nodes** tool and its keyboard shortcut were removed. Saved routed connectors and flowchart-template connectors remain editable and exportable.

## Canvas polish and first P1 features

- New standalone text is centered horizontally and vertically in its selectable box, including while typing. Clicking a shape centers the independent text box over that shape. Clicking empty space centers the box on the pointer. Explicit text alignment is still available, and existing saved horizontal alignment is preserved.
- The flowchart picker closes after a choice or when returning to the canvas. The toolbar and style toolkit hide while an object is dragged or resized and return at the end of the gesture.
- **Group selected** and **Ungroup selected** persist membership in the shared board. A group is selected and moved as a unit. Undo is local, and duplication and same-tab copy/paste assign fresh group IDs to copies.
- Enable **Smart alignment guides** in the style toolkit to snap moving selections to the edges and centers of nearby visible objects. Guides show during dragging and clear at the end. This option starts off, independently of grid snap.
- Teammates see a distinct **is editing** outline and name while a text field is open. The indicator clears when editing ends and is delivered as ephemeral presence.
- **Version history** previews automatic checkpoints. A synced editor can confirm a restore, which replaces the board’s objects and order in a locally undoable edit that follows the normal durable sync path. Viewers can preview checkpoints. Restores cover the visible canvas objects and formatting, including groups, and do not reinstate historical unresolved conflict alternatives.

Account features and a real one-hour offline test were added in the November 15 pass. Live provider configuration remains; see the current report.

## Admin dashboard

- On the local launcher, `.data/admin-owner-credentials.json` supplies the one-time setup code and initial password. Open `/admin/setup` in a persistent browser profile to approve it, then sign in at `/admin` with username `owner`. The launcher passes the setup-code hash to the API. MongoDB stores the password, approval, session and invitation secrets as hashes.
- Admin approval uses a separate HttpOnly browser cookie and a server-side account binding. Sessions expire after eight hours. Signing out clears the session and preserves browser approval. A fresh profile, incognito window, or different hostname requires its own approval. Losing the original profile’s site data requires a local operator reset for the owner.
- Only the owner can issue admin invitations. The one-time email link expires in 24 hours and enrolls the recipient as a read-only admin under their email and chosen password. Configured SMTP sends the message. Without SMTP, the owner can open a prefilled message in their mail app. Use a configured, reachable HTTPS `WEB_ORIGIN` for invitations to people on other devices. Localhost links work on the computer hosting SyncTeam.
- The three dashboard totals count distinct signed-in SyncTeam users, distinct users on at least one connected canvas, and distinct users sharing at least one canvas with another connected user. Multiple tabs, devices and boards do not double-count an account. The dashboard polls every five seconds. Browser and canvas leases expire after one minute, and a normal canvas disconnect removes its lease immediately.

## Canvas toolbox, text placement, and attached edges

- Toolbar and flowchart-library icons depict their canvas geometry. Start / end shows a capsule, Input / output shows a parallelogram, and Line and Arrow use different icons. Line (`L`) and Arrow (`A`) are available directly on the toolbar.
- The Text tool opens a focused editor, including over another object. It creates an independent text object above the existing shape. In Select mode, double-clicking a shape edits the shape’s own label.
- Drag either Line or Arrow between shapes to attach its endpoints. The preview marks snapped anchors, and attached endpoints follow their shapes as they move, resize, or rotate. A loose endpoint can stay in empty space. Select an attached edge and drag either endpoint to extend, detach, or reattach it. Deleting a connected shape locally leaves the endpoint at its last position and undo restores the attachment.
- Attached lines and arrows use the shared edge fields and geometry for sync, fit, and SVG export. Existing connectors retain straight, elbow, and curved routing.

## P0 product gaps — November 7, 2026

- Touch pinch zoom preserves the world point under the moving midpoint and uses the existing 10–400% zoom limits. Standalone arrows are in **Flowchart shapes → Arrow** and use the same signed-endpoint transforms as lines. Shape bounds now control viewport rendering for lines, arrows, connectors and selected objects as well as other shapes.
- **Share canvas** exposes the current editor/viewer role for each member and lets owners change it. The sync service rechecks access on writes and during its 15-second maintenance cycle. A changed role reconnects under the new permissions; promotion still requires an available editor slot.
- Addressed invitations keep their in-app flow and optionally send an SMTP email when both `SMTP_URL` and `INVITE_FROM` are configured. Delivery rejection leaves the invitation usable and can be retried by inviting the same address again.
- Supported concurrent scalar edits are preserved as alternatives in Yjs. **Review conflicts** lets an editor choose the shared result. Canvas rendering still uses one value at a time; text content continues using Y.Text and edits to different fields still merge. The conflict choices are included in JSON backups and tracked in local undo. Existing documents do not require migration, but clients must use the updated editor to record alternatives.
- Small screens now show sync status, pending edits, and presence avatars. Previously opened boards can reopen from local data after network errors, timeouts, throttled requests, or 5xx API responses even when the browser reports online. Explicit authentication/access denials do not restore cached edit permissions.

See the [P0 feature report](p0-report.md) for the user workflow, test evidence, and remaining limits. These changes do not complete the P1/P2 backlog or the PRD's performance targets.

## Canvas geometry, labels, export, and fit repairs — November 6, 2026

- Lines now use a draggable local-coordinate node. Resize/rotation writes actual world endpoints to the shared document, including negative, horizontal, and vertical lines. Undo/redo, other clients, and reload receive the saved geometry.
- Pen resize scales the point array as well as its bounds; stroke thickness stays independent of the temporary resize scale.
- Connector labels use their stored bold/italic/alignment and the same label configuration as the exporter. Editing opens at the current connected label position rather than stale saved coordinates.
- SVG uses shared specialized-shape paths, actual connector Beziers/arrowheads, smoothed pen paths, per-drawing opacity, shadows, colors, and the canvas's measured text wrapping/alignment. Browser font metrics convert the canvas middle baseline to SVG's alphabetic baseline.
- Shared bounds account for signed endpoints, rotations, attached nodes, curve control hulls, pen geometry, and stroke width. Fit-to-content, marquee selection, and remote selection outlines use these bounds. Fit reserves room for the toolbar/properties panel and phone controls.

The requested five bug groups are repaired. See [canvas audit](canvas-feature-audit.md) and [verification](verification.md) for the current checks and remaining unimplemented features. Persistence acknowledgement, journal retention, local undo origins, and Y.Text editing were preserved; no dependencies were added.

## Three-user collaboration verification — November 6, 2026

Live collaboration now has a direct three-account browser verification record, beyond the previous two-user workflow. All three editors concurrently drew, moved objects, changed colors, edited fields on the same shape, and inserted characters into the same Y.Text label. Presence/cursors/selections, an offline participant's reload and reconnect while two others kept editing, and identical twelve-object state after all three reloaded passed. All ten scenarios passed on the built single-node app with real workspace MongoDB; application code was not changed for this check. The targeted six backend sync integration tests also passed.

This establishes the exercised local three-user workflows, not a measured latency target or a distributed/Internet deployment guarantee. See [verification details](verification.md) and the [raw three-user report](three-user-verification.json). The five canvas-tool bug groups from that checkpoint have since been repaired above; the broader production-readiness gaps remain.

## Canvas color update and feature audit — November 6, 2026

Shape/sticky fills, custom colors, independent text/label colors, and pen/line/connector colors now address the visible color channel. Sticky creation honors a chosen fill. Selecting a drawing tool clears the old selection before choosing its defaults. Phone users can open a scrolling properties panel using Style. Colors were checked in real two-user, reload, offline/reconnect, undo/redo, and viewer workflows.

That initial color-only audit found line drag/resize, pen resize, connector-label formatting, SVG fidelity, and backward-line fit bugs. Those five groups are repaired in the follow-up above. The [canvas feature audit](canvas-feature-audit.md) retains the missing-feature inventory; the phase status below does not imply completion of every PRD feature.

## Homepage and invitations

- `/` opens a public homepage with an illustrated canvas preview and a short explanation of the product. Its top-right actions are Sign in and Sign up, or My workspace and invitations for signed-in visitors. `/dashboard` is the signed-in workspace and the place to create a canvas. Explicit create-canvas and invite-link destinations survive the account flow; external return destinations are rejected.
- Email invitations are pending records, rather than immediate membership grants. Recipients see a top-right Invitations menu on the homepage, dashboard, and canvas, with an automatic count badge and popup. Accept opens the invited canvas; decline leaves access unchanged. Owners can see and cancel pending invitations in Share canvas.
- An invitation sent before signup is delivered when the recipient registers with the matching email. Invite access is recipient-bound, expires after seven days, and cannot be used to change an existing member's role or recover revoked access. Repeated sends do not create duplicate pending records.
- In-app notification delivery polls REST every five seconds and refreshes on focus/reconnect. SMTP email is optional as described above; push notifications are not implemented. Secret share links remain a separate join-by-link flow; an unaddressed link cannot notify a recipient before they open it.

| PRD area                                                          | Current status                                                                                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 0: monorepo, TypeScript, dependencies, CI, Docker skeleton  | Implemented; native builds run; Docker/CI not executed on this machine                                                                                        |
| Phase 1: authentication, boards, membership, invites              | Account, board, invitations, roles, guest links, OAuth, verification and recovery are implemented. Live identity/mail provider setup remains.                 |
| Phase 2: Konva canvas, core tools, Yjs model                      | Implemented; desktop/mobile browser workflow checked; see editor limits below                                                                                 |
| Phase 3: authenticated sync, presence, persistence, offline queue | Verified across two sync nodes, including Redis interruption, worker restart, multi-user browser editing, offline merge, and durable reload                   |
| Phase 4: flowchart library, anchors, text labels, local undo      | Implemented; geometry, detachment, and undo tested                                                                                                            |
| Phase 5: distributed hardening, compaction, history restore       | Transactional editor leases, fenced checkpoint compaction, journal catch-up, and editor-initiated restore are implemented. Deployment validation remains.     |
| Phase 6: quality, metrics, benchmarks                             | Tests, HTTPS regression, backend coverage, workload harnesses and private Prometheus/Grafana/Alertmanager are implemented. Capacity acceptance remains gated. |
| Phase 7: public deployment and demonstration                      | Hardened deployment templates and native HTTPS validation implemented. Public deployment and Linux container execution remain unverified.                     |

## Editor limits

- Pinch and wheel/trackpad zoom, pan, space-drag, and hand-tool pan work. Zoom is bounded to 10–400%. Smart alignment guides can be enabled in Style.
- Text formatting supports Y.Text character ranges for size/color/bold/italic, including labels. Alignment is per label. The editing textarea remains plain; the rendered canvas and formatting preview show inline styles.
- Multi-select move, resize, rotate, group/ungroup and alignment/distribution work in the editor. Line endpoints and pen points persist after transforms. Native clipboard events support objects across tabs/boards and external text/images; the internal fallback is partitioned per user.
- Pen strokes use appended Y.Array point deltas and Ramer–Douglas–Peucker simplification on commit. Legacy plain point arrays remain readable; deploy updated sync validators before updated clients.
- SVG exports shared shape and curve geometry and canvas-measured text with opacity and styling. Exact font rasterization can vary between SVG viewers and installed fonts. PNG offers viewport and bounded whole-board export. SVG and PDF export the whole board.
- Development canvas assets use the workspace file store. Production supports a persistent shared filesystem or a private S3 bucket. Legacy JSON backups without embedded images require the referenced asset to already exist on the destination board.

## Backend limits and next priorities

1. Validate the selected public domain, hosting network, ACME certificates, email delivery, cloud storage policy, and external alert routing when providers are chosen.
2. Execute the Linux Compose deployment on a host with correctly scoped Docker daemon and image storage. The current local tests use native Nginx and production application processes.
3. Use the workload parameters and measured results in verification when assessing capacity. A local TLS workload does not establish Internet latency, host-failure availability, or arbitrary board sizes.
4. Keep growing malformed-CRDT and resource-exhaustion coverage. The current limits include document, frame, catch-up assembly, queued-message, and node connection budgets.
5. Continue backend branch/fault coverage and physical-device rendering measurements. Maintain routine backup restoration and failure-injection checks for the deployed environment.

See `docs/verification.md` for the checks actually completed in this workspace.
