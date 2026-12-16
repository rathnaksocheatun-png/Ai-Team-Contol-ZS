-- Phase 219: durable, owner-bound, one-time confirmation challenges.
-- CI/disposable PostgreSQL only until separately reviewed and authorized.
CREATE TABLE github_write_approval_confirmation_challenges (
 id UUID PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 github_account_id UUID NOT NULL,
 token_sha256 CHAR(64) NOT NULL UNIQUE CHECK (token_sha256 ~ '^[a-f0-9]{64}$'),
 repository_id TEXT NOT NULL CHECK (length(repository_id) BETWEEN 1 AND 128),
 base_ref TEXT NOT NULL CHECK (length(base_ref) BETWEEN 1 AND 255),
 base_sha CHAR(40) NOT NULL CHECK (base_sha ~ '^[a-f0-9]{40}$'),
 plan_sha256 CHAR(64) NOT NULL CHECK (plan_sha256 ~ '^[a-f0-9]{64}$'),
 manifest_sha256 CHAR(64) NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
 scopes TEXT[] NOT NULL CHECK (
   cardinality(scopes)=2
   AND scopes @> ARRAY['contents:write','pull_requests:write']::text[]
   AND scopes <@ ARRAY['contents:write','pull_requests:write']::text[]
 ),
 approval_expires_at TIMESTAMPTZ NOT NULL,
 created_at TIMESTAMPTZ NOT NULL,
 expires_at TIMESTAMPTZ NOT NULL,
 consumed_at TIMESTAMPTZ,
 approval_id UUID UNIQUE,
 FOREIGN KEY (github_account_id,user_id)
   REFERENCES github_accounts(id,user_id) ON DELETE RESTRICT,
 FOREIGN KEY (approval_id)
   REFERENCES github_write_approvals(id) ON DELETE CASCADE,
 CHECK (expires_at > created_at),
 CHECK (expires_at <= approval_expires_at),
 CHECK (approval_expires_at > created_at),
 CHECK (
   (consumed_at IS NULL AND approval_id IS NULL)
   OR (consumed_at IS NOT NULL AND approval_id IS NOT NULL)
 )
);
CREATE INDEX github_write_approval_challenges_owner_idx
 ON github_write_approval_confirmation_challenges(user_id,created_at DESC);
CREATE INDEX github_write_approval_challenges_expiry_idx
 ON github_write_approval_confirmation_challenges(expires_at)
 WHERE consumed_at IS NULL;
