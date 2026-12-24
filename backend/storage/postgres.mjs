import { readFileSync } from "node:fs";

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

function assertNamespace(namespace) {
  if (typeof namespace !== "string" || !IDENTIFIER.test(namespace)) {
    throw new TypeError("Storage namespace must be a lowercase SQL-safe identifier.");
  }
}

export async function ensurePostgresSchema(pool) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aitcc_ephemeral_records (
      record_key text PRIMARY KEY,
      payload jsonb NOT NULL,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS aitcc_ephemeral_records_expiry_idx ON aitcc_ephemeral_records (expires_at)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aitcc_github_identities (
      owner_id text NOT NULL,
      account_id text NOT NULL,
      login text NOT NULL,
      display_name text,
      avatar_url text,
      encrypted_access_token jsonb NOT NULL,
      encrypted_refresh_token jsonb,
      token_expires_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (owner_id, account_id)
    )
  `);
  await pool.query("ALTER TABLE aitcc_github_identities ADD COLUMN IF NOT EXISTS encrypted_refresh_token jsonb");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aitcc_provider_credentials (
      owner_id text NOT NULL,
      provider_id text NOT NULL,
      credential_id text NOT NULL,
      encrypted_secret jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (owner_id, provider_id, credential_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aitcc_private_training (
      owner_id text NOT NULL,
      note_id text NOT NULL,
      title text NOT NULL,
      content text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (owner_id, note_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aitcc_tasks (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      github_account_id text NOT NULL,
      github_login text NOT NULL,
      repository text NOT NULL,
      description text NOT NULL,
      status text NOT NULL CHECK (status IN ('queued','planning','awaiting_approval','approved','executing','verifying','completed','failed','cancelled')),
      task_version integer NOT NULL DEFAULT 1 CHECK (task_version > 0),
      idempotency_key uuid NOT NULL,
      plan jsonb,
      approval_digest char(64),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (owner_id, idempotency_key)
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS aitcc_tasks_owner_created_idx ON aitcc_tasks (owner_id, created_at DESC)");
  await pool.query(`CREATE TABLE IF NOT EXISTS aitcc_ai_usage_budgets (
    owner_id text NOT NULL, provider_id text NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai')),
    period_start date NOT NULL, budget_micros bigint NOT NULL CHECK (budget_micros >= 0),
    reserved_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
    spent_micros bigint NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (owner_id, provider_id, period_start)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS aitcc_ai_usage_reservations (
    reservation_id uuid PRIMARY KEY, owner_id text NOT NULL, provider_id text NOT NULL,
    period_start date NOT NULL, reserved_micros bigint NOT NULL CHECK (reserved_micros > 0),
    actual_micros bigint, status text NOT NULL CHECK (status IN ('reserved','settled','released')),
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (owner_id, provider_id, period_start)
      REFERENCES aitcc_ai_usage_budgets(owner_id, provider_id, period_start)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS aitcc_ai_usage_owner_budgets (
    owner_id text NOT NULL, period_start date NOT NULL,
    budget_micros bigint NOT NULL CHECK (budget_micros >= 0),
    reserved_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
    spent_micros bigint NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, period_start)
  )`);
  // Backfill aggregate totals from legacy per-provider rows before enforcing the shared cap.
  await pool.query(`INSERT INTO aitcc_ai_usage_owner_budgets (owner_id,period_start,budget_micros,reserved_micros,spent_micros)
    SELECT owner_id,period_start,MIN(budget_micros),SUM(reserved_micros),SUM(spent_micros)
    FROM aitcc_ai_usage_budgets GROUP BY owner_id,period_start
    ON CONFLICT (owner_id,period_start) DO UPDATE SET
      budget_micros=LEAST(aitcc_ai_usage_owner_budgets.budget_micros,EXCLUDED.budget_micros),
      reserved_micros=GREATEST(aitcc_ai_usage_owner_budgets.reserved_micros,EXCLUDED.reserved_micros),
      spent_micros=GREATEST(aitcc_ai_usage_owner_budgets.spent_micros,EXCLUDED.spent_micros),
      updated_at=now()`);
  await pool.query("CREATE INDEX IF NOT EXISTS aitcc_ai_usage_owner_period_idx ON aitcc_ai_usage_reservations (owner_id, period_start DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS aitcc_ai_usage_reservations_owner_active_idx ON aitcc_ai_usage_reservations (owner_id, period_start) WHERE status = 'reserved'");

  await pool.query("ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS worker_lease_token uuid");
  await pool.query("ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS worker_lease_expires_at timestamptz");
  await pool.query("ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS planning_attempts integer NOT NULL DEFAULT 0");
  await pool.query("ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS approval_expires_at timestamptz");
  // A task's ID is globally unique, but the composite key makes owner binding
  // enforceable by PostgreSQL for every dependent audit row as well.
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS aitcc_tasks_id_owner_uidx ON aitcc_tasks (id, owner_id)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aitcc_rate_limits (
      scope_key text PRIMARY KEY,
      window_started_at timestamptz NOT NULL,
      request_count integer NOT NULL CHECK (request_count > 0),
      expires_at timestamptz NOT NULL
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS aitcc_rate_limits_expiry_idx ON aitcc_rate_limits (expires_at)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aitcc_task_audit_events (
      event_id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      task_id uuid NOT NULL REFERENCES aitcc_tasks(id) ON DELETE CASCADE,
      event_type text NOT NULL,
      payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS aitcc_task_audit_owner_created_idx ON aitcc_task_audit_events (owner_id, created_at DESC)");
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'aitcc_task_audit_owner_task_fk'
          AND conrelid = 'aitcc_task_audit_events'::regclass
      ) THEN
        ALTER TABLE aitcc_task_audit_events
          ADD CONSTRAINT aitcc_task_audit_owner_task_fk
          FOREIGN KEY (task_id, owner_id)
          REFERENCES aitcc_tasks (id, owner_id)
          ON DELETE CASCADE;
      END IF;
    END;
    $$;
  `);
}

export function createPostgresStorage({ pool, namespace }) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  assertNamespace(namespace);
  const keyFor = key => namespace + ":" + key;

  return Object.freeze({
    async putIfAbsent(key, value, ttlMs) {
      if (typeof key !== "string" || !Number.isSafeInteger(ttlMs) || ttlMs < 1) {
        throw new TypeError("A key and positive integer TTL are required.");
      }
      const result = await pool.query(
        "INSERT INTO aitcc_ephemeral_records (record_key, payload, expires_at) VALUES ($1, $2::jsonb, now() + ($3::double precision * interval '1 millisecond')) ON CONFLICT (record_key) DO UPDATE SET payload = EXCLUDED.payload, expires_at = EXCLUDED.expires_at WHERE aitcc_ephemeral_records.expires_at <= now() RETURNING record_key",
        [keyFor(key), JSON.stringify(value), ttlMs]
      );
      return result.rowCount === 1;
    },

    async get(key) {
      const result = await pool.query(
        "SELECT payload FROM aitcc_ephemeral_records WHERE record_key = $1 AND expires_at > now()",
        [keyFor(key)]
      );
      return result.rows[0]?.payload ?? null;
    },

    async take(key) {
      const result = await pool.query(
        "DELETE FROM aitcc_ephemeral_records WHERE record_key = $1 RETURNING payload",
        [keyFor(key)]
      );
      return result.rows[0]?.payload ?? null;
    },

    async takeIfSession(key, sessionId) {
      const result = await pool.query(
        "DELETE FROM aitcc_ephemeral_records WHERE record_key = $1 AND payload->>'sessionId' = $2 RETURNING payload",
        [keyFor(key), sessionId]
      );
      return result.rows[0]?.payload ?? null;
    },

    async takeIfOwner(key, ownerId) {
      const result = await pool.query(
        "DELETE FROM aitcc_ephemeral_records WHERE record_key = $1 AND payload->>'ownerId' = $2 RETURNING payload",
        [keyFor(key), ownerId]
      );
      return result.rows[0]?.payload ?? null;
    }
  });
}

export function resolvePostgresSslConfig(env = process.env) {
  if (env.DATABASE_SSL_REJECT_UNAUTHORIZED === "false") {
    throw new Error(
      "Disabling PostgreSQL TLS certificate verification (DATABASE_SSL_REJECT_UNAUTHORIZED=false) is not allowed. " +
      "Configure the trusted CA bundle via DATABASE_SSL_CA, DATABASE_SSL_CA_FILE, or NODE_EXTRA_CA_CERTS."
    );
  }
  if (env.DATABASE_SSL === "disable") {
    if (env.NODE_ENV === "production" || env.AI_PLANNING_WORKER_ENVIRONMENT === "staging") {
      throw new Error("DATABASE_SSL=disable is not allowed in staging or production.");
    }
    return false;
  }
  const inlineCa = typeof env.DATABASE_SSL_CA === "string" && env.DATABASE_SSL_CA.trim()
    ? env.DATABASE_SSL_CA.replace(/\\n/g, "\n").trim()
    : null;
  const caFile = typeof env.DATABASE_SSL_CA_FILE === "string" && env.DATABASE_SSL_CA_FILE.trim()
    ? env.DATABASE_SSL_CA_FILE.trim()
    : null;
  if (inlineCa && caFile) {
    throw new Error("Specify only one of DATABASE_SSL_CA or DATABASE_SSL_CA_FILE.");
  }
  let ca;
  if (inlineCa) {
    ca = inlineCa;
  } else if (caFile) {
    ca = readFileSync(caFile, "utf8").trim();
  }
  if (ca !== undefined && (!ca.includes("-----BEGIN CERTIFICATE-----") || !ca.includes("-----END CERTIFICATE-----"))) {
    throw new Error("Configured PostgreSQL CA bundle must contain at least one PEM certificate.");
  }
  return ca ? Object.freeze({ rejectUnauthorized: true, ca }) : Object.freeze({ rejectUnauthorized: true });
}

export async function createConfiguredPostgresPool({
  connectionString = process.env.DATABASE_URL,
  env = process.env
} = {}) {
  if (typeof connectionString !== "string" || !connectionString.trim()) {
    throw new Error("DATABASE_URL is required for persistent storage.");
  }
  const ssl = resolvePostgresSslConfig(env);
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl
  });
  await pool.query("SELECT 1");
  return pool;
}

export function createGitHubIdentityStore({ pool }) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  return Object.freeze({
    async upsert({ ownerId, accountId, login, displayName = null, avatarUrl = null, encryptedAccessToken, encryptedRefreshToken = null, tokenExpiresAt = null }) {
      await pool.query(
        `INSERT INTO aitcc_github_identities
          (owner_id, account_id, login, display_name, avatar_url, encrypted_access_token, encrypted_refresh_token, token_expires_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
         ON CONFLICT (owner_id, account_id) DO UPDATE SET
          login = EXCLUDED.login,
          display_name = EXCLUDED.display_name,
          avatar_url = EXCLUDED.avatar_url,
          encrypted_access_token = EXCLUDED.encrypted_access_token,
          encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
          token_expires_at = EXCLUDED.token_expires_at,
          updated_at = now()`,
        [ownerId, String(accountId), login, displayName, avatarUrl, JSON.stringify(encryptedAccessToken), encryptedRefreshToken ? JSON.stringify(encryptedRefreshToken) : null, tokenExpiresAt]
      );
    },
    async list(ownerId) {
      const result = await pool.query(
        "SELECT account_id, login, display_name, avatar_url, token_expires_at FROM aitcc_github_identities WHERE owner_id = $1 ORDER BY login",
        [ownerId]
      );
      return result.rows;
    },
    async get(ownerId, accountId) {
      const result = await pool.query(
        "SELECT account_id, login, display_name, avatar_url, encrypted_access_token, encrypted_refresh_token, token_expires_at FROM aitcc_github_identities WHERE owner_id = $1 AND account_id = $2",
        [ownerId, String(accountId)]
      );
      return result.rows[0] ?? null;
    },
    async remove(ownerId, accountId) {
      const result = await pool.query(
        "DELETE FROM aitcc_github_identities WHERE owner_id = $1 AND account_id = $2 RETURNING account_id",
        [ownerId, String(accountId)]
      );
      return result.rowCount === 1;
    }
  });
}

export function createProviderCredentialStore({ pool }) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  return Object.freeze({
    async upsert({ ownerId, providerId, credentialId, envelope }) {
      await pool.query(
        `INSERT INTO aitcc_provider_credentials (owner_id, provider_id, credential_id, encrypted_secret)
         VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (owner_id, provider_id, credential_id) DO UPDATE SET
          encrypted_secret = EXCLUDED.encrypted_secret, updated_at = now()`,
        [ownerId, providerId, credentialId, JSON.stringify(envelope)]
      );
    },
    async get(ownerId, providerId, credentialId) {
      const result = await pool.query(
        "SELECT encrypted_secret FROM aitcc_provider_credentials WHERE owner_id = $1 AND provider_id = $2 AND credential_id = $3",
        [ownerId, providerId, credentialId]
      );
      return result.rows[0]?.encrypted_secret ?? null;
    },
    async list(ownerId) {
      const result = await pool.query(
        "SELECT provider_id, credential_id, created_at, updated_at FROM aitcc_provider_credentials WHERE owner_id = $1 ORDER BY provider_id, credential_id",
        [ownerId]
      );
      return result.rows;
    },
    async remove(ownerId, providerId, credentialId) {
      const result = await pool.query(
        "DELETE FROM aitcc_provider_credentials WHERE owner_id = $1 AND provider_id = $2 AND credential_id = $3 RETURNING credential_id",
        [ownerId, providerId, credentialId]
      );
      return result.rowCount === 1;
    }
  });
}

export function createPrivateTrainingStore({ pool }) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  return Object.freeze({
    async upsert({ ownerId, noteId, title, content }) {
      await pool.query(
        `INSERT INTO aitcc_private_training (owner_id, note_id, title, content)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (owner_id, note_id) DO UPDATE SET
          title = EXCLUDED.title, content = EXCLUDED.content, updated_at = now()`,
        [ownerId, noteId, title, content]
      );
    },
    async list(ownerId) {
      const result = await pool.query(
        "SELECT note_id, title, content, created_at, updated_at FROM aitcc_private_training WHERE owner_id = $1 ORDER BY updated_at DESC",
        [ownerId]
      );
      return result.rows;
    },
    async remove(ownerId, noteId) {
      const result = await pool.query(
        "DELETE FROM aitcc_private_training WHERE owner_id = $1 AND note_id = $2 RETURNING note_id",
        [ownerId, noteId]
      );
      return result.rowCount === 1;
    }
  });
}


export function createPostgresRateLimitStore({ pool }) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  return Object.freeze({
    async consume(scopeKey, limit, windowMs) {
      if (typeof scopeKey !== "string" || !/^[a-f0-9]{64}$/.test(scopeKey) ||
          !Number.isSafeInteger(limit) || limit < 1 ||
          !Number.isSafeInteger(windowMs) || windowMs < 1000) {
        throw new TypeError("A hashed scope key, positive limit, and window of at least one second are required.");
      }
      const inserted = await pool.query(
        `INSERT INTO aitcc_rate_limits (scope_key, window_started_at, request_count, expires_at)
         VALUES ($1, now(), 1, now() + ($3::double precision * interval '1 millisecond'))
         ON CONFLICT (scope_key) DO UPDATE SET
           window_started_at = CASE
             WHEN aitcc_rate_limits.window_started_at <= now() - ($3::double precision * interval '1 millisecond')
             THEN now() ELSE aitcc_rate_limits.window_started_at END,
           request_count = CASE
             WHEN aitcc_rate_limits.window_started_at <= now() - ($3::double precision * interval '1 millisecond')
             THEN 1 ELSE aitcc_rate_limits.request_count + 1 END,
           expires_at = CASE
             WHEN aitcc_rate_limits.window_started_at <= now() - ($3::double precision * interval '1 millisecond')
             THEN now() + ($3::double precision * interval '1 millisecond')
             ELSE aitcc_rate_limits.expires_at END
         WHERE aitcc_rate_limits.window_started_at <= now() - ($3::double precision * interval '1 millisecond')
            OR aitcc_rate_limits.request_count < $2
         RETURNING request_count`,
        [scopeKey, limit, windowMs]
      );
      if (inserted.rowCount === 1) return Object.freeze({ allowed: true, remaining: Math.max(0, limit - inserted.rows[0].request_count) });
      const current = await pool.query(
        "SELECT GREATEST(0, CEIL(EXTRACT(EPOCH FROM (expires_at - now())) * 1000))::integer AS retry_after_ms FROM aitcc_rate_limits WHERE scope_key = $1",
        [scopeKey]
      );
      return Object.freeze({ allowed: false, remaining: 0, retryAfterMs: current.rows[0]?.retry_after_ms ?? windowMs });
    },
    async purgeExpired() {
      const result = await pool.query("DELETE FROM aitcc_rate_limits WHERE expires_at <= now()");
      return result.rowCount;
    }
  });
}
