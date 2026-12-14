# Phase 38 — AI Provider Settings UI

## Delivered
- Responsive provider settings interface for OpenAI, Anthropic, Google, DeepSeek, and xAI.
- Explicit Free-tier / Paid mode when adding a profile.
- List saved profiles, change an existing profile's billing classification, replace a credential, and remove a profile.
- Load model IDs from the authenticated provider catalog and select a model before the profile is considered ready.
- Test generation requires an explicit mode, profile selection, and user click.
- A provider limit response presents only ready alternatives in the same billing mode. The user must select an alternative and separately submit a new request; no automatic fallback is possible.
- Provider output and errors are rendered as text, not HTML. Credential inputs are cleared after submission and credentials are not written to browser storage.

## Security and operational boundaries
- The controls remain disabled until the user is signed in and the authenticated provider-list endpoint responds successfully.
- The normal backend startup still does not inject authentication, PostgreSQL, encrypted vault, provider gateway, or provider catalog dependencies. It therefore continues to return provider service unavailable and does not make live provider calls.
- Do not enter real API keys into an unconfigured preview. Never paste credentials into chat, source code, browser storage, logs, or GitHub.
- Free-tier classification is user-declared and is not a promise of unlimited or zero-cost usage. Provider terms and quotas control actual charges.
- Paid API use requires adult review before activation.
- The provider management UI does not enable the worker, repository writes, merge, or deployment.

## API addition
- PUT /api/providers/:profileId/billing-mode updates an owner's profile classification to unknown, free_tier, or paid.
- The operation is owner-scoped, returns only safe profile metadata, and does not expose or access the credential vault.

## Validation
- Added controller and HTTP route tests for billing-mode updates.
- CI has not yet reported a run for this commit; do not treat the previous Phase 37 result as validation of Phase 38.
