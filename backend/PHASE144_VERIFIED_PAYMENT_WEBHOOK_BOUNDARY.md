# Phase 144 — Verified Payment Webhook Transport Boundary

## Implemented
- Added `POST /api/webhooks/payments/:provider` with an HTTPS-only requirement and a 64 KiB raw-body limit.
- The route passes the route provider ID, original request headers, and raw bytes to an injected trusted payment-webhook verifier. It does not parse or trust browser-submitted payment JSON.
- The verified webhook adapter now requires the normalized event's provider to match the route provider before the entitlement store is called.
- Invalid signatures/provider mismatches return a generic 400 response. Oversized payloads are rejected before verification. Database processing errors return a generic 500.
- If no trusted provider adapter is configured, the route returns 503. This is the current production behavior because no payment provider has been selected or configured.
- Added tests for missing adapter, provider binding, raw-body forwarding, secure transport, POST-only behavior, and invalid signatures.

## Not enabled
- No provider signing secret, payment account, checkout session, or webhook URL has been configured.
- No payment is accepted, and the webhook route remains unavailable (503) until a reviewed provider-specific verifier is injected into the production runtime.
- Do not expose or enable this route on a public deployment before the account owner/responsible adult approves the payment provider, webhook signing setup, refunds, chargebacks, fees, and legal/account requirements.
- No production database migration, payment collection, provider API usage, worker activation, merge, or deployment was performed.