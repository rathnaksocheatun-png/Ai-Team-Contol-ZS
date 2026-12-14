# Backend — planned architecture

The trusted backend is not implemented in Phase 1.

Future responsibilities:
- Keep GitHub authorization and AI provider credentials server-side.
- Support multiple GitHub accounts with an explicit account selection for every run.
- Validate the selected repository and user-approved task plan.
- Coordinate provider adapters and persist task state.
- Stop scheduling work when the task completes and request cancellation of in-flight jobs where supported.
- Create a task branch, apply approved edits, run tests, and open a pull request only after those capabilities are implemented and reviewed.

Security requirements:
- Least-privilege OAuth/GitHub App permissions.
- Never expose secrets to browser JavaScript or logs.
- No automatic account/repository switching, merge, or deployment.
- No paid provider activation without appropriate adult review and approval.
