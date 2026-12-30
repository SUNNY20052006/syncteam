# Round results and sticker controls

This change is local to `D:\SyncTeam`; it has not been deployed. The final validation record is in `round-results-verification.json`.

## Validation — December 29, 2026

Passed **209 automated tests in 22 files**, **13 deployment-configuration checks**, typecheck, lint, production builds and the client-secret scan. Coverage passed the existing gates with **86.44% lines, 83.88% statements, 84.25% functions and 75.92% branches**.

All **31 browser groups** passed: eight new results/library checks, 11 broader collaboration/editor regressions, six real-timer three-user game reviews and six editor-refinement checks. The final focused run includes the narrow-screen Playing header and desktop layout restoration before native drawing. No browser page errors were recorded. All four local test ports were clear after teardown. There are no known failing assertions in this tested scope; these checks are not a hosted deployment or load-capacity certification.

The browser checks use real authenticated users, native input and a real shared-round timer. Backend checks also cover all completion paths, archive authorization, legacy saved reveals, immutable snapshots and retained images, library-copy ownership and history pagination when timestamps match. See [machine-readable results](round-results-verification.json).

## Finishing a game

Ending a running secret round as its host now reveals the saved drawings, just as timer expiry does. Draw Together and Pass the Doodle also show their completed artwork automatically. Final turns, skipped final turns, manual End and timer expiry use the same result-saving path. A lobby cannot be ended as though a drawing round had taken place.

Each completed round has an immutable Yjs snapshot, its prompt, players, completion reason and timestamp. The snapshot and game-policy transition commit in the same MongoDB transaction. The shared-canvas journal is read using that transaction's snapshot, so concurrent journal writes conflict and retry rather than producing an inconsistent result. Existing journal acknowledgements still follow durable writes.

The canvas keeps its normal artwork and releases the round boundary after completion. Results open above that canvas. **Back** returns to Canvas games, whose right-hand rail shows earlier results. Selecting one opens its enlarged view in the same dialog. Another round is the primary action for a completed game. While running or paused, the header says **Playing** in yellow.

Results are frozen from committed artwork. The host's End action first waits for their pending shared edits or flushes their private draft. Offline or unsubmitted work on another device cannot be included until the server receives it. Private results remain restricted to that round's players; shared results require canvas membership. Copied image assets remain protected while their saved results exist.

Existing saved secret reveals can still be opened and are snapshotted on first viewing. Earlier rounds without a stored artifact are not reconstructed. The result rail loads 40 metadata entries at a time, offers older entries and loads artwork thumbnails only when visible. Historical results and their images consume database/storage quota.

## Stickers

Clicking a sticker inserts it once. The pencil is now **Edit sticker**: it opens the sticker's own canvas, uses the real editor and autosaving pipeline, and returns to the drawer through **Done editing**. It does not insert another copy into the original canvas. Existing inserted copies remain independent.

The share icon opens a compact link panel. A separate button enables or disables use by signed-in people. Its `/dashboard?sticker=…` link works without membership of the source canvas; signed-out visitors sign in first. Recipients save an independent library copy. Only its library owner can edit or change sharing, including for imported copies. The trash action is unchanged.

## Reactions and eraser

Reactions use a small anchored popup with no full-screen backdrop. Each icon has a distinct introductory animation for one second, then stays still. Reduced-motion preferences disable that movement. Choosing a reaction and attaching or withdrawing it retains the existing backend behavior.

The toolbar now shows the eraser icon and the name **Eraser**. Selecting it keeps the adjustable square canvas cursor and the region-erasing behavior from the preceding editor refinement.

## Screenshots

- [Round history](screenshots/round-results/results-history.png).
- [Manual secret reveal](screenshots/round-results/secret-manual-result.png).
- [Shared timer result](screenshots/round-results/shared-timer-result.png).
- [Doodle manual result](screenshots/round-results/doodle-manual-result.png) and [all turns finished](screenshots/round-results/doodle-all-turns-result.png).
- [Sticker editor](screenshots/round-results/sticker-editor.png) and [sharing panel](screenshots/round-results/sticker-share-panel.png).
- [Reaction popup](screenshots/round-results/reaction-popup.png) and [eraser cursor](screenshots/round-results/eraser-cursor.png).
