-- Phase 5 initial PostgreSQL schema proposal.
-- Apply only after selecting and reviewing a managed database provider.
-- Never store raw OAuth tokens, API keys, or private keys in these tables.

CREATE TABLE app_users (
  id UUID PRIMARY KEY,
  auth_subject TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE github_accounts (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider_account_id TEXT NOT NULL,
  login TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  UNIQUE (user_id, provider_account_id)
);

CREATE TABLE tasks (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  github_account_id UUID NOT NULL REFERENCES github_accounts(id) ON DELETE RESTRICT,
  repository_id TEXT NOT NULL,
  repository_full_name TEXT NOT NULL,
  plan_text TEXT NOT NULL,
  plan_sha256 CHAR(64) NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'draft', 'approved', 'queued', 'running', 'completed',
    'failed', 'cancel_requested', 'cancelled'
  )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  CHECK ((status = 'draft' AND approved_at IS NULL) OR status <> 'draft')
);

CREATE TABLE task_approvals (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  github_account_id UUID NOT NULL REFERENCES github_accounts(id) ON DELETE RESTRICT,
  repository_id TEXT NOT NULL,
  plan_sha256 CHAR(64) NOT NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  invalidated_at TIMESTAMPTZ
);

CREATE TABLE task_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX tasks_user_created_idx ON tasks(user_id, created_at DESC);
CREATE INDEX tasks_status_created_idx ON tasks(status, created_at);
CREATE INDEX github_accounts_user_idx ON github_accounts(user_id);
CREATE INDEX task_events_task_created_idx ON task_events(task_id, created_at);

-- Application transaction rules:
-- 1. Verify the selected GitHub account belongs to the authenticated user.
-- 2. Verify repository access against GitHub immediately before queueing.
-- 3. Approval must bind user, account, repository, plan digest, and expiry.
-- 4. Any change to those values invalidates prior approval.
-- 5. Enforce status transitions under a row lock / transaction.
-- 6. Do not write secrets, tokens, authorization codes, or raw prompts to logs.
