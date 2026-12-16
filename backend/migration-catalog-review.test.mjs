import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { reviewMigrationCatalog } from "./migration-catalog-review.mjs";

const directory = new URL("./migrations/", import.meta.url);

async function loadCatalog() {
  const names = (await readdir(directory)).filter(name => name.endsWith(".sql"));
  return Promise.all(names.map(async filename => ({
    filename,
    sql: await readFile(new URL(filename, directory), "utf8")
  })));
}

test("migration catalog has a contiguous ordered sequence and required predecessor objects", async () => {
  const report = reviewMigrationCatalog(await loadCatalog());
  assert.equal(report.count, 38);
  assert.deepEqual(report.duplicates, []);
  assert.deepEqual(report.gaps, []);
  assert.deepEqual(report.dependencyIssues, []);
  assert.deepEqual(report.schemaIssues, []);
  assert.equal(report.valid, true);
  assert.deepEqual(report.orderedFiles.map(name => name.slice(0, 3)), Array.from({ length: 38 }, (_, index) => String(index + 1).padStart(3, "0")));
});

test("catalog review rejects duplicate versions and sequence gaps", () => {
  const report = reviewMigrationCatalog([
    { filename: "001_base.sql", sql: "CREATE TABLE base(id int);" },
    { filename: "003_later.sql", sql: "SELECT 1;" },
    { filename: "003_duplicate.sql", sql: "SELECT 2;" }
  ]);
  assert.deepEqual(report.duplicates, [3]);
  assert.deepEqual(report.gaps, [{ expected: 2, found: 3 }]);
  assert.equal(report.valid, false);
});

test("catalog review detects missing critical provider and queue schema constraints", async () => {
  const catalog = await loadCatalog();
  const changed = catalog.map(item => item.filename === "018_office_processing_jobs.sql"
    ? { ...item, sql: item.sql.replace("UNIQUE (owner_user_id, idempotency_key)", "UNIQUE (id)") }
    : item);
  const report = reviewMigrationCatalog(changed);
  assert.equal(report.valid, false);
  assert.ok(report.schemaIssues.some(issue => issue.file === "018_office_processing_jobs.sql" && issue.fragment.includes("UNIQUE (owner_user_id, idempotency_key)")));
});

test("catalog review enforces PostgreSQL session UUID and owner foreign-key constraints", async () => {
  const catalog = await loadCatalog();
  const withoutUuid = catalog.map(item => item.filename === "004_oidc_login_sessions.sql"
    ? { ...item, sql: item.sql.replace("id UUID PRIMARY KEY", "id TEXT PRIMARY KEY") }
    : item);
  const uuidReport = reviewMigrationCatalog(withoutUuid);
  assert.equal(uuidReport.valid, false);
  assert.ok(uuidReport.schemaIssues.some(issue => issue.file === "004_oidc_login_sessions.sql" && issue.fragment === "id UUID PRIMARY KEY"));

  const withoutOwnerBinding = catalog.map(item => item.filename === "004_oidc_login_sessions.sql"
    ? { ...item, sql: item.sql.replace("user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE", "user_id UUID NOT NULL") }
    : item);
  const ownerReport = reviewMigrationCatalog(withoutOwnerBinding);
  assert.equal(ownerReport.valid, false);
  assert.ok(ownerReport.schemaIssues.some(issue => issue.file === "004_oidc_login_sessions.sql" && issue.fragment.includes("REFERENCES app_users(id)")));
});

test("catalog review rejects unsafe filenames", () => {
  assert.throws(() => reviewMigrationCatalog([
    { filename: "../001_base.sql", sql: "SELECT 1;" }
  ]), /Invalid migration filename/);
});

test("catalog report includes deterministic checksums and flags destructive statements", async () => {
  const catalog = await loadCatalog();
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.checksums.length, 38);
  assert.match(report.checksums[0].sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(report.destructive, []);
  const changed = catalog.map(item => item.filename === "012_session_csrf_tokens.sql" ? { ...item, sql: "TRUNCATE app_sessions;" } : item);
  const unsafe = reviewMigrationCatalog(changed);
  assert.equal(unsafe.valid, false);
  assert.deepEqual(unsafe.destructive, ["012_session_csrf_tokens.sql"]);
});

test("migration 020 relies on migration 010 for the execution-run owner key without redeclaring it", async () => {
  const catalog = await loadCatalog();
  const m010 = catalog.find(item => item.filename === "010_execution_confirmation_challenges.sql").sql;
  const m020 = catalog.find(item => item.filename === "020_provider_failover_assignments.sql").sql;
  assert.ok(m010.includes("ADD CONSTRAINT task_execution_runs_id_user_id_unique UNIQUE (id,user_id)"));
  assert.ok(!m020.includes("ADD CONSTRAINT task_execution_runs_id_user_id_unique"));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.dependencyIssues.some(issue => issue.file === "020_provider_failover_assignments.sql"), false);
});

test("rate-limit and quota failures require adapter evidence at the database boundary", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "026_durable_stage_attempt_ledger.sql").sql;
  assert.ok(migration.includes("failure_category NOT IN ('rate_limited','quota_exceeded')"));
  assert.ok(migration.includes("failure_evidence_id IS NOT NULL"));
});

test("running stage attempts allow lease renewal but keep worker and result identity fixed", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "026_durable_stage_attempt_ledger.sql").sql;
  assert.ok(migration.includes("IF NEW.status = OLD.status THEN"));
  assert.ok(migration.includes("A running attempt may only renew its lease expiry"));
  assert.ok(migration.includes("NEW.worker_id,NEW.lease_token,NEW.result_ref,NEW.output_digest"));
  assert.ok(migration.includes("NEW.checkpoint_id,NEW.failure_category,NEW.failure_evidence_id,NEW.finished_at"));
});

test("migration 027 isolates Admin training and each user's personal training with forced RLS", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "027_private_train_ai_isolation.sql").sql;
  assert.ok(migration.includes("admin_private_training_owner_only"));
  assert.ok(migration.includes("app.admin_user_id"));
  assert.ok(migration.includes("personal_ai_training_owner_only"));
  assert.ok(migration.includes("FORCE ROW LEVEL SECURITY"));
  assert.ok(migration.includes("sharing_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (sharing_enabled = FALSE)"));
  assert.ok(migration.includes("Admin-only AI materials have no member-facing media manifest or gallery endpoint."));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.valid, true);
});

test("migration 028 enforces a separate bounded provider failover budget", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "028_provider_failover_retry_budget.sql").sql;
  assert.ok(migration.includes("max_provider_failovers INTEGER NOT NULL DEFAULT 1"));
  assert.ok(migration.includes("provider_failover_count INTEGER NOT NULL DEFAULT 0"));
  assert.ok(migration.includes("provider_failover_count <= max_provider_failovers"));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.valid, true);
});

test("migration 029 creates owner-scoped paid entitlements and idempotent verified payment events", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "029_subscription_entitlements.sql").sql;
  assert.ok(migration.includes("subscription_checkout_intents"));
  assert.ok(migration.includes("subscription_payment_events"));
  assert.ok(migration.includes("PRIMARY KEY (provider, provider_event_id)"));
  assert.ok(migration.includes("user_feature_entitlements"));
  assert.ok(migration.includes("'build','design_slide'"));
  assert.ok(migration.includes("amount_minor IN (49,99,249)"));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.valid, true);
});

test("migration 030 constrains Build tasks to the four supported project types", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "030_task_project_type.sql").sql;
  assert.ok(migration.includes("project_type TEXT NOT NULL DEFAULT 'website'"));
  assert.ok(migration.includes("('website','app','mini_app','bot')"));
  assert.ok(migration.includes("tasks_user_project_type_created_idx"));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.valid, true);
});


test("migration 031 keeps execution artifact bytes private and metadata owner scoped", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "031_private_execution_artifacts.sql").sql;
  assert.ok(migration.includes("CREATE TABLE task_execution_artifacts"));
  assert.ok(migration.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(migration.includes("FORCE ROW LEVEL SECURITY"));
  assert.ok(migration.includes("task_execution_artifacts_owner_only"));
  assert.ok(migration.includes("task_execution_artifacts_owner_insert"));
  assert.ok(migration.includes("UNIQUE (attempt_id)"));
  assert.ok(migration.includes("FOREIGN KEY (attempt_id, execution_run_id, owner_user_id, stage_id)"));
  assert.ok(migration.includes("prevent_execution_artifact_mutation"));
  assert.ok(!migration.toLowerCase().includes("bytea"));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.valid, true);
});


test("migration 032 preserves the exact original Build task description", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "032_preserve_task_description.sql").sql;
  assert.ok(migration.includes("ADD COLUMN task_description TEXT NOT NULL DEFAULT ''"));
  assert.ok(migration.includes("length(task_description) <= 6000"));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.valid, true);
});

test("migration 033 binds durable execution authorization to owner, plan, assignments, and admission outbox", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "033_atomic_execution_admission.sql").sql;
  assert.ok(migration.includes("CREATE TABLE task_execution_authorizations"));
  assert.ok(migration.includes("execution_run_id UUID NOT NULL UNIQUE"));
  assert.ok(migration.includes("FOREIGN KEY (execution_run_id,user_id) REFERENCES task_execution_runs(id,user_id)"));
  assert.ok(migration.includes("acknowledged_no_provider_calls BOOLEAN NOT NULL CHECK (acknowledged_no_provider_calls)"));
  assert.ok(migration.includes("acknowledged_no_github_writes BOOLEAN NOT NULL CHECK (acknowledged_no_github_writes)"));
  assert.ok(migration.includes("status IN ('admitted','revoked','expired')"));
  assert.ok(migration.includes("CREATE TABLE task_execution_admission_outbox"));
  assert.ok(migration.includes("event_type TEXT NOT NULL CHECK (event_type='execution.admitted')"));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.valid, true);
});


test("migration 035 persists owner-bound one-time GitHub approval confirmation challenges", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "035_github_approval_confirmation_challenges.sql").sql;
  assert.ok(migration.includes("token_sha256 CHAR(64) NOT NULL UNIQUE"));
  assert.ok(migration.includes("FOREIGN KEY (github_account_id,user_id)"));
  assert.ok(migration.includes("FOREIGN KEY (approval_id)"));
  assert.ok(migration.includes("expires_at <= approval_expires_at"));
  assert.ok(migration.includes("consumed_at IS NULL AND approval_id IS NULL"));
  assert.equal(reviewMigrationCatalog(catalog).valid, true);
});

test("migration 036 stores keyed HMAC client digests with window and action isolation", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "036_shared_auth_rate_limit_windows.sql").sql;
  assert.ok(migration.includes("CREATE TABLE auth_rate_limit_windows"));
  assert.ok(migration.includes("client_key_sha256 CHAR(64) NOT NULL"));
  assert.ok(migration.includes("CHECK (action ~ '^[a-z][a-z0-9_-]{0,63}$')"));
  assert.ok(migration.includes("window_started_at TIMESTAMPTZ NOT NULL"));
  assert.ok(migration.includes("PRIMARY KEY (client_key_sha256, action, window_started_at)"));
  assert.ok(migration.includes("auth_rate_limit_windows_expiry_idx"));
  assert.ok(!migration.toLowerCase().includes("client_ip"));
  assert.ok(!migration.toLowerCase().includes("forwarded_for"));
  const report = reviewMigrationCatalog(catalog);
  assert.equal(report.valid, true);
});


test("migration 037 persists owner-bound immutable canonical GitHub task change plans", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "037_immutable_github_task_change_plans.sql").sql;
  assert.ok(migration.includes("CREATE TABLE github_task_change_plans"));
  assert.ok(migration.includes("FOREIGN KEY (task_id,user_id) REFERENCES tasks(id,user_id) ON DELETE CASCADE"));
  assert.ok(migration.includes("FOREIGN KEY (github_account_id,user_id) REFERENCES github_accounts(id,user_id) ON DELETE RESTRICT"));
  assert.ok(migration.includes("CREATE TRIGGER github_task_change_plans_immutable"));
  assert.ok(migration.includes("plan_payload JSONB NOT NULL"));
  assert.equal(reviewMigrationCatalog(catalog).valid, true);
});


test("migration 038 binds GitHub approval grants and challenges to owner-scoped tasks", async () => {
  const catalog = await loadCatalog();
  const migration = catalog.find(item => item.filename === "038_bind_github_approvals_to_tasks.sql").sql;
  assert.ok(migration.includes("ALTER TABLE github_write_approvals"));
  assert.ok(migration.includes("ALTER TABLE github_write_approval_confirmation_challenges"));
  assert.ok(migration.includes("FOREIGN KEY (task_id,user_id) REFERENCES tasks(id,user_id) ON DELETE CASCADE"));
  assert.ok(migration.includes("github_write_approvals_task_status_expiry_idx"));
  assert.ok(migration.includes("ON github_write_approvals(task_id,status,expires_at)"));
  assert.equal(reviewMigrationCatalog(catalog).valid, true);
});
