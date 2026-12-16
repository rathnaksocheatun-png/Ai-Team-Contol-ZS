# Phase 257: require private identity authorization policy

## Summary
- Make the private OIDC identity authorization adapter a required login-flow dependency.
- Remove the optional-policy branch so a missing policy cannot silently permit any otherwise-valid identity.
- Update test fixtures to supply an explicit allow policy and add a constructor regression for a missing policy.

## Security behavior
OIDC token validation alone does not establish application membership or authorization. Login flow construction now fails when the private identity policy is absent; production runtime continues to supply its configured policy.

## Verification
Regression tests use injected adapters. Draft for review; no merge or deployment.
