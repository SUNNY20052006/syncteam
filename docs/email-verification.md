# Email code entry and automatic sign-in

Signup and password sign-in now require an emailed six-digit code before an unverified account can receive a session. Google/GitHub OAuth remains deferred and unconfigured.

## User flow

1. Create an account. SyncTeam durably queues the verification email and opens the code screen. It issues no access token or refresh cookie.
2. Enter the six-digit code from the email. Leading zeros are preserved. Codes expire after ten minutes and work once.
3. Select **Verify and sign in**. SyncTeam creates the authenticated session and opens the dashboard or the original canvas creation/invitation destination automatically. There is no second sign-in step.

Signup and correct-password unverified sign-in set a restricted ten-minute HttpOnly verification cookie. It contains a random, hashed-at-rest pending-login secret bound to the account and its password version. It cannot access boards, API data or WebSockets. It is consumed after correct code confirmation. In another browser, or if the cookie has expired, the code-entry form also asks for the account password. No password is persisted in browser storage. Confirming a code without a pending cookie or password cannot create an authenticated session.

`/verify-email` and `/resend-verification` always display the code-entry box, including when opened from an email link. After requesting a resend, the form stays available. Emails include the page URL and the address is prefilled.

Pending verification survives a page reload in the same tab. Direct navigation to the home page, dashboard, or canvas does not bypass the pending screen. The API and WebSocket authorization independently reject unverified accounts, including sessions issued before verification became mandatory.

**Forgot password** emails a separate six-digit reset code and opens `/reset-password`. Enter the code and a new password, then select **Reset password and sign in**. Correct confirmation changes the password, verifies inbox ownership, revokes all old sessions and pending verification attempts, and creates a new session. Incorrect or expired reset codes cannot change the password. Both code types expire in ten minutes and use the same resend and guessing protections. Legacy reset links remain accepted by the API for previously sent emails; those links continue to require a separate login and do not mark an unverified email as verified.

Production builds stamp the service worker with a revision derived from the built HTML. A new shell activates on updates, and an authentication page refreshes when its controller changes. Active canvases are not automatically reloaded. This reduces stale authentication UI after releases; restart the server and refresh an already open tab once when applying this update. The exact older frontend state reported by the user was not captured, so it is not established as the original cause.

Resending has a shared 60-second cooldown and replaces the current code. Five incorrect attempts lock that code. A separate shared MongoDB limit permits ten confirmation requests per email per fifteen minutes, in addition to the authentication IP limit. Incorrect, expired, exhausted, and reused codes receive a generic error. Requesting mail for an unknown address returns the same response as an eligible address.

## Sender setup

For the selected Render deployment, use the [Brevo HTTPS setup](render-brevo-deployment.md). Render Free blocks SMTP ports. The private cloud configuration is separate from the existing local Gmail configuration described below; it does not disable verification or change code-entry behavior.

The selected Gmail sender and its app password are configured in the ignored private `.env`. The password was supplied through the local hidden prompt. It is not stored in client code, committed templates, logs, or this report. TLS certificate validation remains enabled.

To configure or change a Gmail sender, enable [Google 2-Step Verification and an app password](https://support.google.com/accounts/answer/185833), open PowerShell in `D:\SyncTeam`, and run:

```powershell
. .\scripts\env.ps1
.\scripts\configure-email.ps1 -SenderEmail you@gmail.com
```

Paste the app password into the hidden prompt, then restart the API. Do not use the normal Gmail password. The script saves `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `INVITE_FROM`, enables required verification, restricts `.env` access, and checks SMTP authentication without sending an email. Other SMTP providers can use those fields or `SMTP_URL` with `INVITE_FROM`. Configure a reachable HTTPS `WEB_ORIGIN` when deploying, so invitation and recovery links point to the actual site.

Verification is enabled by default. A production API refuses to start without configured delivery when verification is required. A development API without delivery rejects signup before creating an account. `REQUIRE_EMAIL_VERIFICATION=0` exists for isolated fixtures and explicit development use; real-user deployments should leave verification enabled.

## Delivery behavior and limits

Account emails use an encrypted durable MongoDB outbox. A keyed, salted proof binds each code to its email; the raw code is not returned by the API. The queued message is encrypted with AES-GCM and its ciphertext is removed after successful SMTP acceptance. Relays lease jobs across API instances, renew leases during slow deliveries, retry failures, skip expired messages, and fence completion when a resend replaces a job.

SMTP cannot guarantee exactly-once delivery across a crash between provider acceptance and recording success. A retry can send a duplicate email; only the current, unexpired code can verify the account. A slow provider can deliver an older message after a resend, so the screen tells users to use the newest code. Failed delivery never grants access. Exhausted/expired delivery requires a resend and operator investigation of persistent SMTP failures.

Live Gmail SMTP authentication passed, and Gmail accepted a delivery-test message addressed only to the configured sender account. The recipient confirmed that this message arrived in the inbox. This is one successful live delivery, not a deliverability or throughput guarantee. No public hosting/domain has been configured; verification under production HTTPS is tested with isolated infrastructure on this workstation. Google/GitHub OAuth is not enabled.

## Verification evidence

Current validation outcomes are recorded in [the verification record](verification.md). The backend checks cover code expiry, leading zeros, single use, attempt limits, concurrent confirmation, shared replica limits, session/WebSocket denial, pending-cookie binding and expiry, code-based recovery, encrypted retries, lease renewal and replaced-job fencing. The browser script uses authenticated, certificate-validated TLS SMTP and production HTTPS, including the real sixty-second resend delay, code-entry visibility, automatic sign-in, standalone resend and entry into a synced canvas after verification. Earlier verification-only results are preserved in the dated record.

The completed follow-up passed **96 automated tests (22 account/relay tests), 12 local production-HTTPS browser checks, typecheck, lint, builds and the client secret scan**. Both code-entry forms were visually inspected. The previously confirmed Gmail inbox test was not repeated; this pass used the same configured transport with isolated TLS SMTP for automated verification and recovery emails. OAuth and public hosting remain unconfigured.

Private current run artifacts remain under `.cache`: `auth-flow-final-check.log`, `auth-flow-browser.log`, and `account-browser/results.json`. Earlier delivery evidence is in `gmail-smtp-verification.log` and `gmail-email-delivery.json`. The Gmail acceptance artifact contains status, timing and recipient confirmation only, with no credentials or message contents.
