# Phase 57 — Evidence-Based AI Collaboration Intelligence

## Collaboration report contract
- Planner, developer, and reviewer return one bounded JSON object with findings, evidence, assumptions, risks, proposedChange, tests, and explicit conflicts.
- The coordinator receives normalized structured reports and a deterministic quality summary; report text and repository content remain untrusted data.
- Invalid JSON is retained as an unstructured report and causes human review rather than being treated as consensus.
- Fields and array sizes are bounded; malformed structured fields fail safely.

## Reconciliation rules
- Completeness is scored against six explicit checks: findings, evidence, assumptions, risks, proposed change, and tests.
- A score below 70, any declared conflict, an unstructured report, or any reported risk requires human review.
- Explicit conflict declarations identify both roles and preserve the reason; the system does not silently choose a winner.
- Follow-up targets identify roles needing clarification, but the current orchestrator does not automatically call them.
- Limits are explicit: three initial specialist calls, at most one targeted follow-up round and one follow-up call in a future enabled implementation. Automatic follow-up and provider switching are disabled.

## Approval and cost boundaries
- The current run performs three specialist calls and one coordinator synthesis only.
- No hidden retries, automatic provider fallback, or provider switching.
- User-selected Free/Paid mode and provider profile selection remain authoritative; no billing classification is inferred.
- A report marked review-ready is not permission to modify files. Existing plan approval, GitHub account/repository selection, and separate user merge/deployment approvals remain required.
- No provider API, credential, paid service, database, background worker, merge, or deployment was enabled by this phase.

## Validation
- Added unit tests for structured report validation, completeness scoring, disagreement preservation, malformed output, and bounded follow-up policy.
- CI run must pass on the final commit before this phase is considered validated.
