# Phase 143 — Build Project Type Enforcement

## Supported Build scope
- Build supports exactly four project types: Website (`website`), App (`app`), Mini App (`mini_app`), and Bot (`bot`).
- Design Slide is a separate paid feature and is not a Build project type.
- Unknown values, other project categories, and missing project type are rejected before provider planning calls.

## Implemented
- Added migration `030_task_project_type.sql` with a constrained `tasks.project_type` column and owner/type/created index. Existing tasks are safely backfilled to the Website default.
- `createTask` validates the project type against the four supported values.
- Task planning includes the selected project type in the AI planner context and persists it in PostgreSQL.
- Task read responses return the project type.
- The Build UI sends the selected type to the task API.
- Added unit and migration-catalog tests for the accepted/rejected types.

## Release boundary
- Build remains subscription-gated by the server-side `build` entitlement.
- The Build project type selector remains disabled in the current locked preview.
- No AI provider calls, paid API usage, GitHub writes, worker activation, persistent migration, merge, or deployment occurred.