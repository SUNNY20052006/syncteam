# Public deployment acceptance — December 22, 2026

SyncTeam is live at **https://syncteam-kyup.onrender.com**. The application release is `cabc10b`; its [GitHub Quality workflow](https://github.com/SUNNY20052006/syncteam/actions/runs/50840321816) passed both jobs. This is a bounded free-tier portfolio launch, not an always-on or crowd-capacity guarantee. No paid resources were added.

## Hosted configuration

One Render Free Node 22.23.4 service in Singapore serves the frontend, API and native WebSockets on the same HTTPS origin. Atlas Free MongoDB 8.0.40 in AWS Mumbai stores accounts, journals, snapshots and images. Brevo's restricted transactional API sends mail; three verification emails reached the owner's controlled Gmail aliases. Brevo rewrites the Gmail sender to its compliant transactional domain. No development accounts or canvases were migrated.

Atlas has only the two actual Render outbound CIDRs. The database user has read/write access to the application database on its selected cluster. Temporary operator IP rules were removed/expired. Private server secrets and the separate plaintext owner enrollment code remain in owner-restricted, ignored workspace files and Render's private environment; the plaintext code was not uploaded. Durable MongoDB writes before acknowledgment, fenced compaction, Y.Text editing, local undo and IndexedDB recovery remain intact.

## Functional results

| Public check                                                                                                                                                                 | Result                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Three actual signups, inbox verification, unverified dashboard gate, wrong/leading-zero code handling                                                                        | Passed                                                                                      |
| Fresh parallel sign-in and three-user editing                                                                                                                                | 10 groups passed                                                                            |
| Guests, workspace access boundaries, layout/undo, highlights, follow/minimap, comments, offline merge, PDF/JSON and board management                                         | 9 groups passed                                                                             |
| Connector routing, image upload/placement/movement, SVG embedding, offline images, thumbnails, cross-board copying and transparent PNG/WebP                                  | 6 groups passed                                                                             |
| Restart/redeploy persistence                                                                                                                                                 | 10 QA boards and 8 image payloads retained identical hashes after a changed server identity |
| Earlier twelve-object collaboration board                                                                                                                                    | Identical exported state retained across redeployment                                       |
| HTTPS certificate validation, Secure HttpOnly Strict cookies, foreign-origin rejection, guarded metrics, unauthenticated board rejection and deployed-JavaScript secret scan | Passed                                                                                      |

The first simultaneous password-login attempt exposed an eight-second frontend deadline. Password-work requests now have a bounded thirty-second timeout; other API requests retain eight seconds. The deployed retest returned HTTP 200 for all three logins at **9.488 s, 4.346 s, 7.044 s**. These are login timings, not drawing latency. Hash cost and the bounded password worker queue were preserved. Local SMTP/Brevo account regressions passed 13/15 groups, including a nine-second real-login delay; typecheck, lint, builds, client-secret scanning and the application commit's CI checks passed.

## Measured public collaboration latency

Three isolated Chromium sessions on one Windows workstation/network edited three visible rectangles over real public HTTPS/WSS, with normal certificate validation and no localhost mapping. Each edit begins at a trusted native pointerdown; a receiving Konva scene draw records the exact target position. Sessions warm for fifteen seconds first. These are small-board warm-session measurements, not distinct-device, large-canvas, cold-start or crowd tests.

| Offered workload                          | Duration / native edits | Receiving observations | P50     | P95                      | Intermediate targets not observed | Final state |
| ----------------------------------------- | ----------------------- | ---------------------- | ------- | ------------------------ | --------------------------------- | ----------- |
| One edit/second total across three users  | 60 s / 60               | 120                    | 0.722 s | 0.871 s                  | 0                                 | Equal       |
| Six edits/second total across three users | 120 s / 720             | 1440                   | 1.190 s | Failed completeness gate | 510                               | Equal       |

At six edits/second, 930 exact receiving positions were observed; their diagnostic P95 was **1.279 s**. This excludes unobserved positions and is **not** the passing workload P95. The complete calculation retains a twenty-second failure penalty for each missing target, yielding 20.000 s P95 by that policy. It does not mean a measured twenty-second final-state delivery. Subsequent positions can supersede intermediate ones under the bounded in-flight flow control; final board positions converged. The sub-second goal is not certified for this hosted workload. The earlier roughly 335 ms local result is not substituted for cloud performance.

The six-edit run sampled **0.0458 application CPU cores** on average and **160.51 MiB** peak sampled RSS. Clock uncertainty was 0.357 ms; maximum measured drift was 0.073 ms. Database command counting was disabled, so no database operations/second claim is made. Fixed 250 ms batching and all admission/durability safeguards were retained; the separate CPU/database gates for shorter adaptive batching were not bypassed.

## Remaining operator steps and limits

- Complete first-owner setup at `/admin/setup` in the browser the owner wants approved. Read the one-time code from the private local file and choose a password personally. The admin login is `owner`; no password has been invented or published. Browser binding requires an invitation for another browser/person.
- Google owner login succeeded and the hosted callback is registered. The Google application remains in Testing; unrestricted audience publishing is not certified. GitHub's hosted callback completed, but same-account linking correctly refused a different verified primary email. No unsafe email-match bypass or account merge was added.
- Live public password-reset/resend code-entry round trips were not repeated. Their full code-entry, cooldown, replacement/replay, expiry and session-revocation paths passed the isolated SMTP and Brevo provider suites; actual verification inbox delivery passed separately.
- Scheduled off-host database backups and a restore of this live Atlas dataset remain unconfigured/unvalidated. Direct operator connectivity failed certificate-validated TLS/server selection. Access was not opened globally and certificate validation was not weakened. Local encrypted backup/restore regression is separate evidence, not a live-cloud restore claim.
- Independent uptime alerts, physical devices and an Internet crowd trial remain outstanding. Render shows “After CI Checks Pass”; the application release was manually deployed after green CI, so push-triggered deployment is not yet certified.
- Render Free [sleeps after fifteen idle minutes and takes about a minute to wake](https://render.com/docs/free). Free-tier quotas and network variability apply. The application keeps four resident rooms, sixteen sockets and a 64 MiB image-payload budget; these are not crowd-hosting capacity. Managed Atlas backups are not enabled. The optional Free-cluster backup subscription is paid and was not activated; see [Free cluster backups](https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/).

## Evidence

[Sanitized results](hosted-deployment-results.json) contain the exact counts and timings. Detailed local evidence remains under `.cache/hosted-deployment/`: signup/verification results, `three-sessions`, `parallel-retest`, `p2`, `assets`, `latency`, `latency-light`, and the before/after persistence records. Authentication cookies, passwords, OAuth/API keys and verification codes are excluded from public reports.
