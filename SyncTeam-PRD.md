# SyncTeam: Real-Time Collaborative Infinite Canvas
## Product Requirements Document (PRD)

**Author:** Snehadri | **Version:** 1.0 (Draft) | **Date:** October 28, 2026 | **Working title:** SyncTeam

---

## 1. Overview

### 1.1 Problem
Small teams brainstorm, sketch flowcharts, and write notes in separate tools, then lose time syncing them. Existing whiteboards (Miro, FigJam, Canva Whiteboards) solve this, but they are closed products. This project builds a focused, open, self-hostable alternative for small teams.

### 1.2 Vision
A web app where a team of up to 4 people opens one shared infinite canvas and works on it at the same time. Draw, write text, place shapes, and build flowcharts. Every change appears on every teammate's screen almost instantly, and nothing is ever lost.

### 1.3 Project intent
This is a backend-first portfolio project. The UI must be good enough to demo, but the engineering weight sits in the real-time sync engine, persistence, scalability design, security, observability, and Docker-based deployment. Every decision in this document is made to be defensible in a system design interview.

### 1.4 Core scenario
1. Person A opens a board and starts drawing and typing.
2. Person B joins, sees A's work immediately, and edits A's text and moves A's shapes.
3. Person C joins and adds a flowchart. A and B see each stroke and edit as it happens.
4. Anyone goes offline briefly, comes back, and the board converges to the same state for everyone with no lost work.

---

## 2. Goals and Non-Goals

### Goals
- **G1:** Real-time multi-user editing with perceived latency under 150 ms on a normal connection.
- **G2:** Conflict-free concurrent editing: two people editing the same object never corrupt or lose data.
- **G3:** Durable boards: a server crash or restart loses at most a few seconds of edits (target: zero).
- **G4:** Production-grade architecture: stateless services, horizontal scalability path, auth, rate limiting, logging, metrics, CI/CD, containerized deployment.
- **G5:** A Canva/Miro-like editing experience: infinite pan/zoom canvas, freehand drawing, text, shapes, flowchart connectors.
- **G6:** Measurable, publishable performance numbers (load test results) that can go on a resume.

### Non-Goals (v1)
- Large teams or public boards with hundreds of concurrent users (design for it, do not build for it).
- Video/voice calling.
- Native mobile apps (responsive web with touch support only).
- Full Canva feature parity (templates marketplace, brand kits, image editing, AI features).
- Billing, subscriptions, enterprise SSO.

---

## 3. Users and Personas

| Persona | Description | Needs |
|---|---|---|
| **Team member** | Student/dev/designer in a team of 2–4 | Fast shared canvas, simple tools, sees teammates live |
| **Board owner** | Creates the board and invites others | Invite by link/email, control who can edit, manage members |
| **Viewer** (optional role) | Mentor or stakeholder | Read-only access, can follow a teammate's cursor |

---

## 4. Key Product and Technical Decisions

| Area | Decision | Rationale |
|---|---|---|
| Stack | **MERN**: MongoDB, Express, React, Node.js (TypeScript throughout) | Requested; TypeScript adds type-safe shared protocol definitions |
| Concurrency model | **CRDT using Yjs** (Y.Map for canvas objects, Y.Text for text content) | Conflict-free merges, offline tolerance, compact binary updates; avoids building Operational Transform from scratch |
| Transport | **WebSocket** (native `ws` or Socket.IO) carrying binary Yjs updates; REST for everything non-realtime | Low latency, bidirectional; REST keeps CRUD simple and cacheable |
| Realtime server | Custom Node.js sync service (stateless apart from in-memory room docs), built on Yjs protocol | Shows real backend work, rather than using a hosted service |
| Horizontal scaling | **Redis** pub/sub + room-to-node routing | Lets multiple sync nodes serve the same board; also used for presence and rate limits |
| Persistence | **MongoDB**: snapshots plus append-only update log, with periodic compaction | Durable, replayable, enables version history |
| Rendering | HTML5 Canvas via **Konva** (react-konva) or a custom renderer, with viewport culling | Handles thousands of objects at 60 fps; a Konva-based editor keeps frontend effort manageable |
| Deployment | **Docker** + docker-compose (dev and prod), Nginx reverse proxy, GitHub Actions CI | Requested; reproducible environments |

> **Why CRDT over a simple "last write wins" broadcast?** With last-write-wins, two people editing the same text box means one person's edit silently disappears. A CRDT guarantees every replica converges to the same state, regardless of the order updates arrive. This is the single most important design choice in the project and the best interview talking point.

---

## 5. Functional Requirements

Priority: **P0** = must ship in v1, **P1** = should ship, **P2** = nice to have.

### 5.1 Authentication and accounts

| ID | Requirement | Priority |
|---|---|---|
| FR-A1 | Sign up and log in with email and password (hashed with Argon2 or bcrypt) | P0 |
| FR-A2 | Short-lived JWT access token plus rotating refresh token in an httpOnly cookie | P0 |
| FR-A3 | OAuth login (Google, GitHub) | P1 |
| FR-A4 | Email verification and password reset | P1 |
| FR-A5 | Guest access to a board via a secret invite link (display name only) | P2 |

### 5.2 Workspaces, boards, and membership

| ID | Requirement | Priority |
|---|---|---|
| FR-B1 | Create, rename, list, archive, and delete boards | P0 |
| FR-B2 | A board has an owner and up to **4 concurrent editors** (hard cap enforced server-side) | P0 |
| FR-B3 | Invite members by link or email; roles: owner, editor, viewer | P0 |
| FR-B4 | Board dashboard with thumbnails and last-edited time | P1 |
| FR-B5 | Teams/workspaces grouping multiple boards | P2 |

### 5.3 Infinite canvas

| ID | Requirement | Priority |
|---|---|---|
| FR-C1 | Infinite pan (drag, trackpad, space+drag) and zoom (wheel, pinch, 10% to 400%) | P0 |
| FR-C2 | Viewport culling: only objects in view are rendered | P0 |
| FR-C3 | Selection: click, shift-click, marquee select, multi-select move/resize/rotate | P0 |
| FR-C4 | Layering: bring to front, send to back | P0 |
| FR-C5 | Grouping/ungrouping, duplicate, copy/paste (also across boards) | P1 |
| FR-C6 | Snap-to-grid and smart alignment guides | P1 |
| FR-C7 | Minimap | P2 |

### 5.4 Drawing, text, and shape tools

| ID | Requirement | Priority |
|---|---|---|
| FR-T1 | Freehand pen with color, thickness, opacity; strokes smoothed and stored as simplified point arrays | P0 |
| FR-T2 | Eraser (object eraser at minimum) | P0 |
| FR-T3 | Text tool: click to add text box, rich basics (bold, italic, size, color, alignment), **concurrent character-level editing by multiple users** | P0 |
| FR-T4 | Basic shapes: rectangle, rounded rectangle, ellipse, triangle, diamond, line, arrow; fill, stroke, and border styling | P0 |
| FR-T5 | Sticky notes | P1 |
| FR-T6 | Image upload and placement (stored in object storage, not in MongoDB) | P1 |
| FR-T7 | Highlighter, laser pointer (ephemeral, not persisted) | P2 |

### 5.5 Flowchart support

| ID | Requirement | Priority |
|---|---|---|
| FR-F1 | Flowchart node library: process, decision, start/end, input/output, database, document | P0 |
| FR-F2 | **Connectors** that attach to node anchor points (top, right, bottom, left) and follow the node when it moves | P0 |
| FR-F3 | Connector styles: straight, elbow (orthogonal), curved; arrowheads; text labels on connectors | P0 |
| FR-F4 | Double-click a node to edit its label (collaboratively) | P0 |
| FR-F5 | Deleting a node cleans up or detaches attached connectors consistently across all clients | P0 |
| FR-F6 | Auto-layout (tidy tree or layered layout) for selected nodes | P2 |

### 5.6 Real-time collaboration

| ID | Requirement | Priority |
|---|---|---|
| FR-R1 | All canvas edits propagate to every connected collaborator in near real time | P0 |
| FR-R2 | Concurrent edits to different objects and to the same object merge without data loss | P0 |
| FR-R3 | **Presence**: list of online collaborators with colored avatars | P0 |
| FR-R4 | **Live cursors** with names, throttled and ephemeral (not stored) | P0 |
| FR-R5 | Show which object each user has selected or is currently editing | P1 |
| FR-R6 | Automatic reconnection with exponential backoff; local edits made while offline sync on reconnect | P0 |
| FR-R7 | Connection status indicator (online, reconnecting, offline with unsynced changes) | P0 |
| FR-R8 | Follow mode: view follows another user's viewport | P2 |
| FR-R9 | Per-user undo/redo that only reverts that user's own actions (Yjs UndoManager with per-user origin) | P0 |

### 5.7 Persistence, history, and export

| ID | Requirement | Priority |
|---|---|---|
| FR-H1 | Board state auto-saved with no manual save button | P0 |
| FR-H2 | Version history: periodic snapshots, view and restore earlier versions | P1 |
| FR-H3 | Export to PNG and SVG; PDF for P2 | P1 |
| FR-H4 | Import/export board as JSON | P2 |
| FR-H5 | Comments pinned to canvas positions | P2 |

### 5.8 Offline editing and reconnect sync

A user who loses connection keeps working, and everything they did appears on every teammate's canvas within about one second of reconnecting. They also receive everything their teammates changed while they were away.

**Example:** Person A draws a circle. Person B goes offline, then draws the radius line on that circle. B sees the radius on their own screen immediately. The moment B is back online, the radius appears on A's and C's canvases, attached to the circle, with no action from anyone.

| ID | Requirement | Priority |
|---|---|---|
| FR-O1 | Editing never blocks while offline: every tool keeps working against the local copy of the board | P0 |
| FR-O2 | Offline edits are saved on the device (IndexedDB), so closing or refreshing the tab does not lose them | P0 |
| FR-O3 | On reconnect, queued edits upload automatically and appear on every connected collaborator's canvas within 1 s, with no manual sync step | P0 |
| FR-O4 | On reconnect, the returning user also receives everything teammates changed while they were away | P0 |
| FR-O5 | Offline edits merge with simultaneous online edits, including edits to the same object, with no data loss on either side | P0 |
| FR-O6 | Status indicator: "Offline, changes saved on this device" with a pending-change count, then "All changes synced" after reconnect | P0 |
| FR-O7 | If a teammate deleted an object while the user was offline, the user's new objects that referenced it are kept and their connectors become detached, never silently dropped | P1 |
| FR-O8 | If the user's access was revoked while offline, the server rejects the sync, the user is told, and they can export their local copy | P1 |
| FR-O9 | At least 1 hour of offline editing (about 5,000 operations) merges cleanly on reconnect; 24 hours is a stretch goal | P1 |
| FR-O10 | Teammates briefly see a highlight on objects that just arrived from a reconnecting user | P2 |

---

## 6. Real-Time Sync Design Requirements

This section is the core of the project.

### 6.1 Data model on the canvas (Yjs document)
- `objects`: `Y.Map<id, Y.Map>`: each canvas object (stroke, shape, text, connector) stored by unique ID with fields (type, x, y, w, h, rotation, style, z-index, and so on).
- `order`: `Y.Array<id>` for z-ordering.
- Text content inside text boxes and node labels: `Y.Text` for character-level merging.
- Connectors store `fromId`, `toId`, and anchor names rather than absolute coordinates, so they stay correct when nodes move.

### 6.2 Sync protocol
1. Client connects: `wss://host/ws?boardId=...` with the access token. The server validates the token, checks board membership and the 4-user cap, then joins the client to the board's room.
2. **Sync step 1/2:** client and server exchange Yjs state vectors; the server sends only the missing updates.
3. **Incremental updates:** each local change produces a small binary Yjs update, sent immediately (batched at about 16 ms frames) and broadcast by the server to the other clients in the room.
4. **Awareness channel** (cursor, selection, name, color): separate ephemeral messages, throttled to about 20 per second, never persisted.
5. Server applies each update to its in-memory Yjs doc, appends it to the update log, and publishes it on Redis so other sync nodes can forward it.

### 6.3 Performance techniques to implement
- Update batching and debouncing of rapid events (for example, pen strokes stream as point batches rather than per pixel).
- Stroke simplification (Ramer–Douglas–Peucker) before committing long strokes.
- Binary encoding (Yjs v2 updates) and optional permessage-deflate compression.
- Backpressure handling: drop or coalesce awareness messages for slow clients.
- Optimistic local rendering: the local user never waits for the server.

### 6.4 Persistence strategy
- Append each update to `board_updates` (small documents, or batched every 200–500 ms).
- **Compaction:** after N updates or T seconds of inactivity, merge into a single snapshot document and prune the log.
- On room open, the server loads the latest snapshot plus subsequent updates. On last client disconnect, it flushes and evicts the room from memory after a grace period.
- Version history is built from labeled snapshots (for example, every 10 minutes of active editing).

### 6.5 Offline-first sync design

Each client holds a full local copy of the board, so going offline changes nothing about editing; only delivery is deferred. This is how FR-O1 to FR-O10 are met:

- **Local persistence:** the Yjs document is saved to IndexedDB on every change, so offline edits survive a refresh or a browser crash.
- **Reconnect trigger:** the client retries on the browser's `online` event, when the tab regains focus, and on an exponential backoff with jitter. The user does nothing.
- **Catch-up handshake:** client and server exchange state vectors. The client uploads only the updates the server lacks (the offline edits) and downloads only what it missed. Live updates resume after this step.
- **Safe to resend:** Yjs updates are idempotent, so a retry after a dropped connection never duplicates an object.
- **Merging:** the radius line stores `fromId` and an anchor name instead of absolute coordinates, so it stays attached to the circle even if a teammate moved it meanwhile. A property change, such as B resizing the circle offline while A moves it, merges field by field and keeps both.
- **Large catch-ups:** a long offline session is split into chunks under the maximum WebSocket frame size, and reconnect catch-up gets its own rate-limit allowance so it is not rejected as abuse.
- **Authorization:** on reconnect the server re-validates the token and the user's board role before accepting any queued update.
- **Fan-out:** once accepted, the update is persisted and broadcast to every client and sync node exactly like a live edit, which is why teammates see offline work within 1 s.

---

## 7. Non-Functional Requirements

| Category | Target |
|---|---|
| **Latency** | Edit-to-remote-render p50 < 80 ms, p95 < 150 ms (same region) |
| **Frame rate** | 60 fps pan/zoom with 2,000 objects; usable at 10,000 |
| **Capacity (v1 design point)** | 4 editors per board; 100+ concurrent boards per single sync node (4 users each, so 400+ sockets) validated by load test |
| **Scale path** | Documented and prototyped: 2+ sync nodes behind a load balancer via Redis; supports 1,000 concurrent boards |
| **Durability** | RPO under 5 seconds on crash; zero loss on graceful shutdown |
| **Availability** | Target 99.9% for the deployed demo; health checks and auto-restart |
| **Consistency** | Strong eventual consistency: all clients converge to identical state |
| **Security** | OWASP Top 10 reviewed; see Section 11 |
| **Browser support** | Latest Chrome, Edge, Firefox, Safari |
| **Accessibility** | Keyboard shortcuts for main tools; sufficient color contrast in UI chrome |

---

## 8. System Architecture

### 8.1 High-level diagram

```
 Browser (React + Konva + Yjs)
   |  HTTPS (REST)            |  WSS (binary Yjs + awareness)
   v                          v
 +------------------ Nginx (TLS, reverse proxy, WS upgrade) ------------------+
   |                                    |
   v                                    v
 API Service (Express)           Sync Service (Node + ws + Yjs)  x N
  auth, boards, members,          rooms, auth on connect,
  invites, export, uploads        apply/broadcast/persist updates
   |        |                         |            |
   |        |                         |       Redis pub/sub
   v        v                         v       (cross-node fanout,
 MongoDB  Object storage         MongoDB       presence, rate limits)
 (users,  (images, exports)      (updates, snapshots)
 boards)
```

### 8.2 Components

| Component | Responsibility | Scaling notes |
|---|---|---|
| **Client (React, TypeScript)** | Rendering, tools, local Yjs doc, offline queue (IndexedDB), reconnection | Static assets served via Nginx/CDN |
| **API Service (Express)** | Auth, users, boards, membership and roles, invites, thumbnails, export, asset upload signing | Stateless; scale horizontally |
| **Sync Service (Node.js)** | WebSocket rooms, Yjs document hosting, permission checks, update persistence, awareness relay | Stateful per room; shard by `boardId` using consistent hashing or Redis room ownership |
| **MongoDB** | Users, boards, memberships, update log, snapshots, version metadata | Replica set in production profile |
| **Redis** | Pub/sub between sync nodes, presence, rate limiting, refresh-token revocation list, short-lived caches | Single instance for v1, Sentinel documented |
| **Object storage** | Uploaded images and exported files (MinIO locally, S3-compatible in prod) | Signed URLs |
| **Nginx** | TLS termination, routing `/api` and `/ws`, gzip, security headers, rate limiting | |

### 8.3 Life of an edit
1. User B drags a rectangle. The local Yjs doc updates and the canvas re-renders instantly.
2. Yjs emits a binary update. The client sends it over the WebSocket.
3. The sync node checks that B has editor rights and passes rate limits, then applies the update to its in-memory doc.
4. The node broadcasts to the other sockets in the room (A and C) and publishes to Redis for other nodes.
5. The node buffers the update and writes it to MongoDB in the next batch.
6. A's and C's clients apply the update; Konva re-renders the changed object. Target: under 150 ms end to end.

### 8.4 Failure handling

| Failure | Behavior |
|---|---|
| Client loses connection | Keeps editing locally; queues updates; resyncs via state vectors on reconnect |
| Sync node crashes | Clients reconnect (possibly to another node); room is rebuilt from MongoDB snapshot plus log; at most the last un-flushed batch is re-sent by clients, and Yjs deduplicates it |
| Redis unavailable | Single-node rooms continue to work; cross-node fanout degrades; alerts fire |
| MongoDB slow | Writes buffered with bounded queue and backpressure; metrics and alerts |

---

## 9. Data Model (MongoDB)

```
users          { _id, email (unique), passwordHash, displayName, avatarColor, createdAt }
boards         { _id, ownerId, title, thumbnailUrl, createdAt, updatedAt, archived, maxEditors: 4 }
memberships    { _id, boardId, userId, role: owner|editor|viewer, invitedBy, joinedAt }   // unique (boardId, userId)
invites        { _id, boardId, tokenHash, role, expiresAt, maxUses, usedCount }
board_updates  { _id, boardId, seq, update: BinData, clientId, createdAt }               // index (boardId, seq)
board_snapshots{ _id, boardId, upToSeq, state: BinData, label?, createdBy?, createdAt }
refresh_tokens { _id, userId, tokenHash, family, expiresAt, revokedAt }                  // TTL index
audit_logs     { _id, boardId, userId, action, meta, createdAt }                         // optional
```

**Indexes:** `memberships(boardId,userId)` unique, `memberships(userId)`, `board_updates(boardId,seq)`, TTL indexes on invites and refresh tokens.

---

## 10. API Surface

### 10.1 REST (versioned under `/api/v1`)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Account and session management |
| GET/POST | `/boards` | List and create boards |
| GET/PATCH/DELETE | `/boards/:id` | Read, rename, delete a board |
| GET/POST/DELETE | `/boards/:id/members` | Manage members and roles |
| POST | `/boards/:id/invites` and `/invites/:token/accept` | Create and redeem invite links |
| GET | `/boards/:id/versions`, POST `/boards/:id/versions/:vid/restore` | Version history |
| POST | `/boards/:id/assets/upload-url` | Signed upload URL for images |
| GET | `/boards/:id/export?format=png\|svg` | Export |
| GET | `/healthz`, `/readyz`, `/metrics` | Ops endpoints |

All endpoints: request validation (Zod), consistent error format, pagination, and OpenAPI (Swagger) documentation.

### 10.2 WebSocket message types
`sync` (state vector exchange), `update` (Yjs binary update), `awareness` (cursor, selection), `error` (permission or rate-limit denial), `ping/pong` (keepalive and latency measurement).

---

## 11. Security Requirements

- Passwords hashed (Argon2id or bcrypt with a sensible work factor); never logged.
- JWT access tokens (about 15 min) plus rotating refresh tokens with reuse detection.
- Authorization checked on **every** WebSocket connection and on each update (role-based: viewers cannot write).
- Strict input validation on all REST payloads and on WebSocket message size and shape (max update size, max objects per board, max text length).
- Rate limiting: per-IP on auth routes, per-user on REST, per-connection on WebSocket messages (token bucket in Redis).
- CORS allowlist, Helmet security headers, CSRF protection for cookie flows, Origin check on WebSocket upgrade.
- Invite tokens are random, hashed at rest, expiring, and use-limited.
- NoSQL injection protection (schema validation, sanitization); dependency scanning in CI.
- Secrets only through environment variables or Docker secrets; none committed.

---

## 12. Observability and Operations

- **Structured logging** (pino) with request IDs and board IDs.
- **Metrics** (Prometheus): active rooms, active sockets, update throughput, update size, broadcast latency histogram, persistence queue depth, compaction duration, error rates.
- **Dashboards** (Grafana) bundled in the docker-compose "observability" profile.
- **Health checks:** liveness and readiness probes used by Docker healthchecks.
- **Graceful shutdown:** stop accepting connections, flush room buffers to MongoDB, then exit.
- **Alerting rules** documented (for example, p95 broadcast latency above 300 ms, persistence queue above threshold).

---

## 13. Testing and Quality

| Layer | Approach |
|---|---|
| Unit | Jest or Vitest for services, auth, permission logic, geometry and connector math |
| Integration | Supertest against API with a test MongoDB (Testcontainers); WebSocket integration tests with multiple simulated clients |
| Convergence tests | Randomized concurrent-edit simulations: N clients apply random operations with random delays and reordering; assert all docs end identical |
| Load tests | **k6** (WebSocket scenario) and/or Artillery: ramp to 100+ boards by 4 users; record p50/p95/p99 latency, CPU, memory; commit the results to the repo |
| E2E | Playwright with two or three browser contexts editing the same board |
| CI | GitHub Actions: lint, typecheck, tests, build images, vulnerability scan, push to registry |
| Offline and reconnect | Integration and Playwright tests: disconnect a client, edit, reconnect, and assert every other client shows the edits; also flap the network repeatedly and throttle bandwidth |

**Coverage goal:** above 80% on backend services; all sync-critical paths covered by convergence tests.

---

## 14. Docker and Deployment

### 14.1 Containers
- `client`: multi-stage build, static assets served by Nginx
- `api`: Node.js (Express), non-root user, slim base image
- `sync`: Node.js WebSocket service (can run multiple replicas)
- `mongo`: MongoDB (replica set in prod profile)
- `redis`: Redis
- `nginx`: reverse proxy and TLS
- `minio` (dev) / S3-compatible storage (prod)
- Optional profile: `prometheus`, `grafana`

### 14.2 Requirements
- `docker compose up` brings up the complete stack locally with seed data.
- Separate `docker-compose.dev.yml` (hot reload) and `docker-compose.prod.yml` (optimized images, resource limits, restart policies, healthchecks).
- Multi-stage Dockerfiles, `.dockerignore`, pinned image versions, non-root users, read-only filesystems where possible.
- `docker compose up --scale sync=3` demonstrates multi-node operation through Redis.
- Deploy the live demo to a single VPS (or a free-tier cloud VM) behind Nginx with Let's Encrypt TLS.

---

## 15. Frontend Requirements Summary

- React 18 with TypeScript, Vite build; state split into the Yjs document (shared) and Zustand or Redux (local UI state).
- Canvas rendering with Konva (layered stage: static layer, active layer, overlay for cursors and selection).
- Tool architecture: each tool (pen, text, shape, connector, select, eraser) as a self-contained state machine.
- Keyboard shortcuts (V select, P pen, T text, R rectangle, C connector, Ctrl+Z/Y, Delete, Ctrl+C/V, space-pan).
- Local-first: IndexedDB persistence (y-indexeddb) so a refresh never loses unsynced edits.
- Clean, minimal UI: left toolbar, top bar (board title, share, presence avatars), right properties panel, bottom zoom controls.

---

## 16. Milestones (suggested 10-week plan)

| Phase | Weeks | Deliverables |
|---|---|---|
| **0. Setup** | 1 | Monorepo (client, api, sync, shared), TypeScript config, ESLint, Dockerfiles, docker-compose skeleton, CI pipeline |
| **1. Auth and boards** | 2 | Auth with refresh rotation, board CRUD, membership and invites, OpenAPI docs, tests |
| **2. Canvas core** | 3–4 | Infinite pan/zoom, selection, pen, shapes, text (single-user), Yjs document model, viewport culling |
| **3. Realtime sync** | 5–6 | Sync service, WebSocket auth, Yjs sync protocol, presence and live cursors, reconnect and offline queue, MongoDB persistence with compaction |
| **4. Flowcharts** | 7 | Node library, anchored connectors, labels, consistent deletion behavior, per-user undo |
| **5. Hardening** | 8 | Rate limiting, validation, graceful shutdown, Redis fanout and multi-node, version history |
| **6. Quality and ops** | 9 | Convergence tests, k6 load tests, Prometheus and Grafana, security review |
| **7. Ship** | 10 | Production compose, TLS deploy, README with architecture diagrams, demo video, load test report, resume bullets |

**MVP cut line (if time is short):** Phases 0–3 plus basic connectors. Everything marked P1 or P2 can slip.

---

## 17. Success Metrics

| Metric | Target |
|---|---|
| Remote edit latency p95 | < 150 ms |
| Convergence test pass rate | 100% over 10,000+ randomized runs |
| Load test | 100 boards by 4 users (400 sockets) on one modest node with p95 latency < 200 ms |
| Data loss in crash test (kill -9 sync node) | 0 acknowledged edits lost; recovery under 5 s |
| Backend test coverage | > 80% |
| Cold start (`docker compose up` to usable app) | < 2 minutes |
| Demo | 3 real users editing one board together without a visible glitch |
| Offline edit sync | Edits made offline for 10+ minutes appear on all connected clients within 1 s of reconnect, in 100% of test runs |

---

## 18. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| CRDT learning curve | Delays Phase 3 | Prototype a two-client Yjs demo in week 1; use Yjs rather than writing a CRDT |
| Canvas performance with many objects | Poor UX | Viewport culling, layered rendering, object caching, benchmarks early |
| Rich text on a canvas is hard | Scope creep | Limit to basic formatting in v1; bind Y.Text to a simple custom editor or textarea overlay |
| Connector routing complexity | Delays Phase 4 | Ship straight and elbow connectors first; curved later |
| Scope too large for solo developer | Unfinished project | Strict P0/P1/P2 discipline; MVP cut line; backend quality takes priority over UI polish |
| MongoDB write amplification from many tiny updates | Slow or large DB | Batching, compaction, TTL on old logs |
| Cost of hosting live demo | Demo goes offline | Single small VPS, docker-compose, record a demo video as backup |

---

## 19. How This Reads on a Resume

Suggested bullets once the targets above are met (replace the numbers with your measured results):

- Designed and built a real-time collaborative infinite-canvas platform (MERN, TypeScript, Docker) supporting simultaneous multi-user drawing, rich text, and flowchart editing with sub-150 ms p95 sync latency.
- Implemented conflict-free concurrent editing with Yjs CRDTs over a custom WebSocket sync service; verified convergence with randomized multi-client simulation tests.
- Architected a horizontally scalable backend using Redis pub/sub fan-out, MongoDB snapshot and update-log persistence with compaction, and stateless REST services behind Nginx.
- Load-tested with k6 to 400 concurrent WebSocket connections on a single node; instrumented with Prometheus and Grafana; shipped via Dockerized CI/CD pipeline.
- Secured the system with refresh-token rotation, per-message authorization, validation, and token-bucket rate limiting.

**Interview talking points to prepare:** why CRDT instead of OT or last-write-wins; how rooms are sharded across nodes; what happens when a sync node dies mid-edit; how compaction keeps storage bounded; how you load tested and what the bottleneck was.

---

## 20. Open Questions

1. Build the renderer on Konva, or go fully custom on raw Canvas/WebGL for more control (more work, more to showcase)?
2. Native `ws` versus Socket.IO for the transport? (Native `ws` is leaner and shows more depth; Socket.IO gives reconnection and fallbacks for free.)
3. Is guest access (no account) required, or are logged-in users enough for v1?
4. Which cloud or VPS will host the live demo, and what is the budget?
5. Should the 4-user cap be a hard limit for all boards or a configurable plan-style setting?
