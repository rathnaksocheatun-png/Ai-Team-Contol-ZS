import { createHash } from "node:crypto";

const FILE_PATTERN = /^(\d{3})_[a-z0-9_]+\.sql$/;

export function reviewMigrationCatalog(migrations) {
  if (!Array.isArray(migrations)) throw new TypeError("Migrations must be an array.");
  const entries = migrations.map(item => {
    if (!item || typeof item.filename !== "string" || typeof item.sql !== "string") {
      throw new TypeError("Each migration requires filename and SQL text.");
    }
    const match = FILE_PATTERN.exec(item.filename);
    if (!match) throw new TypeError("Invalid migration filename: " + item.filename);
    return { version: Number(match[1]), filename: item.filename, sql: item.sql };
  }).sort((a, b) => a.version - b.version);

  const duplicates = [];
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].version === entries[i - 1].version) duplicates.push(entries[i].version);
  }
  const present = new Set(entries.map(item => item.version));
  const gaps = [];
  const maxVersion = entries.at(-1)?.version ?? 0;
  for (let expected = 1; expected <= maxVersion; expected++) {
    if (!present.has(expected)) gaps.push({ expected, found: entries.find(item => item.version > expected)?.version ?? null });
  }

  const requiredObjects = [
    { file: "005_github_app_installations.sql", prior: "001_initial_schema.sql", object: "github_accounts" },
    { file: "006_github_installation_state.sql", prior: "001_initial_schema.sql", object: "github_accounts" },
    { file: "007_execution_preflight_runs.sql", prior: "001_initial_schema.sql", object: "tasks" },
    { file: "008_execution_run_lifecycle.sql", prior: "007_execution_preflight_runs.sql", object: "task_execution_runs" },
    { file: "009_execution_queue_worker.sql", prior: "007_execution_preflight_runs.sql", object: "task_execution_runs" },
    { file: "010_execution_confirmation_challenges.sql", prior: "007_execution_preflight_runs.sql", object: "task_execution_runs" },
    { file: "011_provider_modes_and_xai.sql", prior: "002_provider_profiles.sql", object: "provider_profiles" },
    { file: "011_provider_modes_and_xai.sql", prior: "003_encrypted_provider_secrets.sql", object: "encrypted_provider_secrets" },
    { file: "012_session_csrf_tokens.sql", prior: "004_oidc_login_sessions.sql", object: "app_sessions" },
    { file: "013_owner_consistency_constraints.sql", prior: "007_execution_preflight_runs.sql", object: "task_execution_runs" },
    { file: "014_provider_secret_reference_integrity.sql", prior: "002_provider_profiles.sql", object: "provider_profiles" },
    { file: "014_provider_secret_reference_integrity.sql", prior: "003_encrypted_provider_secrets.sql", object: "encrypted_provider_secrets" },
    { file: "015_provider_secret_cleanup_jobs.sql", prior: "001_initial_schema.sql", object: "app_users" },
    { file: "017_shared_ai_learning_memory.sql", prior: "001_initial_schema.sql", object: "app_users" },
    { file: "018_office_processing_jobs.sql", prior: "001_initial_schema.sql", object: "app_users" },
    { file: "019_office_file_quarantine.sql", prior: "001_initial_schema.sql", object: "app_users" },
    { file: "020_provider_failover_assignments.sql", prior: "010_execution_confirmation_challenges.sql", object: "task_execution_runs" },
    { file: "021_execution_stage_ledger.sql", prior: "020_provider_failover_assignments.sql", object: "task_provider_assignments" },
    { file: "022_provider_failover_outbox.sql", prior: "021_execution_stage_ledger.sql", object: "task_execution_stages" },
    { file: "023_provider_failover_evidence.sql", prior: "022_provider_failover_outbox.sql", object: "task_provider_failover_outbox" },
    { file: "024_approved_plan_failover_binding.sql", prior: "023_provider_failover_evidence.sql", object: "task_provider_failover_outbox" },
    { file: "025_failover_failed_stage_binding.sql", prior: "024_approved_plan_failover_binding.sql", object: "task_provider_failover_outbox" },
    { file: "026_durable_stage_attempt_ledger.sql", prior: "025_failover_failed_stage_binding.sql", object: "task_provider_failover_outbox" },
    { file: "027_private_train_ai_isolation.sql", prior: "001_initial_schema.sql", object: "app_users" },
    { file: "028_provider_failover_retry_budget.sql", prior: "021_execution_stage_ledger.sql", object: "task_execution_stages" },
    { file: "033_atomic_execution_admission.sql", prior: "010_execution_confirmation_challenges.sql", object: "task_execution_runs" },
    { file: "034_github_write_approvals.sql", prior: "001_initial_schema.sql", object: "app_users" },
    { file: "034_github_write_approvals.sql", prior: "005_github_app_installations.sql", object: "github_accounts" },
    { file: "034_github_write_approvals.sql", prior: "013_owner_consistency_constraints.sql", object: "github_accounts" },
    { file: "035_github_approval_confirmation_challenges.sql", prior: "034_github_write_approvals.sql", object: "github_write_approvals" },
    { file: "035_github_approval_confirmation_challenges.sql", prior: "005_github_app_installations.sql", object: "github_accounts" }
  ];

  const normalizeSql = value => value.replace(/\s+/g, " ").replace(/\s*([(),])\s*/g, "$1").trim();
  const requiredSqlFragments = [
    { file: "011_provider_modes_and_xai.sql", fragment: "ALTER TABLE provider_profiles ADD CONSTRAINT provider_profiles_provider_id_check CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai'))" },
    { file: "011_provider_modes_and_xai.sql", fragment: "ALTER TABLE encrypted_provider_secrets ADD CONSTRAINT encrypted_provider_secrets_provider_id_check CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai'))" },
    { file: "016_provider_limit_monitor.sql", fragment: "ADD CONSTRAINT provider_profiles_id_user_id_unique UNIQUE (id, user_id)" },
    { file: "016_provider_limit_monitor.sql", fragment: "FOREIGN KEY (profile_id, user_id) REFERENCES provider_profiles (id, user_id) ON DELETE CASCADE" },
    { file: "017_shared_ai_learning_memory.sql", fragment: "CHECK ((status = 'approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL) OR status <> 'approved')" },
    { file: "018_office_processing_jobs.sql", fragment: "UNIQUE (owner_user_id, idempotency_key)" },
    { file: "018_office_processing_jobs.sql", fragment: "CHECK (status <> 'succeeded' OR result_digest IS NOT NULL)" },
    { file: "018_office_processing_jobs.sql", fragment: "CHECK ((status IN ('leased','running') AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL) OR (status NOT IN ('leased','running') AND lease_owner IS NULL AND lease_expires_at IS NULL))" },
    { file: "019_office_file_quarantine.sql", fragment: "UNIQUE(owner_user_id,file_id)" },
    { file: "021_execution_stage_ledger.sql", fragment: "UNIQUE (execution_run_id, stage_id)" },
    { file: "021_execution_stage_ledger.sql", fragment: "UNIQUE (user_id, idempotency_key)" },
    { file: "021_execution_stage_ledger.sql", fragment: "FOREIGN KEY (execution_run_id, user_id) REFERENCES task_execution_runs (id, user_id) ON DELETE CASCADE" },
    { file: "021_execution_stage_ledger.sql", fragment: "FOREIGN KEY (provider_profile_id, user_id) REFERENCES provider_profiles (id, user_id) ON DELETE RESTRICT" },
    { file: "022_provider_failover_outbox.sql", fragment: "UNIQUE (execution_run_id, role, correlation_id)" },
    { file: "022_provider_failover_outbox.sql", fragment: "UNIQUE (checkpoint_id, execution_run_id, user_id, stage_id, role)" },
    { file: "022_provider_failover_outbox.sql", fragment: "FOREIGN KEY (checkpoint_id, execution_run_id, user_id, stage_id, role) REFERENCES task_execution_stages (checkpoint_id, execution_run_id, user_id, stage_id, role) ON DELETE CASCADE" },
    { file: "022_provider_failover_outbox.sql", fragment: "FOREIGN KEY (next_profile_id, user_id) REFERENCES provider_profiles (id, user_id) ON DELETE RESTRICT" },
    { file: "023_provider_failover_evidence.sql", fragment: "FOREIGN KEY (evidence_profile_id, user_id) REFERENCES provider_profiles (id, user_id) ON DELETE RESTRICT" },
    { file: "023_provider_failover_evidence.sql", fragment: "evidence_category = reason_code" },
    { file: "024_approved_plan_failover_binding.sql", fragment: "FOREIGN KEY (approval_id) REFERENCES task_approvals (id) ON DELETE RESTRICT" },
    { file: "024_approved_plan_failover_binding.sql", fragment: "ADD COLUMN approved_plan_sha256 CHAR(64)" },
    { file: "025_failover_failed_stage_binding.sql", fragment: "ADD COLUMN failed_stage_id TEXT" },
    { file: "025_failover_failed_stage_binding.sql", fragment: "FOREIGN KEY (execution_run_id, user_id, failed_stage_id) REFERENCES task_execution_stages (execution_run_id, user_id, stage_id) ON DELETE CASCADE" },
    { file: "026_durable_stage_attempt_ledger.sql", fragment: "CREATE TABLE task_execution_stage_attempts" },
    { file: "026_durable_stage_attempt_ledger.sql", fragment: "ADD COLUMN failed_attempt_id UUID" },
    { file: "026_durable_stage_attempt_ledger.sql", fragment: "CREATE TRIGGER task_execution_stage_attempt_terminal_guard" },
    { file: "027_private_train_ai_isolation.sql", fragment: "ALTER TABLE admin_private_training_submissions FORCE ROW LEVEL SECURITY" },
    { file: "027_private_train_ai_isolation.sql", fragment: "admin_user_id = NULLIF(current_setting('app.admin_user_id', true), '')::uuid" },
    { file: "027_private_train_ai_isolation.sql", fragment: "ALTER TABLE personal_ai_training_submissions FORCE ROW LEVEL SECURITY" },
    { file: "027_private_train_ai_isolation.sql", fragment: "sharing_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (sharing_enabled = FALSE)" },
    { file: "027_private_train_ai_isolation.sql", fragment: "CREATE TRIGGER personal_ai_training_identity_guard" },
    { file: "028_provider_failover_retry_budget.sql", fragment: "ADD COLUMN max_provider_failovers INTEGER NOT NULL DEFAULT 1" },
    { file: "028_provider_failover_retry_budget.sql", fragment: "ADD COLUMN provider_failover_count INTEGER NOT NULL DEFAULT 0" },
    { file: "028_provider_failover_retry_budget.sql", fragment: "CHECK (provider_failover_count <= max_provider_failovers)" },
    { file: "033_atomic_execution_admission.sql", fragment: "CREATE TABLE task_execution_authorizations" },
    { file: "033_atomic_execution_admission.sql", fragment: "FOREIGN KEY (execution_run_id,user_id) REFERENCES task_execution_runs(id,user_id) ON DELETE CASCADE" },
    { file: "033_atomic_execution_admission.sql", fragment: "CREATE TABLE task_execution_admission_outbox" },
    { file: "033_atomic_execution_admission.sql", fragment: "event_type TEXT NOT NULL CHECK (event_type='execution.admitted')" },
    { file: "034_github_write_approvals.sql", fragment: "CREATE TABLE github_write_approvals" },
    { file: "034_github_write_approvals.sql", fragment: "CREATE TABLE github_write_approval_events" },
    { file: "034_github_write_approvals.sql", fragment: "CHECK (cardinality(scopes)=2 AND scopes @> ARRAY['contents:write','pull_requests:write']::text[] AND scopes <@ ARRAY['contents:write','pull_requests:write']::text[])" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "CREATE TABLE github_write_approval_confirmation_challenges" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "CREATE TABLE github_write_approval_confirmation_challenges" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "token_sha256 CHAR(64) NOT NULL UNIQUE" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "FOREIGN KEY (github_account_id,user_id) REFERENCES github_accounts(id,user_id) ON DELETE RESTRICT" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "FOREIGN KEY (approval_id) REFERENCES github_write_approvals(id) ON DELETE CASCADE" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "CHECK (expires_at <= approval_expires_at)" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "CHECK ((consumed_at IS NULL AND approval_id IS NULL) OR (consumed_at IS NOT NULL AND approval_id IS NOT NULL))" }
  ];
  const schemaIssues = requiredSqlFragments.filter(item => {
    const source = entries.find(entry => entry.filename === item.file)?.sql ?? "";
    return !normalizeSql(source).includes(normalizeSql(item.fragment));
  }).map(item => ({ ...item, reason: "Required schema compatibility fragment is missing." }));

  const names = new Set(entries.map(item => item.filename));
  const dependencyIssues = requiredObjects.filter(dep => {
    if (!names.has(dep.file) || !names.has(dep.prior)) return true;
    const source = entries.find(item => item.filename === dep.prior)?.sql ?? "";
    return !source.includes("CREATE TABLE " + dep.object) &&
      !source.includes("ALTER TABLE " + dep.object);
  }).map(dep => ({ ...dep, reason: "Required predecessor file/object is missing." }));

  const destructive = entries.filter(item => /\bDROP\s+TABLE\b|\bDROP\s+COLUMN\b|\bTRUNCATE\b|\bDELETE\s+FROM\b/i.test(item.sql.replace(/--.*$/gm, ""))).map(item => item.filename);
  const checksums = entries.map(item => Object.freeze({
    filename: item.filename,
    sha256: createHash("sha256").update(item.sql, "utf8").digest("hex")
  }));

  return Object.freeze({
    count: entries.length,
    orderedFiles: entries.map(item => item.filename),
    duplicates: Object.freeze(duplicates),
    gaps: Object.freeze(gaps),
    dependencyIssues: Object.freeze(dependencyIssues),
    schemaIssues: Object.freeze(schemaIssues),
    destructive: Object.freeze(destructive),
    checksums: Object.freeze(checksums),
    valid: entries.length > 0 && duplicates.length === 0 && gaps.length === 0 && dependencyIssues.length === 0 && schemaIssues.length === 0 && destructive.length === 0
  });
}
)" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "FOREIGN KEY (github_account_id,user_id) REFERENCES github_accounts(id,user_id) ON DELETE RESTRICT" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "FOREIGN KEY (approval_id) REFERENCES github_write_approvals(id) ON DELETE CASCADE" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "CHECK (expires_at <= approval_expires_at)" },
    { file: "035_github_approval_confirmation_challenges.sql", fragment: "CHECK ((consumed_at IS NULL AND approval_id IS NULL) OR (consumed_at IS NOT NULL AND approval_id IS NOT NULL))" }
  ];
  const schemaIssues = requiredSqlFragments.filter(item => {
    const source = entries.find(entry => entry.filename === item.file)?.sql ?? "";
    return !normalizeSql(source).includes(normalizeSql(item.fragment));
  }).map(item => ({ ...item, reason: "Required schema compatibility fragment is missing." }));

  const names = new Set(entries.map(item => item.filename));
  const dependencyIssues = requiredObjects.filter(dep => {
    if (!names.has(dep.file) || !names.has(dep.prior)) return true;
    const source = entries.find(item => item.filename === dep.prior)?.sql ?? "";
    return !source.includes("CREATE TABLE " + dep.object) &&
      !source.includes("ALTER TABLE " + dep.object);
  }).map(dep => ({ ...dep, reason: "Required predecessor file/object is missing." }));

  const destructive = entries.filter(item => /\bDROP\s+TABLE\b|\bDROP\s+COLUMN\b|\bTRUNCATE\b|\bDELETE\s+FROM\b/i.test(item.sql.replace(/--.*$/gm, ""))).map(item => item.filename);
  const checksums = entries.map(item => Object.freeze({
    filename: item.filename,
    sha256: createHash("sha256").update(item.sql, "utf8").digest("hex")
  }));

  return Object.freeze({
    count: entries.length,
    orderedFiles: entries.map(item => item.filename),
    duplicates: Object.freeze(duplicates),
    gaps: Object.freeze(gaps),
    dependencyIssues: Object.freeze(dependencyIssues),
    schemaIssues: Object.freeze(schemaIssues),
    destructive: Object.freeze(destructive),
    checksums: Object.freeze(checksums),
    valid: entries.length > 0 && duplicates.length === 0 && gaps.length === 0 && dependencyIssues.length === 0 && schemaIssues.length === 0 && destructive.length === 0
  });
}
