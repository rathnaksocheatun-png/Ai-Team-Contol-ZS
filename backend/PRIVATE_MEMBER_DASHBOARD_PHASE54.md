> Historical specification only. The fixed three-identity / two-member design in this document is superseded by Phase 141, which supports unlimited verified Members and one server-configured Admin. Do not use the old fixed-slot configuration for new deployments.

# Phase 54 — Private Member Access Dashboard

- Adds an Admin-only read-only overview of exactly three configured identity slots: one Admin and two Members.
- Uses the same server-side OIDC issuer/subject allowlist as login authorization.
- Reports only slot label, role, whether the account has registered, account creation time, last sign-in time, and count of unexpired, non-revoked sessions.
- Never returns OIDC subjects, `auth_subject`, user IDs, email addresses, session tokens, or other account identifiers.
- Every request requires verified authentication, secure transport, and the exact configured application origin when an Origin header is present. The dashboard service independently checks the single Admin authorizer.
- Access changes are read-only in this phase. Any allowlist change requires a reviewed private server-side environment update; no browser-based promotion, invitation, or removal action is provided.
- No schema change or migration is required. The dashboard uses existing `app_users` and `app_sessions` records.
- No live database, OIDC provider, production hosting, AI provider calls, API credentials, billing, background worker, merge, or deployment is activated.