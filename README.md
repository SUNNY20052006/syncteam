# SyncTeam

**Think out loud. Make it together.**

[Open SyncTeam](https://syncteam-kyup.onrender.com) · [Hosted acceptance and current limits](docs/hosted-deployment-2026-12-22.md)

The [proposed real-time collaboration architecture](docs/real-time-collaboration.md) targets remote canvas updates below 200 ms at p95 using temporary previews, frame interpolation and separately confirmed saves. Hosted validation is pending.

SyncTeam is an online collaborative whiteboard for small teams to brainstorm, explain ideas, and turn plans into diagrams. Teammates share one infinite canvas, combining drawings, text, sticky notes, images, and flowcharts while seeing each other's work in real time.

It is designed for students, developers, designers, and project teams who need a shared visual workspace for planning, discussion, and review.

![Three teammates collaborating on the current SyncTeam canvas, with shared shapes, text, selections and live cursors](docs/images/readme/three-person-canvas.png)

Screenshots show demonstration accounts and sample canvases.

## Try an idea before signing in

The public homepage introduces the shared canvas through an interactive preview. Visitors can select, move and resize its existing objects to get a feel for working with ideas visually. The preview resets on reload; personal and shared work lives in a signed-in canvas.

Sign up and Sign in lead into the account flow. When email verification is required, a dedicated code-entry page confirms the six-digit code sent to the person's inbox before opening their workspace.

![SyncTeam's current homepage with its interactive canvas preview and paper-and-ink design](docs/images/readme/homepage.png)

## From a workspace to a shared canvas

After signing in, each person has a dashboard for their canvases and invitations. The New canvas action opens a blank board, or a team can start from one of three editable templates:

- **Brainstorm:** Sticky notes for exploring a problem, trying alternatives and finding a direction.
- **Flowchart:** Connected shapes and arrows for explaining a process or decision.
- **Sprint planning:** To do, Doing and Done columns with movable task notes.

One template takes the spotlight while the other two stay alongside it. The featured template changes on each dashboard visit, including after returning from a canvas. Templates become ordinary editable canvases, with the same saving, sharing and recovery behavior as blank boards.

Saved canvases appear below the templates, with actual artwork thumbnails, theme-colored preview backgrounds and white title panels. Custom canvas backgrounds retain their own colors. Horizontal scrolling and page arrows browse larger collections, a page indicator shows the current position, and faded neighboring cards hint at more work nearby. Hovering a card lifts its foreground artwork.

Workspaces group related boards. Search, recently opened and archived views, renaming, and canvas options help keep projects organized. Invitations live in the sidebar, and the profile menu holds account settings and sign-out.

Sharing happens per canvas: access to one board does not expose other unshared boards in the same workspace.

![The redesigned SyncTeam dashboard with rotating templates, saved-canvas thumbnails, search, invitations and page controls](docs/images/readme/dashboard.png)

[See the dashboard on a phone](docs/images/readme/dashboard-mobile.png).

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

Account settings also supports linked Google and GitHub identities. Provider sign-in is available when configured for the website, and a linked identity returns to the same account and saved canvases. Already-linked providers are shown as connected rather than offered for linking again.

### Administration

A separate restricted admin dashboard reports how many users are online, connected to canvases, and collaborating with other people. Administrator access uses browser-bound enrollment and invitations for additional administrators; it is separate from ownership of an individual canvas.

## Export and revisit the work

| Format   | Purpose                                                                                      |
| -------- | -------------------------------------------------------------------------------------------- |
| **PNG**  | A raster image of the current view or a bounded whole-canvas export.                         |
| **SVG**  | A vector export of the whole canvas for reuse in other tools.                                |
| **PDF**  | A whole-canvas document for sharing and review.                                              |
| **JSON** | An editable backup of canvas content, including embedded images, that can be imported again. |

A board can remain an ongoing team workspace, be revisited through its history, or be exported when an idea is ready to share beyond the canvas.

## What powers the workspace

| Layer                                  | Responsibility                                                                                             |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **React and Konva**                    | Render the interface, canvas objects, selection and editing controls.                                      |
| **Yjs**                                | Merge concurrent document changes and character-level text edits.                                          |
| **Express and native WebSockets**      | Handle accounts, board access, invitations, live updates and participant presence.                         |
| **MongoDB**                            | Persist account and board records, committed update journals and history checkpoints.                      |
| **IndexedDB and the cached app shell** | Retain previously opened work and pending changes through a disconnect.                                    |
| **Optional Redis coordination**        | Route collaboration events and coordinate shared state across server instances in the distributed profile. |

The warm canvas surface, clear ink outlines and consistent controls carry across the homepage, account pages, dashboard and editor. The website adapts to narrower screens while preserving the same shared documents and permission model.

**Status:** Preparing for public launch. Screenshots and verification use isolated demonstration environments; public-hosting capacity, live identity-provider configuration and dependency-audit follow-ups remain. See the [implementation status](docs/implementation.md), [verification record](docs/verification.md) and [QA report](docs/qa-audit-2026-12-18.md) for measured behavior and current limits.
