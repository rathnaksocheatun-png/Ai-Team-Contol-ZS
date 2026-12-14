# Phase 24 — GitHub App installation authorization boundary

## Implemented
- Creates a short-lived, cryptographically random installation state and redirects to the configured GitHub App installation page.
- Stores only SHA-256 hashes of state and browser binding, scoped to the authenticated user.
- Consumes state atomically once, with user, browser binding, and expiry checks to prevent replay and cross-account callback use.
- Validates installation metadata through an injected trusted GitHub App inspector before saving account metadata.
- Supports owner-scoped disconnect/revoke in the persistence boundary.
- Adds the missing `connected_at` column required by the Phase 23 account listing query.

## Not activated
- No GitHub App slug, App ID, private key, webhook secret, or production callback is configured.
- The inspector must be implemented using a maintained GitHub App SDK, verify the installation belongs to this App, and mint short-lived installation tokens only when needed. Never accept installation metadata from query parameters as proof of installation.
- HTTP routes, browser cookie adapter, callback deployment, and live account authorization remain to be wired in a later phase.
- Migration 006 is not applied to a live database. No live GitHub API, credentials, paid services, merge, or deployment were used.
