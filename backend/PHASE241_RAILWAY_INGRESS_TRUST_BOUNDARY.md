# Phase 241 — Railway ingress trust boundary decision

Status: design gate only. This phase does not add request-header trust, enable rate limiting in the HTTP runtime, create Railway resources, or deploy anything.

## Decision

The staging application must not treat `X-Forwarded-For`, `X-Forwarded-Proto`, or `X-Real-IP` as authenticated proof that a request passed through Railway's public edge.

Railway's public HTTP edge overwrites the documented forwarding headers on public HTTP requests. However, traffic over Railway's private network can bypass that edge and supply its own header values. Railway does not provide a stable proxy-peer CIDR list or a signed/authenticated edge-identity header that the application can independently validate. A TCP proxy or another ingress path would create a separate trust path.

Therefore, a header-only resolver is not spoof-resistant. Do not implement a generic "trust proxy" switch, trust the leftmost `X-Forwarded-For` value, hard-code proxy IP ranges, or infer trust from `X-Forwarded-Proto`.

## Required deployment boundary before wiring the limiter

The rate limiter may be connected to the staging HTTP runtime only after all of the following are true and documented by the operator:

1. Staging and production are separate Railway projects, with separate services, PostgreSQL databases, credentials, and environment secrets.
2. The staging project contains only explicitly trusted services. No untrusted application, preview, user-controlled service, or arbitrary workload shares the trust boundary.
3. The staging HTTP service is reachable through the intended Railway public HTTP edge only. No TCP proxy, alternate reverse proxy, private ingress, or other path can directly reach the application listener.
4. The operator has verified the deployed Railway project/environment identity and the public-domain configuration outside the application. Runtime environment variables alone are not proof that an individual request traversed the public edge.
5. The application uses only the documented public-edge client-IP header after those deployment conditions are independently verified. Missing, malformed, or ambiguous values fail closed.
6. The request transport decision and rate-limit identity resolver are covered by integration tests against the exact deployed ingress topology before any staging deployment.

If any condition cannot be demonstrated, the resolver must return no client identity and the rate limiter must deny the request. Do not silently fall back to caller-supplied forwarding headers.

## Authentication remains independent of rate limiting

Rate limiting is an abuse-control layer, not authentication. The runtime must continue to require OIDC authorization-code flow with state, nonce, PKCE, issuer/audience/signature validation, secure session cookies, CSRF validation, and server-side session revocation. A trusted client-IP value must never authorize a user or a GitHub action.

The PostgreSQL limiter stores only HMAC-SHA-256 pseudonymous client identifiers, with action-specific fixed windows and bounded expiry cleanup. Its HMAC key must be a dedicated staging secret, separate from the OIDC transaction-encryption key and every production secret.

## Current implementation status

- The reusable PostgreSQL limiter and real PostgreSQL concurrency test exist in Phase 240.
- The PostgreSQL integration workflow ran the limiter test step successfully (48 concurrent requests, per-action/per-client isolation, HMAC-only persistence, and bounded cleanup).
- The limiter is not wired into the staging HTTP runtime because a trusted request identity resolver has not been established.
- No staging server bootstrap, Railway project/service, staging database, OIDC client, or deployment has been created.
- No migration has been applied to a persistent database.
- GitHub writes, provider execution, workers, merge, and deployment remain disabled.

## Exit criteria

Do not mark this gate complete merely because an environment variable says that the public edge is trusted. Close the gate only after the actual staging topology satisfies every required boundary above and a separate review confirms the request-trust adapter. Until then, retain the fail-closed injected-adapter requirement in `createStagingRuntime`.
