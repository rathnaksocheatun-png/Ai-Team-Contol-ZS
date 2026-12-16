# Phase 214 — GitHub App least-privilege configuration audit

## Scope

Audit the repository-owned GitHub App adapter and production activation boundary after Phase 213. This phase records what can and cannot be proven from source; it does not configure an external GitHub App or change its permissions.

## Confirmed repository controls

- The runtime adapter exposes repository listing, branch lookup, directory listing, and file-content reads; it does not expose repository write methods.
- Repository content reads require an immutable 40–64 character hexadecimal commit reference.
- Repository and account selection is explicit. The account API loads the selected account through the authenticated user's account-store lookup before creating its installation client.
- Installation state is short-lived, browser-bound, user-scoped, hash-stored, and atomically consumed.
- The production runtime requires injected GitHub App SDK client factories; installation routes are only constructed when GITHUB_APP_SLUG is present.
- Phase 213 adds shared rate limiting to all GitHub App HTTP API requests.

## External trust boundary / unresolved verification

The repository does not contain the actual GitHub App registration, permission manifest, App ID, private key, webhook configuration, or concrete SDK factory implementation. The SDK factories are injected by the host. Therefore repository CI cannot establish:

1. Which repository and organization permissions are granted to the registered GitHub App.
2. Whether the installation token is restricted to the minimum read-only permissions required by repository browsing.
3. Whether the host's App-client factory is bound to the intended App ID/private key and cannot inspect installations belonging to another App.
4. Whether token creation, refresh, and revocation follow the intended short-lived server-side lifecycle in the host adapter.

The adapter's read-only public interface is a useful application boundary, but it is not proof that the externally configured App has least-privilege permissions.

## Required activation checklist

Before enabling a real GitHub App connection:

- Configure only the minimum repository metadata and contents read permissions required by the enabled browsing features; do not grant Contents write, Pull requests write, Administration, Actions, or other unrelated write permissions.
- Restrict installation access to explicitly selected repositories where feasible.
- Verify the concrete SDK factories use the intended App identity and that installation inspection is performed through that App's authenticated API client.
- Ensure installation tokens remain server-side, are short-lived, and are never returned to browser responses or logs.
- Add a host-adapter integration test that proves the requested installation-token permissions are read-only and scoped to the selected installation.
- Review the actual GitHub App configuration in GitHub before production activation; repository tests cannot substitute for this review.

## OIDC boundary reviewed

The OIDC login flow generates state, nonce, and PKCE values; stores the transaction durably; checks browser state and one-time transaction consumption; and validates issuer, audience, authorized party where applicable, nonce, subject, token timestamps, and token lifetime before issuing a session. The concrete token-exchange and ID-token-verifier implementations remain injected host dependencies and require separate configuration review.

## Safety and validation

- Documentation-only audit; no credentials, App permissions, production database, live GitHub API writes, worker activation, merge, or deployment.
- Keep this pull request Draft until reviewed.
- CI success validates repository code and tests only; it does not verify the external App registration or host-injected SDK factories.
