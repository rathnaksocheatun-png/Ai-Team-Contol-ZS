# Phase 147 — Locked Navigation Interaction and Semantic Anchors

- While locked, sidebar links point directly to the subscription pricing preview.
- Once the authenticated subscription-status API confirms entitlement, the UI removes the lock state and changes the link to the semantic workspace anchor (`#build` or `#design-slide`).
- If the entitlement endpoint fails or the session is missing, the navigation remains locked.
- If the entitlement endpoint fails or the session is missing, the navigation remains locked.
- This preserves the existing Design Slide navigation contract test while retaining the server-driven paid lock.