# Google and GitHub sign-in setup

The application already implements the authorization-code flow, PKCE, browser-bound one-use state, explicit account linking and secure cookie sessions. Buttons appear on signup/sign-in when both credentials for that provider are configured. Provider app registrations must belong to an account you control; the isolated tests cannot register or authorize those accounts for you.

## Get the exact callback URLs

Run in PowerShell:

```powershell
cd D:\SyncTeam
. .\scripts\env.ps1
node scripts\configure-oauth.mjs --status
```

This prints configuration status and callback URLs, never secrets. For the default development origin they are:

| Provider | Authorized redirect / callback URL                        |
| -------- | --------------------------------------------------------- |
| Google   | `http://localhost:5173/api/v1/auth/oauth/google/callback` |
| GitHub   | `http://localhost:5173/api/v1/auth/oauth/github/callback` |

Use the printed value when `WEB_ORIGIN` differs. Keep `localhost` and `127.0.0.1` consistent; cookies and the registered callback belong to the exact origin. For a future deployment, register its real HTTPS callback and configure the corresponding host environment. There is no deployment or domain registration in this pass.

## Google

1. In the Google API/Cloud console, choose or create your SyncTeam project and configure its OAuth branding, support contact and audience.
2. Create an OAuth client with application type **Web application**. Add the exact Google callback above as an authorized redirect URI. If the app is in external testing, add the Google accounts that will test it to the test audience.
3. Copy that client's ID and secret into the local prompt below. Do not use a Gmail password or Gmail app password; those are unrelated to OAuth.

Google's [web-server setup documentation](https://developers.google.com/identity/protocols/oauth2/web-server) covers client creation and exact redirect matching; its [OpenID Connect documentation](https://developers.google.com/identity/openid-connect/openid-connect) describes the identity/email flow. SyncTeam requests only `openid email profile` and accepts verified provider email addresses.

```powershell
.\scripts\configure-oauth.ps1 -Provider google
```

## GitHub

1. Sign in as the intended application owner, such as `SUNNY20052006`. Open **Settings → Developer settings → OAuth apps → New OAuth App**.
2. Enter SyncTeam as the application name, the current application origin as the homepage, and the exact GitHub callback printed by the status command.
3. Register the application and generate a client secret. Enter its client ID and secret through the local prompt:

```powershell
.\scripts\configure-oauth.ps1 -Provider github
```

See GitHub's [registration guide](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) and [authorization-code/PKCE documentation](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps). SyncTeam requests `read:user user:email`, without repository permissions. It uses the provider token only during sign-in and establishes its own session; no GitHub refresh token is needed for ongoing SyncTeam use.

## Verify the real registrations

Restart SyncTeam after saving keys, then open the application using the exact configured origin.

1. Use a new browser session to choose **Continue with Google** or **Continue with GitHub**. Complete the real provider consent screen and verify that the requested dashboard/canvas opens.
2. Reload and confirm the session remains active; the application URL must not contain an access/refresh token.
3. Sign out and sign in again with the same provider. Check cancellation returns a useful error.
4. If the email already belongs to a password account, sign in with that password first and use **Account settings → Link Google/GitHub**. Automatic merging by matching email is deliberately rejected.
5. Test with another account permitted by the provider's audience settings before opening registration to the public. A provider email change must not silently reverify a different stored address; use the matching verified address or password sign-in.

The prompts keep secrets out of shell history and command-line arguments, write only the ignored `.env` file, restrict the replacement file to the current Windows account, and preserve unrelated settings. `--status` only verifies that credentials are present. The browser tests use fake provider responses and do not establish that your real registrations or consent screen work. Never commit `.env` or paste provider secrets into chat.
