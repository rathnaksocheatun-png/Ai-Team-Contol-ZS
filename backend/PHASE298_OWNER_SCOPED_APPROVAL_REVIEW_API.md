# Phase 298 — Owner-scoped read-only approval review endpoint

## Implemented

- Add a read-only GET API that resolves a Build task's current approval review through the server-side GitHub base-snapshot verifier.
- The API accepts only the authenticated owner and a task UUID selector; it does not accept review metadata from the browser.
- Add a same-origin, secure-transport, authenticated, rate-limited GET route. It does not require CSRF because it is read-only and uses same-origin read checks.
- Update the review screen to load the owner-scoped review from this endpoint before displaying it.
- The subsequent prepare request still re-runs server-side verification and sends only the task ID; confirmation still sends only the one-time challenge ID and token.
- Add API, route, UI, and production fail-closed tests.

## Safety

- The GET route returns only bounded file metadata and digests; no source bytes.
- Production runtime does not inject this API and the route returns 503 there.
- No GitHub writes, provider calls, workers, merge, or deployment.
- Draft PR only.
