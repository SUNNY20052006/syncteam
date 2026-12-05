# SyncTeam

A self-hostable, offline-first collaborative whiteboard for a small team. This repository implements the first working slice of [the PRD](SyncTeam-PRD.md): a real React canvas connected to an authenticated Node sync service and MongoDB, with concurrent text editing and offline recovery.

For a zero-budget portfolio deployment, see [the free-tier assessment and setup](docs/free-tier-deployment.md). `npm run start:free` runs the built frontend, API and WebSockets in one process with one bounded validation worker, MongoDB image storage and no Redis requirement. The separate API/sync deployment remains available. Provider quotas and cold starts still apply; the report distinguishes local measurements from hosting estimates.

The selected [Render + Atlas architecture](docs/render-atlas-architecture.md) is implemented locally with retained validation, bounded caches and optional adaptive batching. The fixed 250 ms compact default remains until CPU/database promotion gates pass. See [verification](docs/verification.md) for measured three-editor browser latency and remaining gates; no public deployment or hosted subsecond claim has been made.

## Run on this Windows machine

Everything the project downloads or creates is confined to **`D:\SyncTeam`**. No global npm installation, Windows service, external database directory, or Docker installation is needed for native development.

From PowerShell in `D:\SyncTeam`:

```powershell
.\scripts\setup.ps1
.\scripts\dev.ps1
```

Open **http://localhost:5173** to see the public homepage and a preview of SyncTeam. The top-right **Create a canvas**, **Sign up**, and **Sign in** actions open the existing account flow. Signed-in users can open their workspace at `/dashboard`; creating a canvas from the homepage preserves that intent through registration or sign-in.

Use **Share canvas** to invite someone by email. The invitation appears in their top-right **Invitations** menu, including if they sign up after it was sent. Access starts after acceptance. Owners can cancel pending invitations and change current members between **Can edit** and **Can view**. The inbox refreshes every five seconds and on focus/reconnect. Existing shareable invite links still join a board after authentication.

To deliver email, set `INVITE_FROM` and either `BREVO_API_KEY` for HTTPS delivery, `SMTP_URL`, or `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, and `SMTP_PASSWORD` in the private `.env`, then restart the API. HTTPS delivery works on hosting services that block SMTP; the sender must be approved by the email provider. `WEB_ORIGIN` is the address included in invitation and recovery emails. If the mail provider rejects an invitation, it remains in the app; inviting the same address again retries delivery.

Account verification is required by default. Signup and unverified sign-in open `/verify-email` with a six-digit code box. A correct code completes sign-in automatically and opens the dashboard or the originally requested canvas. No authenticated session or canvas access is granted before confirmation. A restricted, HttpOnly ten-minute cookie remembers the password check; opening the code in another browser or after that cookie expires requires the account password too. `/resend-verification` opens the same code form. Resends have a shared 60-second cooldown and replace the previous code. Five incorrect attempts lock a code; confirmation requests also have a shared account rate limit.

Forgot password sends a separate ten-minute code and opens `/reset-password` with fields for that code and a new password. A correct code changes the password, confirms inbox ownership, revokes old sessions and signs in automatically. New emails include a direct link to the appropriate code-entry page. See [email setup and verification](docs/email-verification.md). Restart the server and refresh an already open browser tab after updating; release builds also version their offline shell so a cached authentication page can update.

For a Gmail sender, enable Google 2-Step Verification and create an [app password](https://support.google.com/accounts/answer/185833). In a PowerShell terminal opened in this folder, run `. .\scripts\env.ps1`, then `.\scripts\configure-email.ps1 -SenderEmail you@gmail.com`. Enter the app password in its hidden prompt. The script saves private settings and checks SMTP authentication without sending mail. Do not paste passwords into chat or commit `.env`. Run the script again with the new sender when switching accounts; other providers can use the environment settings above.

Google/GitHub OAuth remains deferred and its buttons stay hidden without configured provider credentials. `/account` shows email verification status. Existing optional provider code requires provider registration and secrets before live use; no Google/GitHub sign-in is configured.

The [November 15 report](docs/remaining-work-report.md) records the remaining-feature implementation, measured tests, provider boundaries and outstanding capacity gates. It supersedes earlier missing-feature lists.

### Local admin access

If `.data/admin-owner-credentials.json` does not exist, run `. .\scripts\env.ps1` and `node.exe scripts/admin-credentials.mjs` from the project folder. Start or restart the local server, open `http://localhost:5173/admin/setup` in the browser profile you intend to keep, and enter the setup code and password from the private file. After setup, use username `owner` at `http://localhost:5173/admin` on that profile. Keep the credentials file private and use the configured hostname consistently.

The dashboard shows online, canvas-connected, and collaborating users. The owner can send a one-time admin invitation using SMTP, or open the prefilled email in their mail app. Recipients on other devices need a reachable `WEB_ORIGIN`.

The setup script downloads a portable Node 22 runtime, verifies its release checksum, installs workspace dependencies, and creates a JWT secret in `.env`. The native launcher runs a one-member MongoDB replica set and keeps its WiredTiger data in `.data/mongo`. Stop the old launcher before restarting against the same data directory.

Stop with **Ctrl+C**. Do not run two native launchers against `.data/mongo` simultaneously.

In the canvas, select an object to change its fill, text color, or stroke using the properties panel. The palette follows the selected object: Fill for shapes, Text for text boxes, and Stroke for pen/lines/connectors. Custom colors are available too. To set a new tool's color, select the tool first. On phones, tap **Style** to open these controls. See the [canvas feature audit](docs/canvas-feature-audit.md) for tested controls and known unfinished features.

To test the built application, including reopening it without a network connection:

```powershell
.\scripts\preview.ps1
```

This uses the same local database and port, so stop the development launcher first. The service worker is enabled in the production build. Development mode retains the document in IndexedDB but requires the Vite server to reload the app shell.

If MongoDB already runs **inside this workspace**, set `MONGODB_EXTERNAL=1` and configure `MONGODB_URI` in `.env` to use it instead of starting the bundled development instance.

The launcher waits for the bundled database to become a writable replica-set primary before starting the app. It keeps the database at `.data/mongo` and the fixed port at `27017`, preserving existing replica configuration across restarts. An occupied port produces a startup error; stop the existing instance before trying again. Run `npm run test:local-startup` after loading `scripts/env.ps1` to check persistent startup, transactions and recovery behavior using isolated databases.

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

# P0 arrows, culling, phone gestures/status, roles, conflicts and outage recovery:
node.exe scripts/browser-p0.mjs

# Include offline refresh when running the production preview:
$env:TEST_OFFLINE_RELOAD='1'
node.exe scripts/browser-smoke.mjs
```

The browser harness opens two isolated contexts, creates its own accounts and board, edits through the UI, disconnects one user, verifies convergence and durable reload, and captures desktop/mobile screenshots in `.cache/verification`. Browser binaries and temporary profiles stay in the workspace. Integration tests use their own temporary MongoDB database, separate from `.data/mongo`.

## Endpoints and configuration

Native defaults: web `5173`, API `4000`, sync `4001`, MongoDB `27017`. Use the exact configured `WEB_ORIGIN` (`http://localhost:5173` by default); other origins are rejected.

API documentation: `GET /api/v1/openapi.json`. API and sync each expose `/healthz`, `/readyz`, and `/metrics` on their own port. Metrics are not routed publicly by Nginx. Access tokens live in browser memory, and single-use 30-second tickets authenticate WebSocket upgrades without placing access tokens in URLs.

`REDIS_URL` enables notifications and legacy cross-node presence. MongoDB provides the authoritative journal, shared rate limits, transactional editor leases, and fenced canvas coordinators. Owned canvases push committed batches directly; legacy rooms also reconcile journal revisions while Redis is unavailable. The [production report](docs/production-readiness.md), [redesign and latency report](docs/redesign-report.md), and [verification record](docs/verification.md) describe the native HTTPS tests and deployment boundaries. The redesign improves measured local latency, but its heavy-load performance objective remains unmet.

## Docker

The deployment template includes a Caddy HTTPS gateway, Nginx, API and sync replicas, authenticated MongoDB replication, private Redis, persistent images, encrypted backups, and optional Prometheus rules. Filesystem assets live in `.data/canvas-assets`. Infrastructure volumes are scoped under `.data/docker`.

**Docker has not been installed or run here.** Docker normally stores its images, build cache, and virtual disk outside a repository. To honor the workspace-only storage requirement, do not use these recipes on this machine unless Docker's own storage has first been configured to remain under `D:\SyncTeam`. Use the native scripts above instead.

Generate private deployment settings once, choose the hosting values, and validate them before deploying:

```powershell
. .\scripts\env.ps1
node.exe scripts/production-env.mjs
# Edit .env.production with the public domain, HTTPS origin, and certificate contact.
# Configure INVITE_FROM and SMTP_URL (or structured SMTP fields) for verification/recovery.
# Add private OAuth application credentials when provider sign-in is wanted.
npm.cmd run check:production
```

On an appropriately configured deployment host:

```sh
docker compose --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml up --build -d
# Generate the private monitoring files before enabling its optional profile:
node --env-file=.env.production scripts/observability-config.mjs
docker compose --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml --profile observability up -d
```

The public domain and provider settings are placeholders until hosting is selected. Keep `.env.production` private. User passwords and session secrets are hashed in MongoDB, and deployment secrets are excluded from Git, Docker build contexts, and browser bundles. Production owner enrollment uses `ADMIN_SETUP_CODE` from the private file at `/admin/setup`, where the owner chooses their password.

For the native production-path tests, run `scripts/setup-production-tests.ps1` after initializing the workspace, build the application, and use `npm run test:production` and `npm run test:https`. The test fixture uses a generated CA and a non-localhost hostname through actual Caddy and Nginx. The tests keep browser profiles, certificates, services, and temporary databases inside the project. Add `TEST_PRODUCTION_LOAD=1` to exercise the load workload. These measurements use a local network path. Public DNS, external certificate issuance, cloud services, and the Linux container runtime require deployment validation.

Read [architecture and protocol](docs/architecture.md) for the durability contract, concurrency model, and current scaling tradeoffs.
