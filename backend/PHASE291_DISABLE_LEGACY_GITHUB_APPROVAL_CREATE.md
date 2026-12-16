# Phase 291 — Disable legacy direct GitHub approval creation

## Finding
The legacy GitHub approval management API exposed a direct `create` operation that called the approval store and created a record in `approved` state from request-supplied review fields. This bypassed the newer explicit, one-time confirmation ceremony, which is designed to store review fields server-side and create the approval only after the owner confirms the challenge.

The production runtime currently leaves both approval APIs unwired, but the generic backend server can optionally mount the legacy management API. The bypass therefore remains reachable in deployments that opt into that API composition.

## Change
- Keep the legacy create operation authenticated but return `409 explicit_confirmation_required`.
- Do not call the approval store's create method from the management API.
- Remove the management API's dependency on write-capable store methods; it now requires only owner-scoped read and revoke methods.
- Preserve owner-scoped approval status lookup and revocation.
- Add regression coverage proving direct create cannot persist an approval and the dedicated confirmation flow remains the only creation path.

## Safety
No GitHub writes, provider calls, workers, schedulers, migrations, merge, or deployment are enabled. Production runtime remains unwired for GitHub approval APIs.
