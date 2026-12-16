# Phase 253 — Logout failure response redaction

## Scope
- Verify session revocation failures map to the generic logout failure response.
- Ensure internal database diagnostics are not returned to the browser.
- Exercise the existing logout cleanup path with an in-memory flow.

## Verification
- Synthetic failure only; no production session, credentials, or database.

## Safety boundary
- Draft pull request only. No merge or deployment.
