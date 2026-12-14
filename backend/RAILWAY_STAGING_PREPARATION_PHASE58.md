# Railway staging preparation

This service configuration is for a limited **staging-only backend scaffold**.

## Railway service settings

- Repository: this GitHub repository.
- Branch: use the approved staging branch only after its changes have been reviewed and merged.
- Root Directory: `/backend`.
- Config-as-code file: `/backend/railway.toml` (if Railway asks for a path, select this file).
- Health check: `/health`.
- Required runtime: Node.js 20 or newer.

The service binds to `0.0.0.0` and reads the port from Railway's `PORT` environment variable. The Railway configuration does not run database migrations, create a database, enable the execution worker, configure provider API credentials, or activate production authentication.

## Important boundary

The current default server is a scaffold: `/health` reports process health, while provider, login, task, and execution integrations remain disabled unless a separately reviewed production runtime is explicitly composed. Do not treat a successful health check as proof that the complete application is production-ready.

Do not add secrets to this repository. Configure no paid resources or Railway project until an authorized account owner has reviewed the estimated usage and billing. Staging auto-deploy should be enabled only after CI gating and a protected staging branch are configured. Production deployment remains a separate, reviewed release step.
