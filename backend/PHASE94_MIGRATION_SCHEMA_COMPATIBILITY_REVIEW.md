# Phase 94 — Migration and Schema Compatibility Review

## Status

Static source review and catalog guardrails only. No migration has been applied to a database. No PostgreSQL server was contacted.

## Reviewed migration sequence

The repository contains a numbered sequence from 001 through 018 with no missing version in the current source tree. The migration catalog unit test expects 18 ordered files.

Key dependencies reviewed:
- 001 creates `app_users`, referenced by later user-owned tables.
- 002 and 003 create provider profile and encrypted-secret tables.
- 011 extends provider billing-mode metadata and permits all five provider IDs, including xAI, in both provider profiles and encrypted secrets.
- 016 adds the composite `provider_profiles(id,user_id)` uniqueness required by the owner-consistent foreign key in `provider_limit_states`, and stores provider limit state/event metadata.
- 017 creates Admin-reviewed shared AI learning memory, revisions, and events.
- 018 creates the metadata-only Office processing queue and event history.

## Phase 94 implementation

The migration catalog reviewer now checks critical SQL fragments in addition to sequence continuity, predecessor-object presence, checksums, and its existing destructive-statement scan.

Critical fragments include:
- xAI provider-ID constraints on both provider profile and encrypted secret tables.
- The composite provider profile uniqueness and owner-consistent foreign key required by migration 016.
- The approved-memory state constraint in migration 017.
- The owner/idempotency uniqueness, lease-state consistency, and successful-result digest constraints in migration 018.

A regression test mutates the queue migration to remove its owner-scoped idempotency constraint and expects the catalog reviewer to flag the missing schema fragment.

These checks are static text checks, not a PostgreSQL SQL parser. They do not prove that migrations execute, that all SQL semantics are valid, or that a populated database upgrades without locking or data problems.

## UX/UI requirement added

The five-provider prompt registry now has a shared `website_app_bot` task type. OpenAI, Anthropic, Google, DeepSeek, and xAI receive the same modern UX/UI requirements when creating or improving Websites, Apps, and Bots:
- Inspect and extend the existing product's design system instead of replacing it.
- Modern visual hierarchy, consistent typography/spacing/color, reusable components, and purposeful icons.
- Mobile-first responsive layouts for phone, tablet, and desktop.
- Interaction states for loading, empty, success, validation errors, disabled, focus, and failure.
- Accessibility basics including keyboard navigation, visible focus, contrast, semantic structure, and reduced motion.
- User journeys and screen planning for websites/apps; clear conversational flows and helpful fallback for bots.
- Preserve existing features and brand unless the user explicitly requests a redesign.

The prompt-level test checks that all five provider profiles receive the shared UX/UI contract. The AI team orchestrator now accepts the explicit `website_app_bot` task type and forwards both that task type and each member's actual role to the gateway, so the shared task contract is selected for Planner, Developer, Reviewer, and Coordinator calls. Tests were added for this routing. This instruction is not itself proof that a generated interface is good or accessible; implementation and viewport/interaction testing remain required. The production execution worker remains disabled, so this is governed prompt/orchestration code, not an active live product builder.

## Findings and remaining blockers

1. **No real database execution evidence.** The migration sequence and SQL fragments have not been applied to PostgreSQL.
2. **Static checker limitation.** Text matching can miss equivalent SQL, SQL parsing edge cases, or semantic incompatibilities. It is a guardrail, not a migration engine.
3. **No migration runner rehearsal.** Transaction boundaries, migration ledger behavior, rollback/recovery, locks, extension availability, and permissions remain unverified.
4. **No populated-schema upgrade rehearsal.** The team has not tested a disposable database with representative existing rows.
5. **No schema-drift comparison.** There is no live staging schema to compare against, and none should be assumed.

## Acceptance gate for later database rehearsal

Before applying any migration to staging or production:
- Create a dedicated disposable PostgreSQL database through the authorized account owner.
- Verify server version, database identity, extensions, role privileges, and migration ledger.
- Apply migrations in order to a clean disposable database.
- Apply the same sequence to a separately seeded disposable database with representative legacy rows.
- Verify foreign keys, unique constraints, check constraints, indexes, row counts, and application queries.
- Test interruption and recovery around migration boundaries.
- Capture duration and lock behavior; review any table rewrite or blocking operation.
- Keep production migration application behind a separate human approval and backup/restore plan.

## Not done

- No real PostgreSQL integration tests.
- No migration runner or migration ledger added.
- No database, paid resource, or CI secret provisioned.
- No migration applied.
- No worker activation, file upload, parser integration, merge, or deployment.

## Next phase

Phase 95 should review Worker Runtime and lease-recovery integration against the current queue contracts. It must keep the Office worker disabled until a genuine disposable PostgreSQL rehearsal and the remaining security/runtime controls are verified.
