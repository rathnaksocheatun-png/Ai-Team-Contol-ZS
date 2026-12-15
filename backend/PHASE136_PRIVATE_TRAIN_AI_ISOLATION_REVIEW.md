# Phase 136 — Train AI Private Workspace & Isolation Review

## Product changes
- Renamed the visible workspace tab from Trend AI to Train AI.
- Removed the Admin-approved media gallery from the member view. Admin images and videos must never be exposed through a member-facing manifest.
- Added a Personal Training UI with selectable categories:
  - Design / UX/UI
  - Website / App / Bot
  - Programming / Code
  - Writing / Content
  - Business Workflow
  - Image / Video References
  - Custom
- Added selectable learning modes:
  - Follow an example
  - Create something similar to an example
  - Learn personal preferences
  - Custom instructions
- Personal training controls remain disabled in the preview until secure authenticated APIs and private storage are implemented.

## Backend contract
- `createPersonalAITrainingSubmission` takes the owner identity only from trusted server auth context, not request body fields.
- Records are owner-only, sharing-disabled, and explicitly unavailable to Admin and other members.
- Files are metadata-only in the contract and start in pending quarantine.
- The contract does not claim to fine-tune or change a provider's base model.
- Admin training submission metadata is marked Admin-only; member media manifest generation now always rejects.

## Database migration proposal
- `027_private_train_ai_isolation.sql` creates separate Admin-private and per-user training tables.
- Both tables enable and FORCE PostgreSQL Row-Level Security.
- Admin table policy requires both the authenticated user ID and configured Admin user ID.
- Personal table policy requires the authenticated user ID to match the record owner.
- Owner and privacy fields are immutable on update.
- CI adds an actual PostgreSQL integration script using a non-owner application role to verify:
  - Members cannot read Admin training metadata or image/video manifests.
  - Members cannot read another member's personal training.
  - Admin cannot read a member's personal training.
  - A member cannot insert personal training under another owner's ID.
  - A member cannot create Admin-private training.

## Important limitations / release gates
- Migration 027 is a proposal and is only applied by CI to disposable PostgreSQL. It has not been applied to any persistent database.
- File upload, malware scanning, content extraction, private object storage, authenticated Train AI APIs, per-user list/update/delete endpoints, and provider prompt-context injection are not yet implemented.
- UI controls remain disabled; no files are uploaded and no model training is performed.
- Production DB roles must not own these tables or have BYPASSRLS. Every API transaction must set transaction-local authenticated identity from verified auth context; the Admin API must additionally set the configured Admin identity after server-side authorization.
- Any AI worker access to private training must be explicitly owner-scoped and audited. No shared gallery or cross-user retrieval is allowed.
- Existing shared AI learning memory remains a distinct Admin-governed internal AI knowledge feature; it must not be used to expose Admin source media or another user's personal training.

## Safety status
- No provider API calls, paid usage, persistent database migration, worker activation, merge, or deployment.
- PR #38 remains Draft and unmerged.
