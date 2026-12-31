# Initial implementation status

## CI dependency and browser regression fixes

The dependency lockfile picks up patched versions of `ws`, `js-yaml`, `minimatch` and `@isaacs/nonrecursive-glob-match`. The sync workspace requires `ws` 8.23.4 or later within major version 8.

The round-results browser suite restarts its compact fixture host between the game and sticker scenarios. The fixture keeps the same database and room limit, and the sticker scenarios begin with an empty room cache.

## CPU headroom follow-up for live drawing

The opt-in ink profile sends the first available point immediately, groups closely spaced points, and journals active ordinary strokes at intervals of up to 1.5 seconds or immediately on release. The local Yjs document and IndexedDB are still updated as input arrives. Timed Pass the Doodle turns retain the shorter save cadence. Coalesced browser pointer samples are included in the stroke. The save status still requires a journal acknowledgement.

Completed drag and resize gestures are queued in order through the preview relay and browser paint, independently of coalesced intermediate motion. Authority changes clear pending previews. The shared journal scheduler halves save dispatch under sustained CPU pressure, with priority for a room close to a turn deadline. Reaction writes combine the existing transaction fences with their authority reads. Compact startup limits V8 young-generation memory to reduce transient allocation during large board admission.

The compact preview profile collects the first drag pose for up to 28 ms so a short gesture can send its final pose alone. Cursor and selection updates use an independent eight-Hz cadence. Playful metadata requests share one in-flight read per board and retain a follow-up for notifications that arrive during the read. Committed deletion already invalidates reaction metadata, and socket reconnects refresh that metadata. Game action responses return after the durable transaction, while preview permission remains fenced until the existing barrier releases.

## Opt-in live ink and shared save scheduling

The [collaboration design](free-tier-collaboration-design.md) now has an opt-in implementation. Negotiated clients send bounded, ordered stroke segments through the existing WebSocket. The service checks the current owner lease, participant access and game permissions before relay. A short bounded buffer holds new stroke segments during an authority refresh, and an expired or denied stream falls back to Yjs delivery. Private drawings retain their separate path. The browser draws disposable ink through the same brush rendering as the saved document and reconciles it against committed geometry.

The compact coordinator shares grants for durable batches across active rooms. Client updates still merge through Yjs, and acknowledgements follow the existing journal transaction. The ink profile allows a 15-second board owner lease and six-second preview authority lease, with periodic renewal and the original fences. Longer lease expiry can delay recovery after an ungraceful process stop. The Render example keeps the switches disabled pending qualification.

The [local performance report](free-tier-collaboration-results.md) records measured latency, CPU, memory, delivery failures and regressions. The ordinary and busy drag runs did not meet the release gates, and the four-room trial reached the coordinator's memory admission threshold before workload generation.

## Compact host CPU budget — December 30, 2026

The compact runtime now uses a smaller V8 background pool and single-threaded GC, primes its bounded validator during document catch-up, and keeps active-room validation state warm without bypassing memory-pressure or idle eviction. Incremental checks visit changed objects and scalar choices directly; full structural/count/encoded-size limits remain. Journal ACKs still follow durable MongoDB commits; validator promotion overlaps fresh fanout authorization while the next prepare remains fenced.

Private saves are single-flight, game reads preserve invalidations arriving during an existing request, and slow turn handoffs reserve a larger adaptive flush margin. Compact reaction writes reuse a committed coordinator revision and still fence the database sequence and live permissions transactionally. Missing or fenced local state uses the original full-read path. Local undo, Y.Text, IndexedDB recovery, authoritative deadlines and journal retention are unchanged.

The [CPU-limit report](free-tier-cpu.md) and [machine-readable results](free-tier-cpu-results.json) record a genuine Windows Job CPU cap, calibrated conservatively below the requested 0.1 cores. Current normal drawing uses about 0.079 cores uncapped; capped ordinary/Draw Together/Pass ink P95 is about 803/877/1,185 ms. All measured normal-run ink and ACKs arrived. Busy drag/reaction demand remains about 0.111 cores and fails strict intermediate-render acceptance when capped. A denser input generator did not sustain its requested cadence and is not presented as a qualified 20-Hz result. No push or deployment is part of this change.

## Release review — December 29, 2026

Completed a local compiled HTTPS regression review of the unpushed architecture and Playful Canvas changes. The dashboard sidebar navigation now shrinks and scrolls on short screens so the account control remains reachable. Five legacy browser drivers were adjusted to current slider, region-erasing, accessible routing controls and brush-picker behavior; their feature assertions remain. All 17 legacy suites and 14 additional architecture/feature suites passed across the recorded runs, with a fresh eight-check pass in each of Chromium, Firefox and WebKit after the repair.

Source checks, 212 tests, coverage gates, builds, 13 deployment checks, secret scanning and both dependency audits passed. The current distributed 400-socket burst measured 1,441.5 ms durable ACK P95, despite successful convergence. Previous three-user local drawing measurements remain subsecond but fail the configured CPU and intermediate committed-render completeness gates. No hosting flags, live deployment or GitHub state were changed. The [release report](release-review.md) records the scope, fixes, final validation and unresolved capacity/provider/container limits; do not treat this functional review as a blanket production approval.

## Pass the Doodle handoff — December 29, 2026

The [handoff report](doodle-handoff.md) supersedes the earlier assertion that normal turn/result tests fully verified live doodle play. Holding a native stroke through the deadline reproduced a server rejection followed by a client that permanently stopped reconnecting and receiving later work. Input now seals against an absolute local deadline with a measured 250–1,000 ms save budget; gesture handlers stop on permission loss, and explicit handoff actions flush the caller's pending edits. The server cutoff and journal-before-ACK are unchanged.

A rejected turn update now retains a local copy and replaces the blocked editor session with a fresh authoritative session, without reloading the page or replaying rejected Yjs clocks. Ordinary local undo, remote origins, character-level text and IndexedDB recovery remain intact; the exceptional recovery resets that session's undo history and retains a downloadable drawing copy. Empty initial synchronization avoids a pointless empty write. See [verification and latency](doodle-handoff-results.json) for current measurements and their limits. This pass does not deploy or alter live flags.

Clients now fall back to one in-flight update when a development/legacy server advertises no limit, matching the compact host's existing setting. The final focused run exercises that path. Validation passed 59 relevant tests in four files, 31 browser groups, 13 deployment checks, typecheck, lint, builds and client-secret scanning. Fresh-ink P95 was 569.7 ms with no misses. The two simultaneous-editor profiles measured 437.1 ms visible P95 by default and 50.7 ms with optimized previews; strict committed-render completeness and CPU gates remain failed. The [detailed report](doodle-handoff.md) retains the observations, calibration failures and capacity limits.

## Playable multiplayer games — December 29, 2026

Game links now admit eligible editors to the session, rather than granting only canvas membership. Secret Reveal and Draw Together also accept players after starting while time remains. Their round bar offers an explicit join path for ordinary canvas visitors and distinguishes viewers from players. A participant change now initializes the joining player's private tools and closes the lobby only once they can draw. Existing viewer permissions are preserved.

Pass the Doodle adds a validated 1–10 **turns per player** setting. The UI defaults to three; older/API sessions without a value retain one. The server rotates by the global turn modulo the joined player count and ends after player count multiplied by configured turns, for timer expiry, pass and skip alike. The roster stays fixed during a running doodle. Waiting players remain locked by both durable validation and previews, and the active player's tools become available on each handoff.

The shared package contains 120 original funny drawing prompts. New lobbies use a random prompt, all joined editors may choose or shuffle it before starting, and new Draw Together rounds avoid immediately repeating the previous prompt. The chosen prompt stays fixed while drawing and is included in the frozen result. Existing per-user private documents, result snapshots and journal-before-ACK behavior are retained.

The [playability report](playable-games.md) and [validation record](playable-games-verification.json) supersede earlier playability claims. The new browser suite uses real invitation links, simultaneous private input, three shared drawers and nine real ten-second doodle turns. This is local validation, without deployment or a new latency/capacity benchmark.

Final checks passed **212 automated tests in 22 files**, **13 deployment-configuration checks**, typecheck, lint, builds and client-secret scanning. Coverage passed with **86.92% lines, 84.40% statements, 84.53% functions and 76.50% branches**. All **34 browser groups** passed, without page errors. The five browser-fixture ports were clear after teardown.

## Saved round results and library editing — December 29, 2026

Every supported completion path now saves an immutable round result: host End, shared timer expiry, secret reveal and the final passed or skipped doodle turn. The game transition and snapshot commit in one MongoDB transaction, using the same snapshot read as the shared journal. The host's End action waits for pending shared saves or flushes the host's private draft. It cannot include another device's unsent work. Existing journal-before-ACK, local undo and recovery behavior remain intact.

Results open over the existing canvas, with Back returning to Canvas games. Its right-hand history rail loads paginated metadata and visible thumbnails. Private results require membership in the original round; shared results require canvas membership. Saved result images are retained independently of later canvas edits. Previously saved secret reveals remain accessible; rounds without a stored artifact cannot be recovered retrospectively. Running and paused rounds use a yellow **Playing** header button.

Sticker artwork still inserts once. **Edit sticker** opens the library asset in the real editor and **Done editing** returns to the drawer after saving. Sharing has a separate link panel and signed-in-user permission button. Imported copies have independent ownership. Reactions use an anchored popup with one-second introductory artwork animations; saved canvas badges retain their compact layout. The toolbar is labelled **Eraser** with an eraser glyph, while its adjustable square canvas cursor and region cuts are unchanged.

See the [behavior and screenshot report](round-results.md) and [validation record](round-results-verification.json). The latest validation section in [verification.md](verification.md) supersedes the historical counts below. This pass is local; it adds no hosted deployment, external email delivery test, latency benchmark or capacity claim.

## Sticker, round and editor refinement — December 28, 2026

This pass replaces whole-object erasing with square region cuts; adds compact sticker tiles, add/import popovers and viewport-centered insertion; renders real minimap artwork; separates sidebar invitations; and makes Enter finish text while Shift+Enter inserts a newline. Completed rounds fold into Play and release the canvas. Private rounds now use the shared object renderer for non-image drawing tools, with independently remapped result references. Turn permissions, private recovery and durable journal acknowledgements are preserved.

The [behavior and limitations report](editor-polish.md) and [machine-readable verification](editor-polish-results.json) describe the current pass. Older pen-only private-surface and whole-object eraser descriptions below are historical. No deployment, new latency/capacity benchmark or external email test is part of this change.

Current validation passed **204 tests in 22 files**, **13 deployment-configuration checks**, typecheck, lint, builds and client-secret scanning. Coverage passed the existing gates: **86.13% lines, 83.61% statements and 83.72% functions** (75.48% branches; no branch gate was introduced). Browser validation passed **23 groups**: 11 editor regressions, six real-timer three-user game reviews and six focused refinement checks. Native pixel checks verified surviving and erased pixels in Konva and SVG. Private minimap rendering remained local. Test fixtures stopped. No hosted deployment or new latency measurement was performed.

## Direct game canvas flow — December 28, 2026

Current validation passed **70 focused tests in five files**, typecheck, lint, builds and client-secret scanning. The browser suite passed **11 editor regression groups** and **six game-flow groups**, including private main-canvas colour/thickness, undo/redo/erase, keyboard shortcuts, first-stroke placement, nested Back navigation, ten screenshots and real timed results. Two injected policy races prove that allowed work is revalidated before ACK and a revoked turn is never saved. All test fixtures stopped. See [machine-readable results](game-regression-results.json).

The follow-up replaces the private modal drawing pad with the main round surface. Games now have distinct original SVG doodles beside their names. The lobby uses an italic prompt, Back, a larger Start round action and invitation/sharing actions; End round is absent before starting. Other games and individual setup forms have working nested Back navigation. Start and Resume close the options dialog, select the appropriate drawing tool and fit the round for all players. The yellow prompt has a dropdown arrow that opens game options. Find round and Go to round area controls are removed.

Secret drawings still use a separate private Y.Doc and scoped IndexedDB/REST autosave, now positioned in the main centred round. Brush style, ink colour, thickness and opacity come from the existing toolkit. Private select/move, object erase and undo/redo act on that isolated document; shared parent edits, exports and unsupported tools are blocked during private drawing. Strokes normalize their bounds once on release and retain appended Y.Array points. Done still cannot bypass the deadline. Results and their membership rules are unchanged. No private drawing bytes are sent through the shared canvas socket.

The empty-canvas message is suppressed whenever a game exists, removing its clickable sticky-note action from the first stroke's path. Regular canvas tools now have distinct cached SVG cursors that match their purpose, with a native hand cursor for pan. A policy change between authorization and MongoDB commit now retries the queued update at most four times with fresh authorization and validation; this avoids unnecessary recovery during rapid Start/Pause/Resume while retaining turn, ownership and journal fences. No update is acknowledged before its successful durable commit. No authentication, hosting or deployment settings changed. See [the workflow report](game-workflows.md) for current screenshots and validation; prior UI descriptions below are historical.

## Three-game workflow refinement — December 28, 2026

Validation passed **195 tests in 21 files**, 13 deployment-configuration checks, typecheck, lint, builds and client-secret scanning. The broader four-context browser regression passed **11 groups**; the final three-user game review passed **five groups**, including real timed turns, private comparison layout, nonparticipant privacy and eight screenshots. The narrow-screen reaction/sticker buttons stayed within the viewport. Fixture servers were stopped. [Machine-readable validation](game-regression-results.json) records both browser reports.

The owner's follow-up supersedes the original six-card catalogue. Games is now an anchored dashboard sidebar popover, with Secret Reveal, Draw Together and Pass the Doodle only. There is no separate Games page. Legacy game destinations open the dashboard popover. Remix and its endpoint were removed; existing artwork and historical credit records remain readable. Reactions and stickers are independent canvas-header actions beside history, download and Share. Main pen selection offers styles only, with colour/thickness in the toolkit.

Secret Reveal now waits for the real deadline even when every participant marks Done. The next authorized session read atomically creates exactly one saved, host-owned result, shared with the players. Browser deadline checks open the comparison automatically, with participant names above side-by-side drawings. Concurrent expiry reads recheck phase within the transaction. Private drafts remain isolated and save during long strokes as well as on pointer release.

Pass the Doodle grants whole-canvas editing only to the active player, locks everyone while paused, advances on timer expiry, and restores ordinary editing on completion. Both durable validation and provisional previews enforce this rule. Explicit status identifies the drawing player, watching players, expiry handoff and pause. Draw Together keeps its shared prompt and simultaneous drawing. The camera fits and centres the dashed round area on opening, phase/turn changes, new rounds and resize without moving existing artwork.

See the [workflow review and screenshots](game-workflows.md). Local fixture review uses three isolated signed-in browsers, real timers and native pointer strokes. This UX pass makes no new latency or free-tier capacity claim; the earlier measurements below precede these refinements. No deployment or GitHub push was performed.

## Playful Canvas and architecture integration — December 28, 2026

The architecture source for this pass is this document, as confirmed by the owner, together with the preserved `SyncTeam-Playful-Canvas-Feature-Brief.docx`. The working tree already contained the December 27 three-writer scheduler, ordered socket coalescing, transactional owner renewal, smaller authorization reads and reduced browser background traffic described below. This pass preserves those mechanisms and extends the same durable pipeline for the new features. It does not replace them with an independent game server or acknowledge provisional drawing as saved.

Implemented features are Remix with owner consent and source credit; personal, optionally shared editable stickers; object-anchored grouped reactions; private Secret Reveal rounds; simultaneous timed Draw Together rounds; and server-enforced Pass the Doodle turns. Normal, chalk, neon, rainbow and pixel pens use shared deterministic geometry for rendering and export. Games has six feature cards, authenticated session destinations and canvas panels. The canvas places Play and reaction controls beside presence. See [feature behavior, endpoints and limits](playful-canvas.md).

Game actions require fresh access, expected revision and an idempotent request ID. Shared-area restrictions validate actual geometry, affected connectors and protected ordering; the journal transaction fences the policy revision and deadline. Disconnect checks pause the active doodle turn, including a disconnect racing with a handoff. Secret drafts use a separate private Y.Doc/IndexedDB store, appended Y.Array pen points and authorized binary autosave; they never enter the shared parent document. Ready waits for saving, and reveal transactionally creates an attributed result canvas shared with the players. Private pads currently provide pens rather than every shared-editor tool. A rejected turn-boundary edit keeps its local recovery copy.

The first active-feature measurements exposed avoidable metadata cost. Reaction reads now query indexed reaction metadata without replaying the canvas journal. Validation derives deleted object IDs; durable persistence removes their reactions before ACK. Reaction insertion fences the inspected canvas sequence and retries bounded conflicts, preventing a stale snapshot from restoring a reaction on a deleted object. The existing board change stream carries versioned game/reaction invalidations. A reaction does not refetch an unchanged game. Countdown paint is local, with server deadlines, immediate authoritative actions and a three-second recovery read; an expired private timer no longer loops immediate requests. Ordinary canvases run no game-session poll. Existing Y.Text, local-origin undo, recovery, asset authorization and journal retention rules remain intact.

The [local verification report](playful-verification.md) and [sanitized measurements](playful-results.json) record matched builds, visible versus committed latency, CPU/database costs, missed intermediate renders and input-generator validity. Three active editors at six aggregate gestures/s improved from 210.7 to 109.7 ms visible P95 and from 519.7 to 484.9 ms committed-draw P95 after the metadata changes. Host CPU fell from 0.3325 to 0.2344 cores. Ordinary-canvas visible P95 remained about 94 ms. The four-editor repeat measured 302.9 ms visible and 750.9 ms committed P95, but sustained only 4.803 gestures/s, so it is not a matched six-gesture result. One intermediate committed render was missed in each revised three-editor trial, and five in the four-editor repeat; all targets appeared, every edit was acknowledged, and final journal/restart checks passed. The strict render completeness and CPU gates remain unmet.

A warm-production planning range with previews enabled and sufficient CPU headroom is 0.2–0.6 s visible P95 and 0.6–1.5 s committed-draw P95. This is an estimate, not a hosted result. The tested busy workload exceeded Render Free's nominal 0.1 CPU, so its busy P95 may exceed a second and has no established bound. Subsecond local P95 does not certify that CPU envelope or production reliability. Dedicated disposable previews for new ink and character editing remain outside the current geometry milestone. No public-network or endurance test, deployment, live configuration change, Atlas relocation or GitHub push was performed in this pass.

Validation on the final source passed all 194 tests and existing backend coverage gates, 12 four-context browser groups, typecheck, lint, builds and client-secret scanning. The performance gates above are separate and remain failed where stated. Workspace-local fixtures were stopped after verification.

## Follow-up on the compact host CPU budget — December 27, 2026

The changes below supersede the previous 225 ms limit only for a narrow case. They leave preview rendering, interpolation and the 0.08-core acceptance threshold unchanged. The controls and prerequisites in the preceding implementation history still apply.

1. **Adapt to the writers on each board.** A one-second CPU burst can enable grouping before it appears in the ten-second average. The server keeps eight recent arrivals and the six most recent successful batch processing times. During a burst or controller backoff, it can wait longer for a third update when exactly three writers have each sent at least twice in the last second. It reserves 67 ms plus 1.5 times the slowest recent processing time before the shortest observed repeat interval. If two average interarrival intervals fit in the remaining time, it allows those two intervals plus up to 33 ms for jitter, capped at 365 ms. Otherwise the 225 ms limit applies. An ordinary edit still ends collection immediately. This is a scheduling estimate. It cannot guarantee the timing of the next gesture.
2. **Flush each recipient's frames together.** After the commit and fresh access check, the server writes the document update, any preview settlement, any offline arrivals and that sender's ACKs in order. A synchronous socket cork and uncork lets the transport combine writes without adding a timer. A replay carries no ACKs. The independent preview relay never waits for this block.
3. **Use the journal transaction to renew active boards.** A batch can extend the existing owner lease only while the node ID, epoch, unexpired lease, revision and editor checks hold. MongoDB calculates the deadline from its clock. The coordinator advances its local deadline only after successful persistence and only while the same local owner is still valid. The periodic timer continues worker registration and renews boards that have not just been renewed. Registration failure still fences rooms. No journal retention rule changes.
4. **Keep routine authorization small.** Durable access checks still run before validation and after commit. They skip constructing preview snapshots. Single-board queries omit lease and expiry output unless a preview caller shares the read. The database still checks session expiry and revocation.
5. **Reduce browser background work.** An admitted canvas socket already renews the user's online presence. The same tab skips duplicate HTTP heartbeats while that user's socket is open. Background invitation checks run every ten seconds on the canvas and every five seconds elsewhere. Opening the inbox, focusing the tab or coming back online triggers immediate refresh.

The tradeoffs are a longer wait for the saved indicator during stable three-writer activity and up to five additional seconds for a background invitation notification. Visible geometry remains provisional until the authoritative update arrives. See the [measurements](verification.md#compact-host-cpu-follow-up--december-27-2026).

## CPU headroom for collaborative editing — December 27, 2026

The [local CPU comparison](verification.md#collaboration-cpu-comparison--december-27-2026) measures the compact host with three editors. The earlier [preview milestone](local-preview-architecture-2026-12-23.md) describes the starting point. The Render example still leaves previews off.

- **Fewer trips to MongoDB.** For a single board with at most 16 requested identities, a session and no guests, one aggregation reads the board, memberships and live session families. Both the writer check and the post-commit recipient check still run fresh. Guest and cross-board checks keep the separate queries. The sequence increment returns only the new sequence. Normal fenced preview-lease renewals skip the redundant bootstrap write.
- **Less duplicate movement.** The browser collects the first pose for up to 8 ms. A release sends any new final position immediately. A document flush sends a pending first pose before binding coverage. A single-step drag that ends unchanged within 50 ms of its start reuses the first sample. That sample keeps the shorter 750 ms preview expiry. Later motion keeps its 50 ms cadence. Local edits still render immediately.
- **Shared journal transactions.** Healthy rooms keep the short save windows. When pressure moves the controller above 33 ms, four covered submissions from at least two senders in one second can activate grouping. The server retains up to eight recent sender IDs and timestamps per room. Only live updates up to 2 KiB with a known preview sample qualify, and every peer must have opted in. The first enqueue fixes a 225 ms collection deadline. Two edits trigger dispatch unless three or more writers are active and two average interarrival intervals fit inside the window. In that case the third edit triggers dispatch. An ineligible edit ends collection immediately. Validation, commit and network delivery take additional time.
- **Graceful overload.** Once the normal window has backed off to 250 ms, CPU pressure alone can limit non-final previews to one per 125 ms per sender. Final poses retain the existing rate guard. During this mode a missing or stale permission snapshot drops the sample without an extra database read. Database, queue or event-loop overload can still suspend previews. Fifteen healthy samples restore normal delivery. The CPU acceptance gate stays at 0.08 cores.

Grouping requires `SYNC_PREVIEWS=1`, `SYNC_PREVIEW_AUTH_CACHE=1`, `SYNC_LATENCY_BATCHING=1`, one in-flight update per client and batching enabled for at least three messages. Preview metadata only influences scheduling and display. Validation still inspects the actual Yjs bytes. The coordinator verifies authority and persists the journal before acknowledging any update. Temporary positions stay out of undo history, local recovery and exports. The main cost of shared saves is that a user can see a change well before the sender's saved indicator updates.

## Local collaboration preview milestone — December 23, 2026

The geometry milestone of the improved collaboration architecture is implemented behind independent preview, permission-cache, interpolation and batching switches. Authenticated disposable geometry bypasses the durable queue, while Yjs validation, fresh durable authorization and MongoDB journal-before-ACK remain intact. A separate Konva layer composes moved/resized/rotated objects and attached connectors; exports, local undo and IndexedDB retain only authoritative document state. Ordered mutation barriers and an exclusive serving generation fence optional cached preview permissions, including revocation across processes.

The [local implementation report](local-preview-architecture-2026-12-23.md) and [sanitized measurements](local-preview-results.json) distinguish first visibility, exact targets, committed draws, durable ACK and free-tier resource gates. Initial attempts failed the proposed free CPU/latency envelope; an explicit development-budget trial improved visible latency but did not certify that envelope. Production switches remain off in the Render example. No push, deployment, live data migration or Atlas-region change was performed.

The final fixed-build, three-editor/200-object comparison reduced exact-position P95 from **350.09 to 36.19 ms** and committed-draw P95 to **158.08 ms**, with zero missing positions. At the strict CPU target, one gesture/second passed all measured local gates (**26.12 ms exact P95**, 0.0446 average cores); six gestures/second did not (**340.62 ms**, 0.0997 cores). All four 120-second trials passed journal replay and host restart. The short local result does not certify hosted or endurance performance.

Seven new browser fidelity groups passed, including real pixels before ACK, export isolation with a withheld durable frame, pen scaling, local undo, offline reload and hard restart. The full 169-test suite and coverage gates passed; relevant protocol and browser repetitions cover subsequent frontend refinements. Dedicated previews for new ink, object creation and Y.Text edits, hosted endurance/device cohorts and the same-region backup/restore cutover remain outside this milestone. Existing tools continue through their durable path.

## Proposed remote canvas updates under 200 ms

The [real-time collaboration specification](real-time-collaboration.md) describes a temporary preview layer with frame interpolation alongside the existing durable Yjs path. It also proposes ordered permission invalidation, shorter collection windows and moving Atlas closer to Render. The live deployment described below remains the baseline. This documentation update does not enable these features or migrate data.

## Public Render / Atlas / Brevo acceptance — December 22, 2026

SyncTeam is live at [syncteam-kyup.onrender.com](https://syncteam-kyup.onrender.com), using Render Free Singapore, Atlas Free MongoDB 8.0.40 Mumbai and real Brevo transactional email. Application commit `cabc10b` passed both GitHub Quality jobs and is deployed. Three actual inbox/code-verification flows, 10 parallel three-user collaboration groups, 9 P2 workflows and 6 connector/image groups passed. After a hosted restart, 10 QA boards and 8 image payloads retained identical hashes; an earlier twelve-object board also survived the release unchanged. Public HTTPS/cookie/origin/access/metrics guards and the deployed-JavaScript secret scan passed.

The parallel-login timeout fix is deployed: all three requests completed (4.346–9.488 seconds), with password cost and worker limits preserved. Actual warm remote-draw performance differs from local testing: the one-edit/second trial recorded 0.871 s P95 with 0 unobserved positions; at six edits/second, 510/1440 exact intermediate receiving positions were not observed, so that completeness/sub-second gate failed despite matching final states. Missing targets retain the documented failure penalty. No cloud sub-second or crowd-capacity guarantee is made.

Google owner login passed; its application remains in Testing. GitHub linking correctly refused a provider with a different verified primary email. Owner admin enrollment requires a personally chosen password in the owner's approved browser. Scheduled off-host backups/live restoration, wider OAuth audience, public reset/resend code-entry repetition and independent alerts remain outstanding. Only Render's two outbound IP ranges remain allowed in Atlas. All private files/test profiles remain inside the workspace. See the [hosted acceptance report](hosted-deployment-2026-12-22.md) and [sanitized evidence](hosted-deployment-results.json). Earlier dated preparation/local-only records below describe their original stage and are superseded by this hosted record.

## Render and Brevo preparation — December 21, 2026

The selected route is now one Render Free compact host, the existing MongoDB Atlas Free cluster, and Brevo's HTTPS transactional email API. Oracle signup requires a payment card and is no longer the active deployment route. No public service has been deployed. The [Render/Brevo guide](render-brevo-deployment.md) records account setup, private configuration, the exact Blueprint/manual service settings, free-tier boundaries and outstanding hosted acceptance.

`render.yaml` now builds and prunes development dependencies, starts through a configuration preflight, and deploys automatically only after CI checks pass. The preflight requires a real HTTPS origin, authenticated Atlas SRV application database, independent server secrets, private owner enrollment hash, required verification and MongoDB image storage. It rejects SMTP on this profile; Render Free blocks SMTP ports. The existing Brevo HTTPS transport and encrypted durable account outbox are retained. No journal, ACK, compaction or undo behavior changed.

`configure-render.ps1` collects Atlas/Brevo credentials through hidden prompts, checks live Brevo account/sender activation without sending email, and writes ignored owner-restricted configuration under `.data/render/`. The owner code is stored separately; only its hash belongs on the server. Existing deployment secrets are never overwritten by setup. The client secret scanner now includes these private files when present. No live Brevo credentials were supplied in this pass.

Twelve deployment configuration tests and a fourteen-group production-HTTPS account run pass, including a simulated Brevo HTTP 429 followed by a durable retry and Render's automatic public-origin fallback. Provider calls use an explicit test-only HTTPS preload; ordinary application startup never loads it. Live Brevo inbox delivery, Atlas connectivity, actual Render readiness and public three-user latency remain unverified.

The complete 155-test suite, builds, typecheck, lint, the existing twelve-group SMTP browser flow and both dependency audits pass. An isolated build with development dependencies pruned passed the ten-group three-browser workflow, durable replay and image/restart recovery with dependency-resolution fallback blocked. The Blueprint matches Render's published schema. These remain local release checks; hosted acceptance is still required.

## Earlier Oracle + Atlas preparation — December 21, 2026

The user authorized a free Oracle Cloud/MongoDB deployment. After the user signed in, the `syncteam` Atlas Free cluster was created and verified active in AWS Mumbai, without sample data. Database user/network access and the application connection are not configured yet. Oracle signup is at address and payment/identity verification, so no VM or public site has been provisioned. The tested `3caafb0` source archive is prepared inside the workspace, and private deployment state is reserved under owner-restricted `.data/oracle/`. The existing compact host is the intended topology. See the [deployment record](oracle-atlas-deployment.md) for the resource plan, configuration work and hosted verification still required.

## Final local release review — December 21, 2026

The [final website report](final-qa-2026-12-21.md) and [sanitized results](final-qa-results.json) supersede earlier audit and latency snapshots. The review fixed dashboard Options keyboard navigation and focus restoration, consolidated modal focus/background isolation (including nested confirmations), corrected accessible landmarks and control names, and removed an unsupported homepage claim about comment replies. No persistence, acknowledgement, compaction or local-undo protocol was changed.

Supported development-tool upgrades clear the full dependency audit as well as the production audit. CI/release now audit development dependencies too, without lowering severity or coverage thresholds. Operational/workspace-role, scheduled-cleanup and admission-race tests extend the suite to 155 cases. The cleanup fixture generates its own test secret, avoiding a private `.env` dependency exposed by GitHub's Linux run. The full suite and coverage gates pass with local environment-file loading disabled. The newer Vitest coverage calculation passes the existing thresholds; its figures should not be directly compared with the previous coverage engine's denominator.

All 17 primary HTTPS browser suites, distributed collaboration/admin/P2 checks, account/recovery flows and Chromium/Firefox/WebKit checks passed. The review includes a real hour offline with 5,000 native operations, 45 automated accessibility states, and 15 minutes of three-user editing at **343.25 ms P95** remote draw with zero misses. Bounded compact and larger distributed native-input probes also stayed under one-second P95. The separate distributed 400-socket durable-ACK probe reached **1,002.32 ms P95**; this is a different metric/workload.

The compact defaults still admit only four resident rooms and 16 total sockets, with a 64 MiB image budget. An idle-room capacity recovery took about 62 seconds. Uniform 60-fps rendering and the original 150-ms P95 goal remain unestablished. Comments have posting/read/deletion but no editing or threaded replies. Live hosting/providers, public Internet/device behavior and off-host operations need deployment validation. No deployment was performed.

The final CI review also corrected the test fixture's repeated forced-restart selection, which previously treated signal-terminated children with null exit codes as live. Both host/sync helpers now select a live, non-killed process; the distributed regression asserts changed node identities. All 11 backend groups passed again, with heavy overlapping-write durable-ACK P95 **1,326.83 ms** in that repeat. This does not change application capacity or durability behavior.

A further load failure exposed a separate application admission race. When MongoDB committed ownership before its response reached the claiming handler, concurrent first joins could see the database owner before its local claim was installed and receive `OWNER_RECOVERING`. Per-board in-flight ownership promises now install the successful local claim before those joins proceed. Session/ticket/membership/editor checks remain independent, and durable journal acknowledgement and fencing are unchanged. A forced-delay regression fails before and passes after the fix; all 17 coordinator tests, the full **155-test coverage run** without a private `.env`, and the rebuilt 11-group distributed HTTPS workload pass. Admission rejection logs expose status/code only, excluding request URLs and credentials. The load regression ran alongside coverage and is recorded as functional evidence, not a sequential performance baseline.

The corrected build also passed an isolated three-minute native-input repeat: 1,080 edits, 2,160 receiving draws, zero misses, **335.47 ms P95**, successful durable replay/restart, 0.0772 average application CPU cores and 159.02 MiB peak RSS. All measured gates passed. This is a shorter confirmation after the admission change, rather than another 15-minute endurance run.

## Production dependency audit and npm configuration — December 21, 2026

The shared server dependency now requires MongoDB driver `^7.10.1`, with the lockfile resolving one driver version across the application and database-test helper. This includes the published fixes for the [SRV validation advisory](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c), [operation-timeout advisory](https://github.com/advisories/GHSA-77w5-j825-v4qm) and [OIDC environment advisory](https://github.com/advisories/GHSA-c5cf-gf4q-92vj). The application retains its existing transaction, write-concern, journal and acknowledgement logic.

`mongodb-memory-server` is upgraded to `^12.1.0` so development and test clients also use the patched driver. The MongoDB **server binary remains pinned at 7.0.24**, matching the existing local launcher; this is a client-library upgrade rather than an automatic database-server upgrade. The helper's new binary-integrity metadata uses `.cache/mongodb/verified`. Local/CI/release configuration uses that fresh cache so it does not attempt to replace the legacy cached executable while a development database is running. Integrity validation remains enabled and database files are retained in their existing locations.

The lockfile also updates semver to 7.8.6 and its development-only 6.x copies to 6.3.2, matching the [published patched versions](https://github.com/advisories/GHSA-rfgr-cjwv-66j6). These were explicit dependency updates, without forced audit remediation, vulnerability exclusions or relaxed CI audit thresholds.

The unsupported project-level `prefix` entry is removed from `.npmrc`. Local PowerShell still sets `npm_config_prefix` to `D:\SyncTeam\.tools\npm` through `scripts/env.ps1`; CI uses its normal installation prefix and workspace-scoped caches. The production audit reported zero vulnerabilities at this stage. The separate development-toolchain advisories were subsequently resolved in the final local release review above.

## QA and deployment assessment — December 18, 2026

The pre-remediation implementation completed a local full-stack QA review. Typecheck, lint, 151 tests, builds, 17 primary browser suites, five additional suites, cross-browser compatibility and nine distributed backend verification groups passed. The review found a dashboard Options keyboard-focus defect, continuing homepage ribbon motion under reduced motion and a phone dashboard that places saved work below templates. Its dependency audit flagged mongodb 6.21.0 and semver 7.8.5; the production dependency repair above supersedes that finding. Measured three-editor remote-draw P95/P99 were 336/349 ms, mean application CPU 0.0754 cores and peak RSS 157.42 MiB. Supabase requires a MongoDB-to-Postgres persistence migration. Current Vercel documentation supports WebSockets, subject to function lifecycle/quotas and adaptation of this host. Render plus Atlas remains the existing compact deployment path.

See the [full QA report](qa-audit-2026-12-18.md) and [machine-readable evidence](../.cache/qa-dec18/summary.json).

The original PRD remains the source of requirements. This document distinguishes working functionality from follow-up engineering; no resume performance or coverage figures are assumed.

## Earlier right-fade finish — December 18, 2026

When more canvases follow on desktop/tablet, the right mask now reaches full transparency twelve pixels before the shelf's outer clipping edge. This deliberately fades out the neighboring-card strip slightly inside the Find a canvas field's right edge, providing the requested visual alignment. Phone layouts retain their existing fade so the narrower neighboring-card hint remains visible. The card positions, scroll range, left fade, counter and input behavior are unchanged. The final page retains its full right edge because it has no following-card fade.

## Shelf fade, native scrolling and counter typography — December 18, 2026

The right edge of the desktop/tablet shelf now extends six pixels beyond the template-card border, with matching internal padding so the saved cards keep their positions and sizes. Its fade spans sixteen additional pixels, giving the adjacent-card strip a softer finish that optically aligns with the template cards. Phone layouts keep their existing edge allowance and use a smaller six-pixel fade extension so the main cards stay fully opaque.

Vertical mouse-wheel input is no longer converted into horizontal canvas-shelf movement. Native up/down scrolling moves the document; native horizontal wheel/trackpad gestures scroll the shelf. Horizontal dragging, touch swipes, paging arrows and keyboard navigation remain available. The custom wheel interception and its non-passive listener were removed.

The page indicator inherits the theme typeface and now uses 14-pixel semibold text in the existing muted color. The separate tabular-number setting was removed. Its dynamic page calculation and accessible status behavior are unchanged.

## Canvas alignment and page position — December 18, 2026

The desktop/tablet shelf's first card column now aligns with Your canvases and the featured template. Cards align to the start of each grid column with consistent row/column spacing. The scrolling viewport extends into the existing left content gutter so adjacent-page previews remain possible while the first page starts at the heading; the phone shelf retains its existing compact layout. The 90% card scale, saved backgrounds/artwork and hover behavior remain.

A muted, tabular-number “1 of 2” status appears immediately left of the paging arrows whenever the filtered shelf has multiple pages. The count comes from the real scroll position and measured responsive column count, updates for arrow/wheel/drag/touch/keyboard navigation and resets with filtering or a changed page size. The nearest page is shown during continuous scrolling. The status uses the same measured page width as arrow movement and is announced politely to assistive technology. Single-page and empty lists hide the paging group.

## Contained side-template hover — December 18, 2026

The two compact, non-featured template illustrations now lift only five pixels on hover or keyboard focus, keeping their artwork inside the cards. Their existing card elevation remains. Featured-template and saved-canvas foreground peeks are unchanged; reduced motion still suppresses movement.

## Rotating workspace dashboard — December 18, 2026

The dashboard follows the supplied workspace reference: a Your workspace heading with one top-right New canvas action, one large featured template with two compact alternatives, then Your canvases. This supersedes the earlier first-card creation layout and templates-below-canvases arrangement. The three available templates are Brainstorm, Flowchart and Sprint planning. Each featured state has its own short playful line and coordinated illustration/color. Template artwork and its arrows lift together on hover; compact alternatives and saved thumbnails retain the same card lift and foreground peek treatment. Unused starter/creation-card styles were removed.

The spotlight advances Brainstorm → Flowchart → Sprint planning on each dashboard mount, including returning from a canvas, browser Back, reload and signing in again. Its last index is stored per account in this browser; it is not a cross-device preference. A render initializer only reads the previous index and the committed effect stores the new one, so filtering, searching, loading data and other rerenders do not advance it. An in-memory fallback handles unavailable browser storage.

Sprint planning creates a real editable Yjs board with three labeled columns and six independent task notes. The existing Brainstorm/Flowchart seeds remain functional. All seeds use the existing local-origin transaction, durable sync, thumbnail and recovery paths; subsequent reloads do not seed duplicate objects. No server acknowledgement, journal, text or undo protocol was changed.

The workspace selector and Invitations move into the sidebar, alongside All canvases, Recently opened, Archived and New workspace. Account settings remains available only through the avatar menu. Sidebar invitation surfaces render in a body portal and clamp beside their trigger to avoid the narrow sidebar clipping them; canvas/home invitation placement and response APIs remain unchanged. The main workspace uses the warm canvas tone while the sidebar keeps its paper surface. Responsive layouts retain the icon rail, native workspace selection and the custom square vertical scrollbar.

Saved-canvas cards retain assigned theme colors, transparent object thumbnails, custom-background rendering, menus, recency sorting and 90% sizing. With the creation tile removed, saved canvases occupy all six desktop slots (four on tablet, two on phone), with continuous scrolling, exact page arrows, hidden shelf scrollbar and real faded neighboring cards. Empty results now have a clear-search state; an absent shelf clears stale paging controls.

## Single account-settings entry — December 18, 2026

The standalone Account settings button was removed from the dashboard sidebar on desktop and phone, together with its unused icon import and button styles. Account settings remains in the avatar's account menu. The profile wrapper now provides the bottom spacing itself so removing the duplicate action keeps the avatar anchored at the bottom of the sidebar.

## Canvas shelf edge previews — December 18, 2026

Overflowing canvas shelves reserve narrow side gutters so real cards from adjacent pages remain partially visible. A horizontal alpha mask fades only the edge strips: right while more content follows, left after scrolling forward, and both on middle pages. The six main desktop slots remain fully visible and opaque. Short trailing pages fill down the first column so their first two cards can both appear in the edge preview. The creation card and saved-canvas DOM order remain unchanged; no duplicate preview cards or thumbnails are rendered.

Only this shelf's horizontal scrollbar is hidden. Existing previous/next arrows, continuous wheel/trackpad scrolling, mouse dragging, touch swipes and keyboard navigation remain available. The responsive page size and actual CSS gap still determine arrow movement. Scroll padding keeps focused cards inside the central area. Shelves that fit on one page retain their original spacing and have no faded edges; the dashboard's vertical themed scrollbar is unchanged.

## Linked sign-in providers — December 18, 2026

Account settings now loads linked providers from authenticated `GET /api/v1/auth/oauth/connections`. The endpoint checks the current session, queries only that user's `oauth_identities`, returns supported provider names without identity IDs or tokens, and disables response caching. The UI waits for this state, shows a retryable error if it cannot be loaded, and does not offer linking from unknown state. Existing connections remain visible even when a provider is temporarily absent from the configured-provider list.

Linked Google/GitHub controls read “Google linked” or “GitHub linked,” are disabled and gray, and reuse the same pixel SVG icons as sign-in/sign-up. Unlinked controls retain their active Link action and pixel icon. Reloading reads MongoDB again rather than relying on an optimistic local flag. Cancelled linking now returns to Account settings with a clear notice; unsuccessful callbacks do not mark a provider linked.

The existing callback transaction persists `{ provider, subject, userId, createdAt }` in `oauth_identities` and updates email verification on the original user record. Later provider sign-in resolves that mapping to the existing user and creates the usual cookie session; it does not create a second user or replace the password hash. Existing verified-email matching, explicit linking, PKCE/state/browser binding and session checks remain in place. Provider credentials still come from environment variables. This pass does not introduce additional identity providers or deploy the app.

## Dashboard review: three priorities — December 18, 2026

This pass follows the user's selected scope: keep the first creation card and address creation clarity, readability and the profile menu. The dotted plus card remains the only blank-canvas entry on the dashboard. The duplicate yellow Blank template is removed; the two illustrated alternatives are prominently named Brainstorm and Flowchart. Existing creation APIs, selected workspaces, recency order, card paging and page transitions remain in place. Browser drivers use the creation card rather than the removed template.

At the existing 90% card scale, saved titles render at 15.75 pixels and ownership/edit metadata at 12.6 pixels. Search text is 14 pixels; the search field and workspace dropdown share a 42-pixel height. Template labels and the creation-card title use the same larger typography. Successfully loaded empty previews use a shallower 72-pixel logical cover; cards with drawings and custom background objects retain their full preview. A failed or pending preview is not treated as an empty canvas.

The avatar/name row opens a themed account menu instead of signing out. Account settings and Sign out are explicit actions on desktop and phone. Opening focuses the first item; arrow/Home/End navigation, Escape with focus restoration, outside dismissal and Tab exit are supported. A body portal and viewport-clamped positioning keep its actions above canvas cards and within the screen. Signing out invokes the existing logout endpoint only after choosing that action, displays a busy state and keeps failures visible for retry. The account menu is now the dashboard's single Account settings entry. The other dashboard-review suggestions are deferred as requested.

## First-card canvas creation and ordering — December 18, 2026

The first card in Your canvases is “Create a new canvas,” with a plus sign and dotted ink border, replacing the temporary header button. It is present for empty, populated and filtered lists, uses the existing creation API and selected owned workspace, and retains the busy state and canvas-opening transition. It has the same 90% size and hover treatment as the other cards.

Saved canvases follow it in descending update time, with creation time breaking ties. The Recently opened filter retains its opening-history order. Creation occupies one grid slot: the first desktop page contains the creation card and up to five saved canvases, with six saved canvases on later pages. Tablet and phone pages keep their four/two-slot layouts. There is only one creation card in the shelf; board counts exclude it, and continuous scrolling, next/previous controls and templates remain available.

## Smaller dashboard cards and invitation cleanup — December 18, 2026

Saved-canvas cards, template cards and the empty-state creation card render at 90% of their previous size. Scaling is scoped to the cards, including their artwork and typography; the dashboard header, sidebar and editor retain their sizes. The shelf still shows at most six saved canvases per desktop page, with the existing responsive paging, continuous scrolling, portalled menus and hover effects.

Invitations uses theme mint (`#7edcb5`) at rest and while its panel is open, retaining the yellow hover state and ink border. The dashboard keeps the visible Invitations label; the canvas uses a compact bell with an accessible name, tooltip and pending-count badge. Both inboxes omit the promotional eyebrow and automatic-refresh footer. Polling, new-invitation notices, acceptance, decline and cancellation behavior remain unchanged.

## Auth home returns and toolkit gutters — December 18, 2026

Returning from sign-in or sign-up to the public landing page now uses the same rightward reverse slide as canvas returns. Both the in-page home control and browser Back use that direction; browser Forward from the landing page reopens the form leftward. The existing 420-ms timing, reduced-motion fallback and verification routing remain in place.

Expanded toolkit columns have a 28-pixel gutter, with 20 pixels on phones. The fitter reads the actual CSS gap and reserves enough width for the columns while respecting the toolbar and undo/redo footprint. Narrow formatting buttons can shrink within their column, keeping all alignment controls visible. The toolkit remains scroll-free and its minimap/zoom widths still match.

## Reverse canvas navigation — December 18, 2026

Both canvas return controls (the back arrow and SyncTeam logo) use the existing page-slide transition in reverse: the outgoing canvas moves right and the dashboard enters from the left. The shared helper accepts a backward direction and reuses the same keyframes, 420-ms duration and easing. Forward canvas opening and public entry-page slides retain their leftward direction.

Browser Back between a canvas and dashboard also reverses the slide; browser Forward restores the opening direction. A ref tracks the committed path and authentication state for history events. Superseded transitions retain the existing cancellation guard and clean up the root animation attribute. Reduced motion and browsers without View Transitions continue navigating immediately. No canvas persistence or synchronization behavior was changed.

## Canvas shelf, templates and card motion — December 17, 2026

Your canvases is the first dashboard section. Templates replaces A little head start beneath it. Desktop pages show at most six saved canvases in three columns and two rows; tablets use four per page and phones two. Small result sets use one row. The native horizontal shelf follows wheel, trackpad and touch gestures continuously without scroll snapping. Mouse dragging has a movement threshold and suppresses the subsequent click; focused shelves support arrows, Home and End. Small previous/next buttons appear when the results overflow and scroll smoothly by one responsive page, respecting boundaries and reduced motion. Search/workspace/archive changes reset the shelf. Saved pages contain saved canvases; creation remains in the Blank template and empty-state creation card.

Saved and template cards share the raised hover outline/shadow. Foreground thumbnail artwork lifts far enough for its main shapes to peek beyond the card border; brainstorming notes, blank-canvas artwork and the flowchart illustration also peek. Thumbnail fitting accounts for both the fixed SVG viewport and canvas object bounds. Private image resolution, transparent thumbnail backgrounds, saved colors, lazy loading and export content retain their existing behavior. Menus are rendered in a body portal so transformed cards and the scrolling viewport cannot clip or offset them; offscreen triggers dismiss their menu.

Clicks on saved cards or templates reuse the landing/account page's 420-ms leftward View Transition, with immediate navigation when unavailable or reduced motion is requested. Ordinary card metadata also opens its canvas, while menus retain their independent actions. The dashboard workspace background matches the canvas cream, #f6f0e2; the header and sidebar keep their original paper background.

## Dashboard banner removed — December 17, 2026

The full dashboard welcome block was removed: the eyebrow, “Room for your next big idea.” heading, descriptive sentence and its New canvas button. The content now begins with the existing A little head start cards. Their blank-canvas card retains one-click creation and has an explicit accessible name matching its visible title, A blank canvas. The saved-canvas creation card also remains. Unused welcome-block CSS, including responsive rules, was deleted. Browser drivers now use the existing blank starter instead of the removed banner action.

## Warmer canvas paper — December 17, 2026

The editable canvas surface uses a slightly warmer cream, `#f6f0e2`, instead of `#faf7ef`. This is scoped to `.canvas-shell`; the shared paper token, toolbars, toolkit, header, dialogs, object colors, grid artwork and export backgrounds retain their existing values.

## Single-layer stacking controls — December 17, 2026

The canvas actions are now **Bring forward** and **Send backward**, with matching arrow icons and explicit one-layer tooltips. Each click crosses one adjacent unselected layer instead of moving directly to the top or bottom. Selected objects retain their relative order, including contiguous groups and separated selections. Top/bottom boundary clicks and empty selections do not write an update.

The shared model computes the visible stack without materializing every object and changes only the affected order range in a local-origin Yjs transaction. It accounts for legacy missing order entries and duplicate/stale IDs left by earlier or concurrent edits. The editor separates capture around each click so Undo/Redo advances one click at a time; normal journaled synchronization and reload behavior remain in place.

## Canvas controls and contained scrolling — December 17, 2026

The canvas properties toolkit now grows to fit its controls, with a short expansion animation and additional columns when the viewport requires them. It has no internal scrollbar. Compact layouts reserve space for zoom, minimap and teammate-follow controls, and respect reduced-motion preferences. The minimap and zoom bar share the toolkit width; short viewports reduce minimap height. The left tool rail moves upward, compacts into columns in short windows and stays clear of undo/redo. More-tools and flowchart menus anchor beside their respective buttons, retaining internal scrolling only inside their rounded menu shells.

Opacity uses an unpadded native range input with a square thumb and solid mint track; the maximum reaches the right endpoint. Show grid, Snap to grid and Smart alignment guides retain their existing behavior with square switches. Promotional toolkit copy and its star footer, the top canvas caption and bottom object/person count caption were removed. The central empty-board prompt and functional synchronization/error notices remain. Nonvisual object/participant data attributes support regression checks without reintroducing the captions.

The editor reuses the actual SyncTeam mark as a dashboard navigation button. Invitations uses mint with a yellow hover state and the existing ink border; Share uses the landing-page action treatment. Shared modal shells and saved-canvas menus clip a separate inner scrolling region, preserving the square themed native scrollbar within rounded card corners.

## Preview palette, canvas navigation and app dialogs — December 17, 2026

Saved-canvas cards now have colored preview areas and white title panels. Twelve shared pastel colors extend the mint/yellow/pink/blue theme. The API chooses and stores `cardColor` when a canvas is created; owner updates accept only that palette. Existing boards without the optional field use a deterministic ID-based fallback, without a data migration. One-click canvas creation retains its behavior and receives an assigned color automatically.

Dashboard SVG thumbnails omit only the default paper rectangle and place the drawing over the card accent. User-created background shapes/images and foreground objects retain their fills, opacity and order. The actual canvas and ordinary SVG exports keep their existing background behavior; preview colors do not recolor saved artwork. Thumbnail image elements are transparent rather than adding their own opaque paper layer.

All canvases, Recently opened and Archived scroll smoothly to the canvas section, including repeated clicks and empty results. Focused sections reserve enough height for their heading to reach the top of the workspace area. Reduced-motion settings use immediate scrolling, and the breadcrumb identifies the active filter.

The shared `DialogsProvider` replaces all application calls to browser `prompt`/`confirm`: workspace creation, dashboard/editor renaming, permanent deletion and checkpoint restoration. Themed dialogs support input limits, Enter submission, Escape/backdrop cancellation, keyboard focus containment/restoration, an inert background and visual-viewport resizing. Destructive confirmations initially focus Cancel. Pending requests are cancelled on navigation, and cancellation does not issue a write. Checkpoint restoration also rechecks the live writable access flag before applying the local restore. Existing app dialogs, file pickers and browser-owned permission UI retain their existing roles.

## Dashboard cards, menus and square scrollbars — December 17, 2026

The dashboard footer slogans/divider, sidebar promotional block with sample avatars, and small WORKSPACE caption were removed. Functional workspace navigation, account settings and the signed-in profile remain. Account settings stays at the bottom of the sidebar without relying on the removed promotional block for spacing.

Saved canvases use the starter cards' outline, offset shadow, corner geometry and desktop preview heights. Their title/metadata panels receive mint, yellow or pink, chosen deterministically from the board ID so searching, sorting and moving do not change a canvas's accent. Preview images retain their original rendered artwork; no canvas data, image content or export logic was changed. The preview and lower panel meet the inside of the outer rounded border without corner gaps. Phones retain larger preview space and the existing single-column layout.

Canvas option menus now have aligned action padding, a contained full-width workspace selector, and viewport-aware positioning beside their trigger. They flip upward when space below is insufficient, stay outside the fixed sidebar, and scroll internally in short windows. Outside clicks dismiss them; Escape closes them and returns focus to the trigger. Rename, archive, move, restore and delete still use the existing authenticated APIs.

Native scrollbar styling is centralized in `theme.css`, with a shared stable gutter on the landing page and dashboard. Engines supporting native scrollbar pseudo-elements use a 14-pixel cream rail, black outlines and a square yellow thumb, retaining mint hover/pink pressed colors. The explicit root `scrollbar-color: auto` reset prevents standards-based coloring from overriding the detailed native styling. Other engines use their native scrollbar shape with the same standard yellow/cream colors. Wheel, keyboard and thumb dragging remain native.

## Account illustration and page slides — December 17, 2026

The sign-up/sign-in illustration now routes its curved arrow through the gap between the cards, ending visibly before the pink card. The star under “built it together?” and the left-side explanatory paragraph were removed. The illustration also scales down at narrow tablet widths so the second card remains inside its panel.

Clicks between the public landing page, sign-up and sign-in slide the current page left while the next enters from the right over 420 ms with symmetric easing. Same-document View Transitions capture the rendered pages; the application does not mount duplicate forms, install an animation library or scale the editor. `page-navigation.ts` synchronously commits the destination within the snapshot callback, cancels superseded transitions, ignores stale pending updates and clears its temporary root attribute after completion. Browser history cancels unfinished motion and keeps the correct route; protected `next` destinations remain intact. Direct loads and other application routes retain their existing navigation behavior. Reduced-motion preferences and browsers without the API use immediate navigation. Landing-page ribbon motion is unchanged.

## Compact sign-up and sign-in — December 17, 2026

The two entry forms no longer render the bottom story tagline or the feature/promise strip. The resend-verification action was removed from both forms; code entry and resend remain on the verification routes, including the standalone resend flow. Scoped entry-page spacing fits common desktop and phone viewports without locking document overflow or hiding required fields. Phones keep a compact brand header; short viewports reduce decorative content and place two available providers side by side. Extremely short screens and virtual-keyboard layouts can still scroll to reach the form.

Configured Google/GitHub continuation links now have inline, pixel-grid SVG symbols on their left. The icons are decorative to assistive technology, use crisp edges, and require no external image/font request. Provider availability, URLs, callback behavior and account access rules remain configuration driven.

## Connected-page theme — December 17, 2026

The approved landing-page visual language now extends to all account routes, dashboard views, canvas controls/dialogs, invitation and guest flows, and admin routes. Shared tokens in `styles.css` and component rules in `theme.css` provide cream paper, the SVG dot texture, ink outlines, opaque panels, solid offset shadows, mint/yellow/pink/blue accents and a system typeface. The old purple action palette, decorative gradients, soft panel shadows, mixed illustration fonts and blurred modal backdrop were removed. Native scrollbars now carry the palette throughout the app, extending the earlier homepage-only treatment.

Verification, resend, reset-code, recovery and account screens use centered standalone cards instead of an empty half-page layout. The dashboard keeps its responsive sidebar; phones use a labeled, accessible settings icon rather than clipping the desktop button. Editor panels retain their dimensions and camera behavior without CSS zoom. Selection handles and minimap use green. New shapes, notes and starter templates use the brand palette; saved/imported artwork is not recolored. Optional `textColor`, Arial artwork text metrics, local undo and Y.Text behavior remain compatible with older boards.

The full route and panel inventory, with desktop/mobile review images, is in [the page review](design-review.md). Native browser prompts and external provider pages remain browser/provider owned. No public deployment or provider registration was performed for this visual pass.

## Homepage visual design — December 17, 2026

The public homepage retains the supplied visual reference's warm cream paper, dotted grid, heavy black borders, solid offset shadows, and pink/mint/yellow accents. Primary actions use ink black and the preview's active elements use green. The headline uses one system typeface, weight and color throughout; its highlighted word and preceding pill badge were removed. SVG dots preserve the paper texture without gradient backgrounds. The remaining supplied marketing references are adapted into asymmetric feature panels, colored capability cards, an unnumbered getting-started section, a yellow closing panel and a large wordmark footer. The copy describes implemented drawing, collaboration, comments, sharing, image uploads, exports and recovery features; it does not invent customer statistics, endorsements, funding, newsletters or unrelated services.

The drawing card uses three equally wide flowchart nodes with edge-to-edge arrow connectors; the start/end nodes are oval and the middle process is rectangular. On phones the diagram stacks vertically to preserve node width and readable labels. Comment examples use compact, content-sized bubbles: Alex is aligned left and Jamie's mint reply is aligned right, with widths capped at 82% of the available space. The offline example uses the same solid outlines, mint fill and offset shadow. The footer's former bottom tagline strip and divider remain removed.

A small creator credit sits at the footer's bottom-right corner. It shows a pixel heart and “made with love by Snehadri Nandi”; hover or keyboard focus replaces them with a pixel Instagram icon and “made with love by @snehadrigaveup” in yellow, without an underline. Both icon states share the same position and both text labels share a fixed left edge, with the longer label reserving the width so the alternate text cannot pull the content right. Both states are one accessible link to the supplied Instagram profile, opening in a separate tab with `noopener noreferrer`. Inline SVG paths provide the pixel artwork. The credit flows below the wordmark on narrow screens to avoid overlap, with a small offset into the footer padding to keep it near the corner. Its hover transition respects reduced-motion preferences independently of the continuously running ribbons.

The landing page themes the native document scrollbar with a yellow thumb and cream track. Supporting native-pseudo engines also receive a black border, rounded thumb and mint/pink hover/pressed colors; the standards-based scrollbar colors provide a fallback. `html:has(.home-page)` scopes these rules and a stable gutter to the rendered homepage, so navigating away automatically restores other pages' scrollbar settings. Wheel, keyboard and native thumb scrolling retain their browser behavior.

Visitor account navigation remains one Sign in action and one Sign up action. Signed-in visitors retain My workspace and their functional invitations inbox. Product navigation links point to real sections; the closing action returns to the interactive preview. The landing page renders at a default 90% scale through scoped CSS zoom, with a compensated minimum page height, at least 45-pixel account targets and a three-pixel visible focus outline. Browser zoom preferences are not changed. Homepage colors and component overrides are scoped to `.home-page`; the account-page home-link styles retain their previous behavior. There are no remote fonts or new dependencies.

`HomePreview.tsx` provides a local playground with six fixed sample objects: a text heading, three shapes and two notes. Visitors can select, move and resize them with the pointer, touch or keyboard; attached arrows follow shape geometry. Pointer coordinates account for responsive sizing and the 90% page zoom. Movements remain within the preview and resizing has minimum dimensions. Text, colors and object count are fixed; there are no drawing, deletion, text-entry or upload controls. The demo has no board API, CRDT or persistence dependency, and reload resets its state. The old caption below the preview is removed. Sample avatars/cursors are decorative, rather than real connected participants.

The preview is deliberately understated on arrival: nothing is preselected, resize handles are absent and the top bar reads “Our next big thing.” A thin green outline and small corner handles appear after selection, with no additional heavy black focus ring. Selection clears when focus leaves the preview. Keyboard users retain the selection outline and a focused-handle indicator. The lower-page Try the preview action remains the explicit invitation to interact.

Two angled feature ribbons sit between the hero and product panels. The black/yellow bands scroll in opposite directions using CSS transforms and repeated, matching content groups. At the user's explicit request the pause control and reduced-motion stop rule were removed; the bands keep running in both preference modes. Duplicate content is hidden from assistive technology, and ribbon overflow is confined to its own section. There is no JavaScript animation timer or backend dependency.

The user's fourteen design exclusions apply to subsequent frontend work: no templated display-font defaults, mixed-font/italic/colored hero words, violet CTAs/links, decorative gradients, colored card-edge stripes, glass panels, colored glow shadows, emoji navigation, centered generic-type heroes, permanent dark surfaces, numbered marketing steps, promotional statistics banners, pills above the headline or FAQ accordions. The current homepage has been reviewed against that list. These rules concern the product interface, rather than colors or content in users' saved artwork.

The user requested a homepage review before extending the design. Account pages, dashboard, editor controls and admin have therefore not been redesigned in this pass. Matching default colors for newly created canvas objects are part of that later extension; saved artwork is not recolored.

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
