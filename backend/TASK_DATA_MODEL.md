# Phase 5 — database and task management foundation

## Included in this phase

- A pure task-domain module for creating draft tasks, validating one-time approval, and enforcing state transitions.
- Node's built-in test coverage for ownership, selected account/repository binding, plan integrity, and cancellation states.
- A PostgreSQL schema proposal for users, connected GitHub accounts, tasks, approvals, and safe audit events.

## Task lifecycle

`draft -> approved -> queued -> running -> completed`

Alternative paths:
- `draft -> cancelled`
- `approved -> cancelled`
- `queued -> cancelled`
- `running -> cancel_requested -> cancelled`
- `running -> failed`
- `cancel_requested -> completed|failed` when the worker finishes before cancellation takes effect.

A cancellation request is not proof that a remote AI provider has stopped. The worker must confirm cancellation; otherwise it reports the actual terminal outcome.

## Approval binding

A task approval is bound to the authenticated user, selected GitHub account, exact repository identity, and SHA-256 digest of the reviewed plan. Any change invalidates the approval. The server must re-check repository access immediately before work is queued.

## Database status

The SQL file is a proposed PostgreSQL migration only. No database provider has been selected, no database has been created, and no migration has been applied. The runtime does not yet persist tasks or authenticate users.

## Run domain tests

Requirements: Node.js 20 or newer.

```sh
cd backend
npm test
```

The domain module is a validation layer, not a job runner. It does not connect to GitHub or AI services, write repositories, or deploy.
