# Render Free, MongoDB Atlas and Brevo

Status: live deployment verified December 22, 2026 at **https://syncteam-kyup.onrender.com** (application release `cabc10b`). Render Free Singapore connects to Atlas Free Mumbai and sends real verification emails through Brevo. See the [hosted acceptance report](hosted-deployment-2026-12-22.md) for passing features, measured latency failures and remaining operator work. The setup instructions below are retained for maintenance/reprovisioning; do not recreate credentials or duplicate resources on the existing deployment.

## What is prepared

The repository's `render.yaml` provisions one **Free** Node web service in Singapore. It builds the React frontend and backend, removes development dependencies, and runs `npm run start:render`. API, static pages and WebSockets share the same HTTPS origin. Render supplies the port and public URL; the compact host derives `WEB_ORIGIN` from `RENDER_EXTERNAL_URL`. No separate frontend service, Redis instance, container, persistent disk or paid worker is required.

The startup preflight rejects local database URLs, placeholder secrets, insecure database options, missing owner setup, disabled verification, SMTP configuration and ephemeral image storage. It checks configuration syntax before opening the application; it does **not** certify Atlas connectivity or Brevo delivery. The app still requires a working replica set, initializes its indexes, and exposes `/readyz` for Render health checks. Durable writes, authorization, transactional compaction and local browser recovery remain unchanged.

All verification, password recovery, canvas invitations and administrator invitation emails use the existing Brevo HTTPS API transport. Render Free blocks outbound SMTP ports, so the local Gmail SMTP configuration must not be uploaded. See [Render Free limits](https://render.com/docs/free) and [Brevo's transactional API](https://developers.brevo.com/reference/send-transac-email).

## Prepare the accounts

- **Brevo:** use the Free plan, complete account activation for transactional email, and create an API key under SMTP & API / API Keys. An SMTP key is not an API key. Add and verify `snehadrinandi2006@gmail.com` as the sender, or choose another sender you control. Never paste API keys into chat, GitHub or screenshots. Brevo can rewrite a Gmail/free-domain sender to a compliant transactional domain; receiving mail from the exact Gmail address is not guaranteed. An owned and authenticated domain is the later durable solution. See [sender requirements](https://help.brevo.com/hc/en-us/articles/14925263522578-Comply-with-Gmail-Yahoo-and-Microsoft-s-requirements-for-email-senders).
- **Atlas:** retain the existing Free cluster; do not create a second database service on Render. Create a dedicated password database user with `readWrite` restricted to the `syncteam` database. Copy its Node.js SRV connection string, percent-encode special characters in credentials, and include `/syncteam?retryWrites=true&w=majority`. Do not use the Atlas console account password. In Network Access, allow the outbound IP ranges shown for the Render service, rather than opening access to the whole Internet. See [Render outbound IPs](https://render.com/docs/outbound-ip-addresses) and [Atlas network access](https://www.mongodb.com/docs/atlas/security/ip-access-list/).
- **Render:** connect the GitHub account/repository `SUNNY20052006/syncteam`. Choose a Free web service. Do not enable paid instance types, disks or add-ons. Atlas Mumbai and Render Singapore are different regions; public latency must be measured after deployment.

## Create the private configuration

Run this from `D:\SyncTeam` after the Brevo sender is active:

```powershell
. .\scripts\env.ps1
.\scripts\configure-render.ps1
```

For another verified sender:

```powershell
.\scripts\configure-render.ps1 -SenderEmail 'hello@your-domain.com'
```

Both the Atlas URI and Brevo API key are entered through hidden prompts. The script checks Brevo account activation and sender status with read-only HTTPS requests; it does not send mail. It creates fresh, independent session and metrics secrets and a private owner enrollment code. It refuses to overwrite existing files or silently rotate deployment secrets.

| Private file                        | Purpose                                                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `.data/render/render.env`           | Import these server environment variables into Render. Never commit this file.                                    |
| `.data/render/admin-setup-code.txt` | Keep locally for first-owner enrollment at `/admin`. Only its SHA-256 hash is included in the Render environment. |

The directory is restricted to the current Windows account before secrets are written. The checked-in `.env.render.example` contains placeholders only. Do not upload the development `.env`, its Gmail app password, local databases, test accounts or caches. The frontend build scanner includes these private Render files when checking for leaked server values.

Keep `JWT_SECRET` stable across redeploys: it is also used to derive account-outbox encryption keys. Replacing it without handling pending encrypted mail will invalidate sessions and prevent decoding those queued messages. Store a secure backup of the deployment credentials and owner recovery material. Automatic off-host backups are not configured by this preparation.

## Configure Render

Create a Blueprint from the repository's `render.yaml`. It sets the Free plan, region, health check and build/start commands. Supply `MONGODB_URI`, `BREVO_API_KEY`, `INVITE_FROM` and `ADMIN_SETUP_HASH` from the private configuration at its secret prompts. The Blueprint can generate independent `JWT_SECRET` and `HOST_METRICS_TOKEN`; keep whichever values are actually deployed as the authoritative private configuration. Alternatively, import the generated `render.env` in the service's Environment page, preserving those values on later updates. Do not upload the plaintext owner-code file.

If using **New Web Service** instead of a Blueprint, mirror these settings:

| Setting           | Value                                                           |
| ----------------- | --------------------------------------------------------------- |
| Repository        | `SUNNY20052006/syncteam`, branch `main`                         |
| Runtime / root    | Node / repository root                                          |
| Instance / region | Free / Singapore                                                |
| Build command     | `npm ci --include=dev && npm run build && npm prune --omit=dev` |
| Start command     | `npm run start:render`                                          |
| Health check      | `/readyz`                                                       |
| Node version      | `NODE_VERSION=22.23.4`                                          |
| Automatic deploys | After CI checks pass                                            |

Import the private environment file and set `MONGOMS_DISABLE_POSTINSTALL=1` and `CANVAS_ASSET_GC_ENABLED=1`, as in the Blueprint. Empty `SMTP_*` and `REDIS_URL` values are intentional. Do not add `VITE_*` copies of server secrets. `WEB_ORIGIN` can remain absent for the default `https://<service>.onrender.com` address. If adding a custom domain later, explicitly set its exact HTTPS origin, with no trailing slash or path. Configure Google/GitHub credentials separately only after registering their exact hosted callbacks; otherwise leave both providers unconfigured.

The [Blueprint reference](https://render.com/docs/blueprint-spec) documents `checksPass` automatic deployments and secret prompts. After the service has outbound ranges, add those ranges to Atlas, then deploy/retry. A missing network rule should fail readiness, rather than trigger a local database fallback. No development data is automatically migrated to Atlas.

Optional operator checks from the workspace, after setting the actual public origin in the private file:

```powershell
node --env-file=.data/render/render.env scripts/render-check.mjs
node --env-file=.data/render/render.env scripts/render-check.mjs --brevo
```

The second command checks API authorization, transactional activation and sender status, without sending a message or logging credentials. On Render, `RENDER_EXTERNAL_URL` already supplies the origin. Neither check proves inbox delivery or database connectivity.

## Required hosted acceptance

Before sharing the website, use its actual public HTTPS URL to verify signup, inbox receipt and code entry, resend, sign-in, password recovery, secure cookie sessions, owner enrollment, canvas invitations, image upload, export, offline recovery and restart persistence. Test three independent users editing the same board and measure remote-draw P95 under a stated workload. Test a backup restore separately. Provider API acceptance is not proof of inbox delivery. The earlier local Brevo tests intentionally used an isolated HTTPS provider fixture. Actual hosted verification delivery is now confirmed; reset/resend completion, owner enrollment and cloud backup restoration retain the limitations recorded in the hosted report.

## Free-tier boundaries

- Brevo Free allows **300 emails per day**, shared by verification, resends, password recovery and invitations. Credits do not roll over. Provider quota/rate-limit failures retain the existing durable outbox and retry policy. Codes expire after ten minutes; a prolonged quota exhaustion can require requesting a fresh code after service recovers. Verification stays mandatory. See [Brevo Free limits](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan).
- Render Free sleeps after 15 minutes without incoming HTTP/WebSocket traffic and waking takes about a minute. A first visit after idle cannot satisfy a sub-second latency promise. Free hosting is appropriate for this bounded portfolio/demo launch, not guaranteed always-on availability. See [Render Free behavior](https://render.com/docs/free).
- The compact host retains four resident rooms, sixteen total sockets and a **64 MiB image-payload budget**. Atlas Free has a separate **0.5 GB total storage allowance**; accounts, images, journals, checkpoints and indexes share it. Images use MongoDB, not Render's disposable local disk. Safe image cleanup remains enabled, preserving offline/history references. Monitor total database usage and capacity rather than removing durability or admission safeguards. See [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/).
- Local HTTPS remote-draw P95 was about 335 ms; actual public measurements are slower. The six-edit/second hosted completeness/sub-second gate failed while final states converged. See the hosted report for both workloads, timeout policy and exact timings. Do not substitute local measurements for cloud performance.
