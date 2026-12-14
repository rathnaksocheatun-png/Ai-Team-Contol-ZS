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
