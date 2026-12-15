-- Phase 193: durable GitHub-specific approval grants; CI-only until separately approved rollout.
CREATE TABLE github_write_approvals (
 id UUID PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 github_account_id UUID NOT NULL REFERENCES github_accounts(id) ON DELETE RESTRICT,
 repository_id TEXT NOT NULL CHECK(length(repository_id) BETWEEN 1 AND 128),
 base_ref TEXT NOT NULL CHECK(length(base_ref) BETWEEN 1 AND 255),
 base_sha CHAR(40) NOT NULL CHECK(base_sha ~ '^[a-f0-9]{40}$'),
 plan_sha256 CHAR(64) NOT NULL CHECK(plan_sha256 ~ '^[a-f0-9]{64}$'),
 manifest_sha256 CHAR(64) NOT NULL CHECK(manifest_sha256 ~ '^[a-f0-9]{64}$'),
 scopes TEXT[] NOT NULL CHECK(cardinality(scopes)=2 AND scopes @> ARRAY['contents:write','pull_requests:write']::text[] AND scopes <@ ARRAY['contents:write','pull_requests:write']::text[]),
 status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','consumed','revoked','expired')),
 created_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ NOT NULL,
 consumed_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL,
 CHECK(expires_at>created_at),
 CHECK((status='consumed' AND consumed_at IS NOT NULL) OR status<>'consumed'),
 CHECK((status='revoked' AND revoked_at IS NOT NULL) OR status<>'revoked')
);
CREATE INDEX github_write_approvals_owner_idx ON github_write_approvals(user_id,created_at DESC);
CREATE INDEX github_write_approvals_expiry_idx ON github_write_approvals(expires_at) WHERE status='approved';
CREATE TABLE github_write_approval_events (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 approval_id UUID NOT NULL REFERENCES github_write_approvals(id) ON DELETE CASCADE,
 user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 event_type TEXT NOT NULL CHECK(event_type IN ('created','consumed','revoked','expired')),
 safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
 created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX github_write_approval_events_owner_idx ON github_write_approval_events(user_id,created_at DESC);
