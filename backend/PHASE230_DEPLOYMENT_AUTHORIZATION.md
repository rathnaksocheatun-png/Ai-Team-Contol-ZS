# Phase 230 — Secure Deployment Authorization Boundary

- Requires a separate one-time human `deploy` approval; merge approval cannot authorize deployment.
- Binds owner, manually selected account, immutable repository ID, task, workflow run, source commit SHA, artifact digest, configuration digest, environment and branch.
- Requires trusted successful workflow conclusion, verified artifact, passed security checks, protected environment and required environment approvals.
- Production deployments must originate from `main`; approval scope is exactly `deploy:<environment>`.
- Atomic consume-once; expiry, revocation, replay and all bound-field drift fail closed.
- Hard-disabled deployment executor; preview only, no live adapter, `execute()` always returns 503.
- No deployment, GitHub write, merge, provider call or worker activation occurs.
