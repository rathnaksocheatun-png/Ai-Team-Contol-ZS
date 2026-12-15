# Phase 95 — Worker Runtime & Lease Recovery Guard

## Purpose

Phase 95 adds a fail-closed readiness contract around the Office processing queue. It prevents the existence of queue and supervisor contracts from being mistaken for a running or production-safe worker.

## Implemented

- `office-worker-runtime-guard.mjs` exposes a disabled runtime guard and a bounded readiness report.
- The guard rejects any attempt to instantiate it with `enabled: true`.
- `runOnce()` and `recoverExpiredLeases()` return explicit disabled results and do not claim jobs, mutate queue rows, or invoke a parser.
- Readiness requires all of the following independently verified evidence:
  1. Migration applied to the intended database.
  2. Real PostgreSQL concurrency rehearsal passed using separate physical connections.
  3. Trusted supervisor runtime independently audited.
  4. Durable, atomic attestation nonce consumption/replay protection.
  5. Output digest rechecked against stored output bytes.
  6. Private quarantine storage ready.
  7. Authenticated upload and ownership checks ready.
  8. Cancellation boundary verified.
  9. Operational monitoring ready.
- Even complete evidence only yields `ready_for_separate_security_review`; it never enables the worker. A separate human approval and reviewed activation change remain mandatory.

## Not implemented / not enabled

- No worker loop, scheduler, parser process, OCR process, or supervisor process.
- No queue claim or lease recovery calls.
- No PostgreSQL migration application or live database connection.
- No object storage, upload route, or output retrieval.
- No nonce database, runtime measurement, or output byte rehash integration.
- No production runtime wiring, worker activation, deployment, merge, or paid service usage.

## Existing queue safeguards retained

The Phase 90–92 queue contract/repository continue to define owner-scoped idempotency, transactional audit events, lease generation fencing, bounded attempts/leases, cancellation requests, and expired-lease recovery. Their deterministic tests are not a substitute for a real PostgreSQL concurrency rehearsal.

## Validation status

The Phase 95 tests are committed as Node's built-in test files. GitHub Actions must be checked for the exact resulting commit before reporting CI success. This phase does not claim that tests have passed until an exact-head workflow run is observed and its jobs succeed.
