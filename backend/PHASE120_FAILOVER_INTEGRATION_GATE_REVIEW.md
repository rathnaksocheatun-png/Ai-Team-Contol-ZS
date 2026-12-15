# Phase 120 — Provider Failover Integration Gate Review

## Exact reviewed revision
- Pull request: #38
- Branch: `phase-36-ai-provider-execution-integration`
- Reviewed head: `7d0adc04aac3ed250e5d1394abe3b291423fbc3e`
- Base: `phase-35-worker-runtime-integration`
- PR state at review: open, Draft, unmerged; GitHub reported mergeable=true and mergeable_state=unstable.
- Repository visibility at review: public. The PR description's use of the word "private" does not change the repository's actual visibility.

## CI evidence for the exact reviewed head
- Backend Tests run 49485996143: success; 577 tests passed, 0 failed.
- CodeQL run 49485995876: success.
- Dependency Review run 49485996168: failed. The job log confirms the token had Contents: read and PullRequests: read, but the Dependency Review API returned Forbidden. Adding the documented pull-requests permission did not resolve this. Do not treat this as a clean dependency review or disable the check to conceal the failure.
- These results apply to the exact reviewed head above. Any later commit requires fresh CI.

## Integration review — decision: NOT READY
The durable failover store from Phase 118 is not yet safe to wire into the gateway or worker:
1. `PostgresProviderFailoverStore` accepts a caller-supplied checkpoint string. It does not verify that the execution orchestrator has actually completed a safe stage boundary.
2. `AIProviderGateway.generate()` currently resolves one selected profile and credential, invokes one adapter, and validates the response. It has no durable assignment lookup, failover transition, or recovery orchestration.
3. The production runtime constructs the gateway and a disabled execution worker, but does not construct or inject the failover store.
4. Existing provider execution-plan generation is deliberately plan-only. It does not implement a trusted stage runner with durable idempotency for provider calls or GitHub side effects.
5. Migration 020 is a proposal and has not been rehearsed against disposable PostgreSQL or applied to a persistent database.

## Required gates before future integration
- Define an orchestrator-owned stage/checkpoint contract. Only the trusted worker may mint a checkpoint after a stage is durably completed.
- Persist stage completion and provider assignment transition atomically, or use an outbox/idempotency design that prevents duplicate external side effects after retries.
- Fail over only on positively classified temporary rate-limit/quota errors; never on authentication, authorization, billing, malformed request, cancellation, timeout, or provider output-validation errors.
- Require an explicitly configured backup profile from a different provider family and the exact same explicit billing mode (Free remains Free; Paid remains Paid).
- Preserve user cancellation and task approval scope; never silently increase spend or move a Free task to Paid.
- Recovery to the preferred provider must be a separately audited transition at a verified safe boundary.
- Add tests for concurrent transitions, stale versions, transaction rollback, owner isolation, same-mode enforcement, distinct provider family, stage-boundary proof, retry idempotency, cancellation, and recovery.
- Rehearse Migration 020 against disposable PostgreSQL using separate physical connections, then obtain independent review.

## Dependency Review follow-up
The workflow already grants `contents: read` and `pull-requests: read`. The action still receives Forbidden from GitHub's Dependency Review API. A repository administrator should verify the repository's Dependency Graph / Dependency Review availability and any organization or repository policy restrictions in GitHub Settings. Do not paste credentials or change security settings from chat. Keep the check visible until the cause is resolved.

## Safety and release status
- No provider credentials or paid APIs were used.
- No migration was applied.
- No worker was enabled.
- No PR base change, merge, deployment, or production action was performed.
- PR #38 must remain Draft and unmerged pending security review and explicit human approval.
