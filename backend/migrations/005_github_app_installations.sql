-- Phase 23: GitHub App installation account metadata only.
-- Installation credentials are issued just-in-time by the injected GitHub App
-- client and must never be stored in this table.
ALTER TABLE github_accounts
  ADD COLUMN installation_id BIGINT,
  ADD COLUMN account_type TEXT NOT NULL DEFAULT 'User';
CREATE UNIQUE INDEX github_accounts_installation_unique
  ON github_accounts(installation_id) WHERE installation_id IS NOT NULL AND revoked_at IS NULL;
-- connected_at is added by migration 006 before it is queried by the account store.
CREATE INDEX github_accounts_user_active_idx
  ON github_accounts(user_id, created_at DESC) WHERE revoked_at IS NULL;
