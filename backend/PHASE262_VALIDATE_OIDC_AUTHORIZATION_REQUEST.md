# Phase 262: Validate OIDC Authorization Request Parameters

## Change
Validate the complete authorization request returned by the configured URL builder before redirecting the browser. Require the configured client ID and callback URI, authorization-code response type, OpenID Connect scope, generated state and nonce, and the exact S256 PKCE challenge.

## Regression coverage
- Reject a builder that substitutes another client ID.
- Reject a builder that changes PKCE to the weaker plain method.
- Existing startup rollback tests verify failed setup consumes the transaction and clears the transient state cookie.

## Verification
Run repository CI on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
