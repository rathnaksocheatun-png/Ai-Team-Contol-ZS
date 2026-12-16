# Phase 256: clear session cookie when session lookup fails during logout

## Summary
- Move session-token lookup inside the logout cleanup try/finally boundary.
- Ensure the browser session cookie is cleared even when the session reader throws before revocation begins.
- Add a regression test proving cleanup runs exactly once and revocation is not attempted after a failed read.

## Security behavior
A failed session lookup must not skip browser-side logout cleanup. The original dependency error remains handled by the HTTP route's generic logout failure response; this change does not expose internal diagnostics.

## Verification
Uses injected in-memory adapters only. Draft for review; no merge or deployment.
