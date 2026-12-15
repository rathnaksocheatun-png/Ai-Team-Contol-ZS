# Phase 77 — Shared AI Memory Database

## Goal
Create a durable, Admin-governed knowledge store shared by the five AI provider adapters. This is retrieval-augmented shared context, not provider-model fine-tuning.

## Schema
Migration 017 adds:
- ai_learning_memories: canonical current lesson, status, provider scope, visibility, owner and approval metadata.
- ai_learning_memory_revisions: immutable snapshots of each submitted/approved revision.
- ai_learning_memory_events: append-only audit events with safe metadata only.

All entries are internal_ai_only. Member-facing APIs must never query this store directly.

## Store behavior
PostgresAILearningMemoryStore:
- Requires a trusted injected Admin authorizer; no caller-supplied role flag is trusted.
- Validates UUID user identities and proposal data before writes.
- Creates pending entries, revisions, and audit events atomically.
- Locks rows before approval, revision, or archive transitions.
- Only returns approved entries scoped to the requested provider.
- Bounds retrieval count and character count.
- Does not store API keys, raw provider outputs, private chain-of-thought, or arbitrary user profile data.

## Important integration boundary
The store is not yet connected to the live AIProviderGateway. Production wiring requires:
1. A verified Admin authorizer derived from the existing single-admin OIDC policy.
2. A migration runner with a human-reviewed explicit apply action.
3. A database pool supplied by the selected production runtime.
4. A task completion pipeline that proposes only evidence-backed lessons.
5. A gateway integration that injects bounded approved memory as untrusted reference context, not higher-priority system instructions.
6. Audit and retention/deletion controls and end-to-end authorization tests.

No database migration is applied by this phase. No production database, credentials, or deployment are configured.
