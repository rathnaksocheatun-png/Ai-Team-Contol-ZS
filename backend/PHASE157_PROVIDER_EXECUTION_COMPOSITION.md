# Phase 157 — Production Provider Execution Composition

Status: composition factory and tests added; exact-head CI validation pending.

- Added `createProductionProviderExecutionAdapters()` to compose the PostgreSQL stage store, failover store, artifact metadata store, encrypted artifact store, and trusted provider stage executor.
- Construction requires a connected transactional database, private object driver, envelope-encryption adapter, approved prompt builder, and explicit same-billing-mode backup-selection policy.
- Missing private storage fails closed.
- The factory does not create a worker, start a scheduler, make provider requests, accept payments, apply migrations, or deploy.
- It reports `workerActivation: "disabled"`; human release controls remain separate.

## Remaining production acceptance gates
1. Configure and independently review private object storage and managed envelope-encryption keys.
2. Implement and review a trusted task/approval context loader and approved prompt builder.
3. Define and review the deterministic backup-profile policy and preferred-provider recovery policy.
4. Integrate provider execution with the approved GitHub branch/test/PR workflow, keeping merge and deployment human-only.
5. Resolve Dependency Review's GitHub API 403 without disabling the check.
6. Review repository visibility; it is currently public.
7. Complete independent security and responsible account-owner review before any live provider, billing, worker, migration, or deployment activation.
