# Oracle Cloud and MongoDB Atlas deployment

Historical preparation record: Oracle signup requires a payment card unavailable to the user. The active route is now [Render Free + Atlas + Brevo](render-brevo-deployment.md). No Oracle VM was created; the Atlas cluster below is retained.

Status: MongoDB Atlas is signed in and the `syncteam` Free cluster is active in AWS Mumbai (`ap-south-1`), using MongoDB 8.0.40. Sample data was disabled. This pass has not added a database user or IP access rule. Oracle account setup is at address and payment/identity verification, with India West (Mumbai) selected as the home region. No Oracle VM or public website has been provisioned.

The intended first release is commit `3caafb0134a35347af0b9293c9abc07d0d00184a`, which passed both GitHub Quality jobs. Its source archive is prepared under `.cache/deployment/oracle/3caafb0134a35347af0b9293c9abc07d0d00184a/`. Local private deployment state belongs in `.data/oracle/`, with access restricted to the Windows account and SYSTEM. Neither location is committed.

## Deployment configuration

- Use an Always Free-eligible Oracle Ampere A1 instance, initially at most two OCPUs and 12 GB RAM. Confirm the actual tenancy allowance, home region, available capacity and zero charge in the console before provisioning. Stay within the combined free boot/block-volume allocation; do not enable a paid upgrade or paid add-on.
- Run the existing `apps/host` entry point: React/static files, Express API and native WebSockets share one process/origin, with the bounded validation/password workers. Put an HTTPS reverse proxy in front, keep the application listener private, and arrange service restart on reboot. Redis is unnecessary for this single-instance profile.
- Use a dedicated MongoDB Atlas Free database in a nearby available region, with TLS, a database-scoped application user and an access-list entry limited to the Oracle server. The current local/Docker MongoDB URI is not an Atlas connection. Verify transactions, indexes and journal/checkpoint recovery against the actual Atlas cluster.
- Preserve the tested initial four-room, 16-connection and 64-MiB image-payload limits. Images, accounts, journals and checkpoints use MongoDB; all of them and their indexes count toward the Atlas storage allowance.
- Configure the real HTTPS origin, server-only secrets, email delivery, one-time admin enrollment and encrypted backup destination. Keep verification required. Validate the ARM64 build on the VM; local x64 results do not certify ARM64 execution.
- Use a public hostname with a valid certificate. Existing development database files, local secrets, tool caches and browser profiles are not part of the source archive and must not be published. Make any data/image migration deliberate; the current development environment remains intact.

The existing `scripts/production-check.mjs` targets the distributed Compose topology and requires local MongoDB/Redis infrastructure secrets. Before using it for this Oracle compact deployment, prepare a profile-appropriate preflight instead of inventing unused services or treating its distributed placeholders as working cloud configuration.

## Required hosted verification

After the cloud accounts and resources are available, verify HTTPS/origin enforcement, secure cookie sessions, email verification/reset delivery, owner-only administration, three-user editing, offline reload/reconnect, assets/exports and restart recovery. Measure remote-draw P95 from the actual public URL and record the Oracle/Atlas regions and workload. Test backup restoration independently. Report any remaining provider limits or failed checks; local QA figures are not hosted results.

Reference limits: [Oracle Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) and [Atlas Free cluster limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/). The [final local QA report](final-qa-2026-12-21.md) records the already measured development/production-fixture behavior.
