# Phase 160 — Preserve the Original Build Task

Status: migration and task persistence updates added; exact-head CI validation pending.

- The original user task description is now stored separately from the AI-generated implementation plan.
- New tasks preserve the exact request (bounded to 6,000 characters) through draft creation, approval, task reads, and the public task response.
- Added migration `032_preserve_task_description.sql`; legacy tasks receive an empty default and fail closed for execution context until they are recreated or explicitly repaired.
- The original request remains distinct from the approved plan digest; approval still binds the plan and GitHub destination.

No existing task was rewritten, no persistent migration was applied, and no provider was called.
