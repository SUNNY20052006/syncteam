# SyncTeam

**Think out loud. Make it together.**

SyncTeam is an online collaborative whiteboard for small teams to brainstorm, explain ideas, and turn plans into diagrams. Teammates share one infinite canvas, combining drawings, text, sticky notes, images, and flowcharts while seeing each other's work in real time.

It is designed for students, developers, designers, and project teams who need a shared visual workspace for planning, discussion, and review.

![Three teammates collaborating on a SyncTeam canvas with shared text, shapes, selections, and live cursors](docs/images/three-users.png)

## From a workspace to a shared canvas

After signing in, each person has a dashboard for their canvases and invitations. A canvas can begin as a blank board or a starter for brainstorming or flowcharts. Workspaces group related boards, while thumbnails, search, renaming, and archiving help keep projects organized.

Sharing happens per canvas: access to one board does not expose other unshared boards in the same workspace.

## Draw, write, and connect ideas

The canvas expands as the idea grows. Pan and zoom move around the board, fit to content brings the work into view, and the minimap helps navigate a larger diagram.

- **Drawing and notes:** Freehand strokes, sticky notes, basic shapes, and flowchart symbols support rough sketches and structured plans.
- **Connected diagrams:** Arrows and lines can attach to shapes. Their endpoints follow the shapes when those shapes move, keeping a flowchart connected as its layout changes.
- **Text and labels:** Text can be placed directly over a shape or anywhere on the canvas. Formatting includes character-range styles, text size, colors, and alignment.
- **Images:** Uploaded images become objects that can be placed, moved, and resized beside other canvas content.
- **Precise arrangement:** Optional grids, snapping, and alignment guides help position objects. Selection, grouping, rotation, layering, and alignment/distribution controls help arrange them.
- **Moving work between boards:** Copy and paste supports canvas objects, with clipboard support for text and images too.

## Collaborate while everyone works

Up to **four people can edit the same canvas simultaneously**. Live cursors, participant presence, and selections show who is working and what they are interacting with. People can draw, move objects, and edit shared text without taking turns or refreshing the page.

Comments are pinned to positions on the canvas, keeping feedback beside the relevant part of an idea. Comment additions and deletions update for connected teammates. Following another participant's view helps a group stay together during a walkthrough, while a laser pointer and temporary highlights draw attention during reviews.

Personal undo and redo track a participant's own edits separately from changes received from teammates.

## How changes stay in sync

Edits appear on the person's own canvas immediately, then travel through authenticated WebSocket connections. The server validates changes and checks access before accepting them. Changes are recorded in durable storage before being acknowledged as synchronized.

Yjs merges shared updates, including text edits at the character level. Supported object properties with competing values can be reviewed and resolved. On reconnection, participants exchange missing changes so their canvases catch up to the shared state.

MongoDB stores committed canvas updates and history checkpoints so shared boards remain available between sessions. IndexedDB in the browser keeps a recovery copy and pending offline work to help recover changes during a disconnect.

## Keep working through a disconnect

SyncTeam shows whether a canvas is synchronized, reconnecting, or offline, along with pending changes when applicable. Previously opened canvases can be reopened offline when their cached app and board data remain available in that browser.

Drawing and editing can continue without a connection. Image uploads and comment additions or deletions are queued on the device and retried when connectivity returns. Pending work remains visible until it has synchronized.

Canvas history provides saved checkpoints for previewing and restoring earlier versions of a board.

## Choose who can participate

Canvases are private, with access managed by their owner.

| Role             | What it means                                                         |
| ---------------- | --------------------------------------------------------------------- |
| **Owner**        | Manages the canvas, invitations, and member permissions.              |
| **Editor**       | Creates and edits canvas content and posts comments.                  |
| **Viewer**       | Can see the canvas and incoming changes without editing its content.  |
| **Guest viewer** | Views one canvas through an expiring link without needing an account. |

Email invitations appear in the recipient's in-app Invitations menu, where they can accept or decline. An invitation sent before registration becomes available when the recipient signs up with the matching email address. Owners can cancel pending invitations and change or revoke member access.

Accounts include email verification and password recovery through emailed codes. Normal signup leads to a personal workspace; an existing canvas invitation can preserve its destination through the account flow.

### Administration

A separate restricted admin dashboard reports how many users are online, connected to canvases, and collaborating with other people. Administrator access is separate from ownership of an individual canvas.

## Export and revisit the work

| Format   | Purpose                                                                                      |
| -------- | -------------------------------------------------------------------------------------------- |
| **PNG**  | A raster image of the current view or a bounded whole-canvas export.                         |
| **SVG**  | A vector export of the whole canvas for reuse in other tools.                                |
| **PDF**  | A whole-canvas document for sharing and review.                                              |
| **JSON** | An editable backup of canvas content, including embedded images, that can be imported again. |

A board can remain an ongoing team workspace, be revisited through its history, or be exported when an idea is ready to share beyond the canvas.

**Status:** Preparing for public launch.
