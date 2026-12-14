-- Phase 77: Admin-governed shared AI learning memory.
-- Stores verified lessons only; never credentials, raw prompts, or private reasoning.
CREATE TABLE ai_learning_memories (
  id UUID PRIMARY KEY,
  created_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES app_users(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (category IN ('problem','root_cause','resolution','lesson','preference','workflow')),
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 180),
  body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 8000),
  tags TEXT[] NOT NULL DEFAULT '{}',
  source_reference TEXT NOT NULL CHECK (length(source_reference) BETWEEN 1 AND 128),
  provider_scope TEXT[] NOT NULL DEFAULT ARRAY['openai','anthropic','google','deepseek','xai']::text[],
  status TEXT NOT NULL DEFAULT 'pending_admin_review' CHECK (status IN ('pending_admin_review','approved','archived')),
  visibility TEXT NOT NULL DEFAULT 'internal_ai_only' CHECK (visibility = 'internal_ai_only'),
  current_revision INTEGER NOT NULL DEFAULT 1 CHECK (current_revision BETWEEN 1 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  CHECK (cardinality(tags) <= 20),
  CHECK (cardinality(provider_scope) BETWEEN 1 AND 5),
  CHECK (provider_scope <@ ARRAY['openai','anthropic','google','deepseek','xai']::text[]),
  CHECK ((status = 'approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL) OR status <> 'approved')
);
CREATE INDEX ai_learning_memories_status_updated_idx ON ai_learning_memories(status, updated_at DESC);
CREATE INDEX ai_learning_memories_provider_scope_idx ON ai_learning_memories USING GIN(provider_scope);
CREATE TABLE ai_learning_memory_revisions (
  memory_id UUID NOT NULL REFERENCES ai_learning_memories(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 100),
  category TEXT NOT NULL CHECK (category IN ('problem','root_cause','resolution','lesson','preference','workflow')),
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 180),
  body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 8000),
  tags TEXT[] NOT NULL DEFAULT '{}',
  source_reference TEXT NOT NULL CHECK (length(source_reference) BETWEEN 1 AND 128),
  status TEXT NOT NULL CHECK (status IN ('pending_admin_review','approved','archived')),
  changed_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  change_note TEXT CHECK (change_note IS NULL OR length(change_note) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (memory_id, revision),
  CHECK (cardinality(tags) <= 20)
);
CREATE INDEX ai_learning_memory_revisions_created_idx ON ai_learning_memory_revisions(memory_id, created_at DESC);
CREATE TABLE ai_learning_memory_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  memory_id UUID NOT NULL REFERENCES ai_learning_memories(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('proposed','approved','revision_proposed','archived')),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 100),
  safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_learning_memory_events_memory_created_idx ON ai_learning_memory_events(memory_id, created_at DESC);
