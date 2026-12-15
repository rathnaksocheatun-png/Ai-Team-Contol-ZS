# Phase 140 — Build Navigation, Paid Feature Gate, and Unlimited Membership

Status: product-scope and implementation contract. This phase records the updated requirements; it does not enable payment processing, public signup, feature execution, worker activation, merge, or deployment.

## Sidebar and product scope

- Rename the existing **New Task** navigation item to **Build**.
- Build is exclusively for creating and developing Websites, Apps, Mini Apps, and Bots.
- Show a short description directly beneath Build in the sidebar: “Build Website, App, Mini App និង Bot”.
- Keep **Train AI** available as the free feature.
- **Build** and **Design Slide** are paid features and must remain locked until an active, unexpired server-side entitlement is verified.
- The previous price proposal remains: USD 0.49 for 7 days, USD 0.99 for one calendar month, and USD 2.49 for three calendar months.
- Do not treat a front-end badge, hidden panel, local storage value, redirect, screenshot, or client-submitted payment reference as proof of payment.
- The server must check the authenticated user's entitlement on every protected page-data/API operation, not just navigation rendering. Expired, refunded, charged-back, or revoked entitlements deny access.
- The payment provider is not connected. Prices are display-only until the account owner/responsible adult reviews provider fees, ownership, legal requirements, webhook security, and refunds. No money may be accepted by this preview.

## Unlimited member registration

- Remove the fixed three-identity / two-member capacity model.
- Allow an unlimited number of verified member accounts; do not impose a hard-coded member-count cap in identity policy, database schema, or Admin dashboard.
- Keep exactly one Admin: the identity selected by a protected server-side ADMIN_OIDC_SUBJECT (or equivalent verified identity key).
- Every other successfully verified registrant receives the Member role by default. Browser-supplied role fields are ignored.
- Never allow members to self-promote, create another Admin, or edit Admin identity configuration.
- Public registration must require verified OIDC/email identity, strict issuer/audience/signature/expiry checks, CSRF/origin protection, rate limits, abuse controls, and duplicate-identity constraints.
- Apply pagination and bounded query sizes to the Admin member list; never load all member records into one unbounded response.
- Keep each user's private Train AI data and provider credentials owner-scoped. Unlimited membership must not weaken row-level security or tenant isolation.
- The identity policy must reject unverified identities before creating an application user record. Store only the identity attributes required for authentication and service operation.

## Migration and release requirements

- Replace fixed-length allowlist validation and fixed three-slot dashboard logic with a dynamic verified-user model before claiming unlimited registration is active.
- Add tests for first registration, repeated login, duplicate issuer/subject, arbitrary additional members, exactly one Admin, member self-promotion rejection, admin dashboard pagination, and cross-user data isolation.
- Review all migrations and existing tests that assume exactly three users. Do not silently weaken security tests or remove Admin-only checks.
- Do not deploy or expose public registration until a responsible adult/account owner reviews the public repository visibility and hosting/security configuration.
- No worker activation, provider API calls, paid usage, persistent migration, merge, or deployment is authorized by this phase.