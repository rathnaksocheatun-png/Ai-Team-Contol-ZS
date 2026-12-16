import { createHash } from "node:crypto";

export const EXPECTED_MIGRATION_VERSIONS = Object.freeze([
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
  "019_office_file_quarantine.sql",
  "020_provider_failover_assignments.sql",
  "021_execution_stage_ledger.sql",
  "022_provider_failover_outbox.sql",
  "023_provider_failover_evidence.sql",
  "024_approved_plan_failover_binding.sql",
  "025_failover_failed_stage_binding.sql",
  "026_durable_stage_attempt_ledger.sql",
  "027_private_train_ai_isolation.sql",
  "028_provider_failover_retry_budget.sql",
  "029_subscription_entitlements.sql",
  "030_task_project_type.sql",
  "031_private_execution_artifacts.sql",
  "032_preserve_task_description.sql",
  "033_atomic_execution_admission.sql",
  "034_github_write_approvals.sql",
  "035_github_approval_confirmation_challenges.sql",
  "036_shared_auth_rate_limit_windows.sql",
  "037_immutable_github_task_change_plans.sql",
  "038_bind_github_approvals_to_tasks.sql"
]);

const DESTRUCTIVE_SQL = /\bDROP\s+TABLE\b|\bDROP\s+COLUMN\b|\bTRUNCATE\b|\bDELETE\s+FROM\b/i;

export function auditMigrationCatalog(migrations) {
  if (!Array.isArray(migrations)) throw new TypeError("Migration catalog must be an array.");
  const versions = migrations.map(item => item?.version);
  const duplicates = [...new Set(versions.filter((version, index) => versions.indexOf(version) !== index))];
  const missing = EXPECTED_MIGRATION_VERSIONS.filter(version => !versions.includes(version));
  const unexpected = versions.filter(version => !EXPECTED_MIGRATION_VERSIONS.includes(version));
  const outOfOrder = EXPECTED_MIGRATION_VERSIONS.some((version, index) => versions[index] !== version);
  const invalid = migrations.filter(item => !item || typeof item.version !== "string" || typeof item.sql !== "string" || !item.sql.trim()).map(item => item?.version ?? null);
  const destructive = migrations.filter(item => typeof item?.sql === "string" && DESTRUCTIVE_SQL.test(item.sql.replace(/--.*$/gm, ""))).map(item => item.version);
  const checksums = migrations.filter(item => typeof item?.version === "string" && typeof item?.sql === "string").map(item => Object.freeze({ version: item.version, sha256: createHash("sha256").update(item.sql, "utf8").digest("hex") }));
  const ready = missing.length === 0 && unexpected.length === 0 && duplicates.length === 0 && invalid.length === 0 && destructive.length === 0 && !outOfOrder;
  return Object.freeze({
    ready,
    expectedCount: EXPECTED_MIGRATION_VERSIONS.length,
    suppliedCount: migrations.length,
    missing: Object.freeze(missing),
    unexpected: Object.freeze(unexpected),
    duplicates: Object.freeze(duplicates),
    invalid: Object.freeze(invalid),
    outOfOrder,
    destructive: Object.freeze(destructive),
    checksums: Object.freeze(checksums)
  });
}
