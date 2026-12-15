# Phase 51 — Admin Cleanup Dashboard & Secure API

## Admin UI location
- Sidebar navigation: **Admin** in `web/index.html`.
- Dashboard panel: `#admin` in `web/index.html`.
- Client behavior: `web/app.js` and `web/admin-cleanup-client.mjs`.
- API: `GET /api/admin/provider-secret-cleanup/dead-letter` and `POST /api/admin/provider-secret-cleanup/dead-letter/:jobId/retry`.

## Security boundary
- Every request requires verified authentication, secure transport, same-origin policy, and CSRF for retry.
- Owner scope comes only from verified `request.auth.userId`; no owner ID is accepted from query/body.
- `authorizeAdminCleanup` must be injected by a trusted runtime adapter that independently checks an administrator role. There is no default allow path.
- If the authorizer is absent, the production runtime does not construct the operations service and the API returns 503.
- Unauthorized users receive 403. Admin list fields exclude user IDs, secret references, and credential contents.
- Retry only changes an owner-scoped dead-letter job back to pending; it does not force-delete secrets.
- The processor remains manually invoked only; no worker, timer, or background processing is enabled.

## Activation status
The UI and fail-closed route contract are added, but no admin-role provider is configured by default. Database migrations remain unapplied; no production database, admin identity provider, worker, provider API, billing, merge, or deployment is activated.


# Phase 52 — One Admin, Two Members

- This is a private three-person tool, not a public multi-tenant service.
- There is exactly one administrator identity, selected by the trusted OIDC `sub` claim configured as `ADMIN_OIDC_SUBJECT`.
- The admin identity is matched together with the configured OIDC issuer against the server-side `app_users.auth_subject` record. The browser cannot nominate or promote an admin.
- Other authenticated users remain ordinary members. No admin invitation, promotion, or multi-admin management UI is provided.
- If `ADMIN_OIDC_SUBJECT` is absent, the admin cleanup API stays disabled (503) and the UI remains non-operational. The value is an identity selector, not a password or API key.
- Set the value only after the intended admin has signed in once and their verified OIDC subject is known. Never place it in frontend code or commit it to the repository.
- The app remains unconfigured for production: no DB, OIDC, provider API, billing, worker, merge, or deployment is activated.
