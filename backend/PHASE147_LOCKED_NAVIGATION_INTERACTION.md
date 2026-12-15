# Phase 147 — Locked Navigation Interaction and Semantic Anchors

- Restored the semantic initial anchors `#build` and `#design-slide` so the sidebar continues to identify the correct workspace destinations.
- Locked links intercept clicks and scroll to the subscription pricing preview instead of exposing the paid workspace.
- Once the authenticated subscription-status API confirms entitlement, the UI removes the lock state and the same semantic anchor navigates to the workspace.
- If the entitlement endpoint fails or the session is missing, the navigation remains locked.
- This preserves the existing Design Slide navigation contract test while retaining the server-driven paid lock.