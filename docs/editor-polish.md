# Sticker drawer, round controls and drawing tools

Current validation passed **204 tests in 22 files**, **13 deployment-configuration checks**, typecheck, lint, builds and client-secret scanning. Coverage passed the existing gates: **86.13% lines, 83.61% statements and 83.72% functions** (75.48% branches; no branch gate was introduced). Browser validation passed **23 groups**: 11 editor regressions, six real-timer three-user game reviews and six focused refinement checks. Native pixel checks verified surviving and erased pixels in Konva and SVG. Private minimap rendering remained local. Test fixtures stopped. No hosted deployment or new latency measurement was performed.

This pass is local to `D:\SyncTeam`. It does not deploy the website or change authentication, hosting or email settings. The current validation results are recorded in `editor-polish-results.json`.

## Sticker drawer

The drawer begins with a dashed plus tile, matching the sticker tiles' dimensions. Its popover offers **Use a shared sticker ID** and **Save your drawing as a sticker**. Name and sharing inputs appear only inside the save flow. Selecting artwork remains necessary before saving a drawing.

Clicking a sticker's artwork inserts a grouped copy. The pencil inserts independent editable objects. Sharing and removal use compact icons. A shared sticker's title copies its link. Every icon has an accessible label and a tooltip. The selection toolkit uses a sticker-plus icon.

Insertion uses the current viewport's world-space center and the copied artwork's actual bounds. It therefore stays centered after panning and zooming. Shared stickers that a person imports or uses are copied into their own library with independent assets and original creator attribution. Making the source private or deleting it does not destroy the recipient's saved copy. A recipient cannot change another person's library entry. The existing 100-entry library display limit and 200-object sticker limit remain.

## Drawing tools

Thickness uses a square range control beside opacity. The eraser has a square outline matching its size and camera zoom. Dragging it cuts only the swept area out of strokes, shapes, text, notes and images, including the space between pointer samples. It does not delete the object. Overlapping cuts subtract their union; they never repaint previously erased areas.

Cuts are independent Yjs entries on their target objects. Concurrent erasers merge, while local undo leaves remote cuts intact. Normalized geometry keeps cuts attached during movement, resizing and copying. Canvas history, JSON backups, SVG, raster export and the minimap retain the cuts. Validation limits each object to 4,000 bounded cut polygons in addition to the existing document limit. These are non-destructive cuts: underlying editable geometry remains in the document.

During Secret Reveal, the minimap includes the person’s own private draft only on that device; it does not mutate or publish the shared document.

The minimap uses actual artwork, connector paths, text, opacity, brush styles and masks. Image thumbnails are downsampled and cached rather than embedding full-resolution images repeatedly. Its existing viewport drag and keyboard controls remain.

Enter finishes text and sticky-note editing. Shift+Enter inserts a newline. Composition events are respected, and text remains character-level `Y.Text`.

## Games

Active players can use drawing shapes, flowchart shapes, text, sticky notes, lines, snapping arrows, selection, resizing, erasing and the brush toolkit. Image insertion is unavailable during an active round. Waiting players in Pass the Doodle and paused rounds retain their editing restrictions.

Secret Reveal uses the same object renderer as the shared canvas, with its own private Yjs document, local recovery and server autosave. Its shapes, text and connector references are remapped into the saved comparison after the deadline. Private highlighter and laser marks remain transient and private; the comment tool adds a private annotation note. Shared-board exports, reactions and sticker publication remain blocked while drawing privately. No private draft bytes enter the shared board socket.

The round boundary and yellow permission card are present during the lobby and active/paused round. Completion removes them and folds a short completion indicator into Play, respecting reduced-motion preferences. Normal canvas editing returns. Play reopens the completed round, with **Another round** highlighted. In a lobby, **Start round** is highlighted instead. Invite, Share and saved-reveal controls use icons with text on hover or keyboard focus; Other games is a visible button.

Dashboard Invitations now occupy a separate sidebar section between canvas/game navigation and New workspace.

## Verification scope

The focused browser script uses two isolated authenticated accounts on the compiled HTTPS host with a local MongoDB replica set. It tests native pointer input, transparent erased pixels, overlapping erases, sync, undo, reload, line erasing, SVG rendering, centered sticker insertion after zoom/pan, private shape/text/connector saving, privacy and completed-round behavior. Its completion test advances the isolated fixture's deadline deliberately; the separate three-user review uses real timers for all three games.

The broader editor suite covers four concurrent browser accounts, brush exports, offline recovery, reactions, stickers, game permissions and mobile panels. The three-user review refreshes the game screenshots. These are local tests; this pass does not establish hosted latency, capacity or cross-browser results.

## Screenshots

- [Compact sticker drawer](screenshots/editor-polish/sticker-drawer.png) and [add options](screenshots/editor-polish/sticker-add-options.png).
- [Region eraser](screenshots/editor-polish/region-eraser.png) and [actual minimap artwork](screenshots/editor-polish/stickers-minimap.png).
- [Private tools and minimap](screenshots/editor-polish/secret-tools.png) and [completed-round controls](screenshots/editor-polish/completed-round.png).
- [All three games and their timed results](game-workflows.md).
