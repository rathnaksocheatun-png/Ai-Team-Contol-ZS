# Phase 140 — Build Workspace, Subscription Locks, and Unbounded Membership

Status: product decision and UI preview update. This phase does not activate payments, unlock entitlements, enable public production signup, merge, or deploy.

## Confirmed product decisions

- Rename the sidebar item `New task` to `Build`.
- Build is exclusively for creating and developing:
  - Websites
  - Apps
  - Mini Apps
  - Bots
- Add a concise description below every sidebar item.
- `Build` and `Design Slide` are subscription-gated.
- `Train AI` remains the free, unlocked sidebar workspace.
- Subscription prices remain:
  - USD $0.49 for 7 days.
  - USD $0.99 for one calendar month.
  - USD $2.49 for three calendar months.
- Remove the fixed three-user registration limit. The target membership model is unlimited registered users, with exactly one Admin and all other authenticated accounts assigned the Member role by default.

## Build workspace contract

- The project type must be one of `website`, `app`, `mini_app`, or `bot`.
- The Build workspace must not become a generic task launcher for unrelated work.
- Preserve the existing per-task explicit GitHub account and repository selection.
- Preserve approval-bound plans, separate working branches, test-before-PR, and human review.
- AI must never merge a PR. Production deployment always requires a separate human approval.
- Changing project type, repository, task scope, or approved plan invalidates the previous approval and requires a new review.

## Subscription entitlement contract

- Only Build and Design Slide require paid entitlement. Train AI remains free.
- A valid entitlement is bound to the authenticated application user, not a browser, device, or client-supplied user ID.
- Check entitlement on the server for every protected Build and Design Slide API operation. Hiding a tab in the browser is only presentation, never authorization.
- Use verified payment-provider webhooks, signature verification, idempotent event processing, and durable audit history.
- Ignore success redirects, screenshots, browser storage, and user-entered transaction references as payment proof.
- Expiry rules: one week = 7 days; one month = calendar-month addition; three months = three calendar-month addition. Use UTC timestamps and define month-end behavior consistently.
- Process refunds and chargebacks by revoking or adjusting the associated entitlement; preserve audit records.
- Do not activate a payment provider or accept payments until the account owner/responsible adult has reviewed provider ownership, fees, legal requirements, and the production configuration.

## Unlimited registration and single-Admin contract

- Accept any identity that completes the configured trusted OIDC authorization-code + PKCE flow and passes issuer, audience, signature, nonce, time, and subject validation.
- Do not use a finite `ALLOWED_OIDC_SUBJECTS` list as a signup cap.
- On first successful verified sign-in, create the application user record idempotently using the unique trusted issuer + subject pair.
- The exact configured `ADMIN_OIDC_SUBJECT` under the trusted issuer is the sole Admin. Every other registered identity is a Member by default.
- Never accept role, admin status, issuer, subject, or user ID from browser input.
- Do not provide member self-promotion, public role assignment, or a second Admin path.
- Keep login and registration rate limits, abuse monitoring, session revocation, account suspension/recovery policy, and audit events.
- Admin member management must support a paginated, unbounded list; never preload all users or expose OIDC subjects, session identifiers, tokens, or private account identifiers.
- The configured Admin identity must be verified and bootstrapped securely before opening signup. Missing or malformed Admin configuration must fail closed.
- The identity provider may still impose its own account-creation rules; “unlimited” means the application has no fixed three-account cap, not that an external identity provider can be bypassed.

## Current implementation state

- The sidebar label and anchor are changed to Build, and sidebar descriptions are added.
- Build and Design Slide currently show visual subscription-lock overlays with the three proposed prices.
- The Build brief now presents the four supported project types.
- These are preview-only UI changes. No payment provider, verified entitlement service, or protected subscription API is active. The overlays are not a security boundary.
- Existing authentication code and Admin member dashboard still contain the prior three-identity assumptions. The unlimited-registration model is not live until those backend policies, tests, and the Admin dashboard are refactored and reviewed.
- Train AI remains visible and unlocked in the sidebar, but its upload and storage controls are still disabled pending private secure storage and owner-scoped APIs.
- Keep PR #38 Draft and unmerged. Do not deploy, apply persistent migrations, enable workers, make provider API calls, or incur paid usage in this phase.

## Required implementation and test gates

1. Replace the fixed three-subject identity policy with verified open registration under the configured OIDC issuer and one configured Admin subject.
2. Add tests for arbitrary verified Member subjects, issuer mismatch, invalid ID tokens, duplicate identity registration, and single-Admin enforcement.
3. Replace the fixed three-slot Admin dashboard with paginated member listing and tests for pagination, authorization, and data minimization.
4. Add server-side subscription entitlement checks for Build and Design Slide APIs; ensure Train AI remains outside paid gating.
5. Add signed-webhook, idempotency, expiry, refund, chargeback, and owner-isolation tests before any real payment integration.
6. Keep all live payment and production operations disabled until independent review and explicit owner approval.
