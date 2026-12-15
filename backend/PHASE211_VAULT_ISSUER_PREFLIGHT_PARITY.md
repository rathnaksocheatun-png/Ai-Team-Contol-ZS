# Phase 211: vault key and OIDC issuer preflight parity

## Finding

The static production configuration preflight did not fully match runtime validation:
- Runtime trims required environment values before validating them, including `VAULT_MASTER_KEY`; preflight validated the raw vault-key string and could reject a value runtime accepts.
- Runtime's `createPrivateIdentityPolicy` rejects OIDC issuer strings longer than 512 characters; preflight previously checked URL safety but omitted that same bound.

## Changes

- Validate the trimmed vault master key using the same canonical base64 and 32-byte requirements.
- Enforce the 512-character OIDC issuer bound in preflight.
- Add focused regression tests for both cases.

## Safety

- Static configuration validation and tests only.
- No production credentials, database, provider writes, worker activation, merge, or deployment.
- Draft PR for human review.
