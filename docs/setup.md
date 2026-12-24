# Deployment setup guide

The application has a deployed Staging web service, dedicated planning-worker service, and PostgreSQL database. The planning worker and live AI provider execution remain intentionally disabled. This guide describes setup and verification requirements; it does not authorize Production deployment.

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

Saving a provider key does not trigger a provider call. The dedicated Staging planning worker now has durable owner-level monthly budget reservations shared across providers, a concurrent-reservation limit, and settlement against reported usage (with conservative settlement on provider failure). The worker is intentionally disabled by default, and the HTTP chat route continues to return 503. Before any paid Staging test, independently verify the configured model IDs and pricing rates, the effective $1 aggregate monthly budget, owner-scoped credentials, and the Staging-only database/key configuration. Provider usage reservations are accounting records; they are not a substitute for a separately reviewed security audit trail. Do not enable provider execution or Production.

## 5. Verify without deploying

After configuration is reviewed, a maintainer can run the application in a staging environment and verify:

- `GET /api/health` reports PostgreSQL and GitHub OAuth readiness.
- GitHub login starts through a session-bound CSRF-protected POST and returns to the exact callback URL.
- The signed-in session rotates after authentication.
- Linked accounts and their accessible repositories appear in the dashboard.
- Provider keys can be saved/removed without being returned to the browser.
- Private training notes are visible only to their owner.
- CI syntax checks and all tests pass.
- The dedicated planning worker remains disabled unless a separately reviewed Staging-only test is explicitly authorized. See [Staging planning worker](STAGING-PLANNING-WORKER.md) for its guards and configuration.

No merge, production deployment, or production credential creation is performed by this repository change.


## 6. Isolated code sandbox (maintainer setup)

The Docker sandbox runner is intentionally not started by the web server. Before enabling a dedicated worker:

1. Provision a separate worker host with Docker Engine; do not mount the Docker socket into the web application container.
2. Build and security-scan a minimal worker image, publish it to a private registry, and pin the exact immutable `@sha256:<digest>` in `AITCC_SANDBOX_IMAGE`.
3. Configure a dedicated, non-web workspace root for disposable per-task directories.
4. Keep network egress disabled. Do not pass GitHub tokens, provider keys, database credentials, or host environment variables into the sandbox.
5. Run the sandbox worker under a separate OS identity with CPU, memory, PID, filesystem, timeout and log limits. Review the host's container runtime and seccomp policy before any real repository content is processed.
6. Do not set `AITCC_SANDBOX_ENABLED` until the worker host and security review are complete. The current application does not enable code execution.

## 7. GitHub branch / commit / pull-request workflow

The backend adapter now supports branch creation, Git blobs/tree/commit and draft pull-request creation. It requires a server-side approval callback bound to owner, task ID, task version and approval digest, and a server-side token lookup for the explicitly selected GitHub account. It refuses changes under `.github/workflows/`, checks repository push permission and enforces bounded file counts/sizes. It does not merge or deploy.

The repository output worker now accepts artifacts only from a server-side artifact-store adapter bound to the signed-in owner, task ID and approved task version. Do not expose its file payload to a browser request. Before enabling it, provision and test a private artifact store, wire the worker runtime to it, and require a separate final output review before calling the adapter.

## 8. Design Slide intake and Staging smoke test

The slide pipeline accepts only signature-checked PDF/PPTX input up to 50 MiB. It requires a trusted extractor, a redesign adapter that returns the exact extracted text manifest, and a renderer that confirms animation output when requested. The adapters are deliberately not stubbed as successful; PDF/PPTX parsing and actual PPTX export are not enabled until reviewed libraries and isolated processing are installed.

To run the manual Staging smoke workflow:

1. Create a GitHub Environment named `staging` in repository Settings → Environments.
2. Configure a staging URL as the `STAGING_BASE_URL` repository/environment variable or provide it as the workflow input.
3. Configure the Staging service separately with PostgreSQL, GitHub App OAuth callback and encryption key. The callback must be exactly `https://YOUR-STAGING-DOMAIN/auth/github/callback`.
4. Run Actions → Staging Smoke Check → Run workflow and provide the HTTPS Staging origin.
5. Complete the interactive GitHub login in the browser separately; the smoke job only verifies the OAuth authorization URL and does not sign in as the owner.

The smoke workflow is a manual verification only; it performs no deployment, merge, database migration or production action.
