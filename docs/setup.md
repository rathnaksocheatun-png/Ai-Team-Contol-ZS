# Deployment setup guide

The application code is prepared for PostgreSQL and GitHub App authentication, but the live environment is intentionally not configured or deployed by this change.

## 1. Provision PostgreSQL

1. Create a PostgreSQL database in the intended hosting project.
2. Create a migration role with DDL privileges and a separate runtime role with only the DML privileges needed by the app.
3. Run `npm run migrate` with `MIGRATION_DATABASE_URL` set to the migration-role connection string (or `DATABASE_URL` for a temporary initial migration).
4. Set `DATABASE_URL` to the restricted runtime-role connection string for the application.
5. Set `DATABASE_SSL=require` in production.
6. Keep the database private; do not expose its port publicly.
7. The application no longer creates or alters tables at runtime. Run the migration command explicitly before releasing a schema change, and back up the database before upgrades.

## 2. Create a GitHub App

In GitHub Settings → Developer settings → GitHub Apps:

1. Create a new GitHub App dedicated to AI Team Control Center.
2. Set the Homepage URL to the HTTPS application URL.
3. Set the Callback URL to exactly `https://YOUR-APP-DOMAIN/auth/github/callback`.
4. Enable user authorization and expiring user access tokens. The backend uses authorization code + PKCE and stores access/refresh tokens encrypted.
5. Request only the permissions needed for the intended repository workflow. The task queue checks that the selected account has repository push access before accepting a build task. Grant Contents: read and write and Pull requests: read and write only for repositories the app is intended to work on. The current release still does not create branches or pull requests; those write operations remain disabled until worker isolation and approval gates are reviewed.
6. Save the App Client ID and generate a Client Secret.
7. Install the App on the GitHub user or organization accounts whose repositories should be available.

Set these environment variables in the hosting provider's secret/environment settings:

- `GITHUB_APP_CLIENT_ID`
- `GITHUB_APP_CLIENT_SECRET`
- `GITHUB_APP_CALLBACK_URL`

Never put the Client Secret in `app.js`, HTML, or any browser-visible configuration.

## 3. Generate the credential encryption key

Generate a new 32-byte key locally:

```sh
openssl rand -base64 32
```

Set the result as `CREDENTIAL_ENCRYPTION_KEY` in the host's secret manager. Do not commit it, paste it into a GitHub issue, or put it in browser configuration. Keep a protected backup: losing or replacing this key makes already stored GitHub/provider tokens undecryptable. Key rotation needs a planned re-encryption procedure.

## 4. Add AI provider keys later

After HTTPS, PostgreSQL, GitHub App login and encryption are configured, sign in and use the provider controls in the dashboard to save API keys. They are encrypted before database storage.

Provider execution is still disabled in this release. Do not assume saving a key triggers a provider call. Quotas, spend caps, concurrency limits and audit logging must be completed before enabling paid AI requests.

## 5. Verify without deploying

After configuration is reviewed, a maintainer can run the application in a staging environment and verify:

- `GET /api/health` reports PostgreSQL and GitHub OAuth readiness.
- GitHub login starts through a session-bound CSRF-protected POST and returns to the exact callback URL.
- The signed-in session rotates after authentication.
- Linked accounts and their accessible repositories appear in the dashboard.
- Provider keys can be saved/removed without being returned to the browser.
- Private training notes are visible only to their owner.
- CI syntax checks and all tests pass.

No merge, production deployment, or production credential creation is performed by this repository change.
