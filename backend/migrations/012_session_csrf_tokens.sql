-- Phase 43: one-time, session-bound CSRF token hashes.
-- Existing sessions begin without a token and obtain one through GET /auth/csrf.
ALTER TABLE app_sessions ADD COLUMN csrf_token_hash CHAR(64);
