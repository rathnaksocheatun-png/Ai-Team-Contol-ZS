# Phase 145 — Entitlement-Driven Sidebar and Workspace State

## Implemented
- Build and Design Slide navigation links now use the authenticated subscription-status API to determine their lock state.
- When the server confirms an active, unexpired entitlement, the matching sidebar link becomes Active and its subscription overlay is hidden.
- When the API is unavailable, authentication is missing, the response is malformed, or the entitlement is inactive/expired, both paid features fail closed and remain locked.
- Build, its task brief, and approval panels are tagged to the Build entitlement; Design Slide is tagged to its own entitlement.
- Train AI remains outside the subscription gate and remains visible as the free feature.

## Important behavior
- This only changes the UI state after the backend confirms entitlement. It does not grant access, create a checkout, or trust local storage.
- Server-side checks remain authoritative: Build task APIs check `build`, and Design Slide file upload/metadata APIs check `design_slide`.
- Build execution controls and Design Slide generation/export may still remain disabled until their respective GitHub/provider and document-processing safety requirements are met.
- Payment provider configuration is absent; no user can currently purchase or unlock a feature through this preview.