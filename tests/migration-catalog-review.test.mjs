import test from "node:test";
import assert from "node:assert/strict";
import { reviewMigrationCatalog } from "../backend/migration-catalog-review.mjs";

const filenames = [
  "001_initial_schema.sql",
  "002_provider_profiles.sql",
  "003_encrypted_provider_secrets.sql",
  "004_oidc_login_sessions.sql",
  "005_github_app_installations.sql",
  "006_github_installation_state.sql",
  "007_execution_preflight_runs.sql",
  "008_execution_run_lifecycle.sql",
  "009_execution_queue_worker.sql",
  "010_execution_confirmation_challenges.sql",
  "011_provider_modes_and_xai.sql",
  "012_session_csrf_tokens.sql",
  "013_owner_consistency_constraints.sql",
  "014_provider_secret_reference_integrity.sql",
  "015_provider_secret_cleanup_jobs.sql",
  "016_provider_limit_monitor.sql",
  "017_shared_ai_learning_memory.sql",
  "018_office_processing_jobs.sql",
  "019_office_file_quarantine.sql"
];

function completeCatalog() {
  const migrations = filenames.map(filename => ({ filename, sql: "" }));
  const set = (filename, sql) => {
    migrations.find(item => item.filename === filename).sql = sql;
  };
  set("001_initial_schema.sql", [
    "CREATE TABLE app_users (id text);",
    "CREATE TABLE github_accounts (id text);",
    "CREATE TABLE tasks (id text);"
  ].join("\n"));
  set("002_provider_profiles.sql", "CREATE TABLE provider_profiles (id text);");
  set("003_encrypted_provider_secrets.sql", "CREATE TABLE encrypted_provider_secrets (id text);");
  set("004_oidc_login_sessions.sql", "CREATE TABLE app_sessions (id text);");
  set("007_execution_preflight_runs.sql", "CREATE TABLE task_execution_runs (id text);");
  set("011_provider_modes_and_xai.sql", [
    "ALTER TABLE provider_profiles ADD CONSTRAINT provider_profiles_provider_id_check CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai'));",
    "ALTER TABLE encrypted_provider_secrets ADD CONSTRAINT encrypted_provider_secrets_provider_id_check CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai'));"
  ].join("\n"));
  set("016_provider_limit_monitor.sql", [
    "ADD CONSTRAINT provider_profiles_id_user_id_unique UNIQUE (id, user_id);",
    "FOREIGN KEY (profile_id, user_id) REFERENCES provider_profiles (id, user_id) ON DELETE CASCADE;"
  ].join("\n"));
  set("017_shared_ai_learning_memory.sql", "CHECK ((status = 'approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL) OR status <> 'approved');");
  set("018_office_processing_jobs.sql", [
    "UNIQUE (owner_user_id, idempotency_key);",
    "CHECK (status <> 'succeeded' OR result_digest IS NOT NULL);",
    "CHECK ((status IN ('leased','running') AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL) OR (status NOT IN ('leased','running') AND lease_owner IS NULL AND lease_expires_at IS NULL));"
  ].join("\n"));
  set("019_office_file_quarantine.sql", "UNIQUE(owner_user_id,file_id);");
  return migrations;
}

test("accepts a complete, ordered migration catalog and returns stable SHA-256 checksums", () => {
  const result = reviewMigrationCatalog(completeCatalog());
  assert.equal(result.valid, true);
  assert.equal(result.count, 19);
  assert.deepEqual(result.duplicates, []);
  assert.deepEqual(result.gaps, []);
  assert.deepEqual(result.dependencyIssues, []);
  assert.deepEqual(result.schemaIssues, []);
  assert.deepEqual(result.destructive, []);
  assert.match(result.checksums[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(reviewMigrationCatalog(completeCatalog()).checksums[0].sha256, result.checksums[0].sha256);
});

test("detects missing migration versions and duplicate versions", () => {
  const migrations = completeCatalog().filter(item => item.filename !== "003_encrypted_provider_secrets.sql");
  migrations.push({ filename: "007_duplicate.sql", sql: "SELECT 1;" });
  const result = reviewMigrationCatalog(migrations);
  assert.equal(result.valid, false);
  assert.ok(result.gaps.some(gap => gap.expected === 3));
  assert.ok(result.duplicates.includes(7));
});

test("detects missing predecessor objects and required SQL constraints", () => {
  const migrations = completeCatalog();
  migrations.find(item => item.filename === "019_office_file_quarantine.sql").sql = "CREATE TABLE quarantine (id text);";
  const result = reviewMigrationCatalog(migrations);
  assert.equal(result.valid, false);
  assert.ok(result.schemaIssues.some(issue => issue.file === "019_office_file_quarantine.sql"));
  migrations.find(item => item.filename === "001_initial_schema.sql").sql = "";
  const dependencyResult = reviewMigrationCatalog(migrations);
  assert.ok(dependencyResult.dependencyIssues.some(issue => issue.file === "005_github_app_installations.sql"));
});

test("flags destructive SQL and rejects invalid migration input", () => {
  const migrations = completeCatalog();
  migrations.find(item => item.filename === "018_office_processing_jobs.sql").sql += "\nDROP TABLE old_jobs;";
  const result = reviewMigrationCatalog(migrations);
  assert.equal(result.valid, false);
  assert.ok(result.destructive.includes("018_office_processing_jobs.sql"));
  assert.throws(() => reviewMigrationCatalog("not-an-array"), /array/);
  assert.throws(() => reviewMigrationCatalog([{ filename: "bad.sql", sql: "SELECT 1;" }]), /Invalid migration filename/);
  assert.throws(() => reviewMigrationCatalog([{ filename: "001_initial_schema.sql" }]), /requires filename and SQL text/);
});
