# SyncTeam

A self-hostable, offline-first collaborative whiteboard for a small team. This repository implements the first working slice of [the PRD](SyncTeam-PRD.md): a real React canvas connected to an authenticated Node sync service and MongoDB, with concurrent text editing and offline recovery.

## Run on this Windows machine

Everything the project downloads or creates is confined to **`D:\SyncTeam`**. No global npm installation, Windows service, external database directory, or Docker installation is needed for native development.

From PowerShell in `D:\SyncTeam`:

```powershell
.\scripts\setup.ps1
.\scripts\dev.ps1
```

Open **http://localhost:5173** to see the public homepage and a preview of SyncTeam. The top-right **Create a canvas**, **Sign up**, and **Sign in** actions open the existing account flow. Signed-in users can open their workspace at `/dashboard`; creating a canvas from the homepage preserves that intent through registration or sign-in.

Use **Share canvas** to invite someone by email. The invitation appears in their top-right **Invitations** menu with a badge and a popup; they choose **Accept invitation** or **Decline**. Invitations can be sent before registration and appear after the recipient signs up with that email. Access is granted only after acceptance. Owners can see and cancel pending invitations. The inbox refreshes every five seconds and on focus/reconnect. This is an in-app invitation; no email is sent. Existing shareable invite links still join a board after authentication.

The setup script downloads a portable Node 22 runtime and checks its SHA-256 hash against Node's release manifest, installs local npm workspaces, and creates a random JWT secret in `.env`. The first development launch downloads MongoDB 7.0.24 into the local cache. MongoDB runs as a child process and keeps its WiredTiger database in `.data/mongo`; this is persistent storage despite the development launcher library's `MongoMemoryServer` name.

Stop with **Ctrl+C**. Do not run two native launchers against `.data/mongo` simultaneously.

In the canvas, select an object to change its fill, text color, or stroke using the properties panel. The palette follows the selected object: Fill for shapes, Text for text boxes, and Stroke for pen/lines/connectors. Custom colors are available too. To set a new tool's color, select the tool first. On phones, tap **Style** to open these controls. See the [canvas feature audit](docs/canvas-feature-audit.md) for tested controls and known unfinished features.

To test the built application, including reopening it without a network connection:

```powershell
.\scripts\preview.ps1
```

This uses the same local database and port, so stop the development launcher first. The service worker is enabled in the production build. Development mode retains the document in IndexedDB but requires the Vite server to reload the app shell.

If MongoDB already runs **inside this workspace**, set `MONGODB_EXTERNAL=1` and configure `MONGODB_URI` in `.env` to use it instead of starting the bundled development instance.

## Current capabilities

- Email/password accounts, bcrypt hashes, 15-minute access tokens, rotating httpOnly refresh cookies, and refresh-family reuse detection.
- A responsive public homepage, separate signup/sign-in routes, preserved create-canvas intent, and a signed-in workspace.
- Board creation, rename, archive, deletion, membership management, editor/viewer roles, and hashed, expiring invite links.
- Email-bound in-app invitations with a top-right inbox, notification popup/count badge, accept/decline, pre-signup delivery, and owner cancellation.
- A Konva infinite canvas with pan/zoom, culling, shape and flowchart tools, freehand drawing, text, sticky notes, selection, marquee selection, resize/rotation, layering, duplication, and internal cross-board copy/paste.
- `Y.Map` fields and `Y.Text` labels, binary Yjs V2 updates, state-vector reconnect, 16 ms local batching, bounded frame chunking, and per-user undo/redo.
- Live presence, cursors, selections, a server-enforced four-person editor cap, and read-only viewers.
- IndexedDB local persistence, visible pending-change counts, automatic reconnect, and production app-shell caching for offline reload.
- MongoDB journal writes before acknowledgement, append-only update replay, automatic checkpoints, and idle room eviction.
- PNG export of the current view, SVG export, and JSON export of the local copy.
- Health/readiness endpoints, structured logs without session secrets, Prometheus metrics, an OpenAPI description, Docker recipes, and a CI workflow.

This is an initial implementation, **not the completion of every PRD requirement**. See [implementation status](docs/implementation.md) for the remaining work and known limits.

## Workspace layout

For Git/GitHub commands on this machine, initialize the workspace-local tools and configuration:

```powershell
. .\scripts\github-env.ps1
git status
```

Portable tools, Git configuration, and GitHub CLI state stay in the ignored `.tools`/`.cache` folders. The repository excludes `.env` files (except `.env.example`), local databases, dependencies, build outputs, caches, and browser profiles.

```text
apps/web/             React 18 + Vite + Konva editor and custom offline provider
apps/api/             Express authentication, boards, members, invites, OpenAPI
apps/sync/            Native ws service, room lifecycle, MongoDB journal
packages/shared/      Yjs canvas model, geometry, validation, wire framing
packages/server/      Database setup, JWT helpers, permissions, logging, Redis
tests/                Auth/API/WebSocket, CRDT convergence, geometry/protocol tests
scripts/              Workspace-scoped setup, launchers, browser verification
infra/                Nginx and Prometheus configuration
.tools/               Portable Node and npm prefix (ignored)
.cache/               npm, MongoDB, Vite, Chromium, verification artifacts (ignored)
.tmp/                 All project temporary files and test databases (ignored)
.data/mongo/          Persistent native development database (ignored)
```

## Quality checks

Always initialize the scoped environment before running npm manually:

```powershell
. .\scripts\env.ps1
npm.cmd run check

# Larger deterministic, four-replica randomized convergence run:
$env:CONVERGENCE_RUNS='10000'
npm.cmd run test:convergence

# Browser verification, with the app already running:
node.exe node_modules/playwright/cli.js install chromium
node.exe scripts/browser-smoke.mjs

# Homepage, registration redirects, and two-user invitation inbox checks:
node.exe scripts/browser-home-invites.mjs

# Line/pen transforms, connector labels, SVG fidelity, and fit-to-content:
node.exe scripts/browser-canvas-fixes.mjs

# Three simultaneous accounts, same-object/text edits, offline merge and reload:
node.exe scripts/browser-three-users.mjs

# Include offline refresh when running the production preview:
$env:TEST_OFFLINE_RELOAD='1'
node.exe scripts/browser-smoke.mjs
```

The browser harness opens two isolated contexts, creates its own accounts and board, edits through the UI, disconnects one user, verifies convergence and durable reload, and captures desktop/mobile screenshots in `.cache/verification`. Browser binaries and temporary profiles stay in the workspace. Integration tests use their own temporary MongoDB database, separate from `.data/mongo`.

## Endpoints and configuration

Native defaults: web `5173`, API `4000`, sync `4001`, MongoDB `27017`. Use the exact configured `WEB_ORIGIN` (`http://localhost:5173` by default); other origins are rejected.

API documentation: `GET /api/v1/openapi.json`. API and sync each expose `/healthz`, `/readyz`, and `/metrics` on their own port. Metrics are not routed publicly by Nginx. Access tokens live in browser memory, and single-use 30-second tickets authenticate WebSocket upgrades without placing access tokens in URLs.

`REDIS_URL` is optional for the native single-node setup. When configured, the sync service uses Redis pub/sub, cross-node presence, and atomic editor leases. Distributed operation is implemented but has **not yet been exercised against a real Redis server** on this machine.

## Docker

The repository includes a base Compose file, development and production overrides, two server build targets, an Nginx static-web target, and an optional Prometheus profile. Container data mounts use `.data/docker` beneath the project.

**Docker has not been installed or run here.** Docker normally stores its images, build cache, and virtual disk outside a repository. To honor the workspace-only storage requirement, do not use these recipes on this machine unless Docker's own storage has first been configured to remain under `D:\SyncTeam`. Use the native scripts above instead.

On an appropriately configured deployment host:

```sh
docker compose up --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
docker compose up --scale sync=3
docker compose --profile observability up
```

Set a strong `JWT_SECRET` and `PUBLIC_ORIGIN`. The Compose application is at port `8080`. Public production deployment still needs TLS termination, database authentication/replication, tested Redis failure recovery, and the remaining hardening described in the status document.

Read [architecture and protocol](docs/architecture.md) for the durability contract, concurrency model, and current scaling tradeoffs.
