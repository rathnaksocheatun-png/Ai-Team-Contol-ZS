import test from "node:test";
import assert from "node:assert/strict";
import { auditMigrationCatalog, EXPECTED_MIGRATION_VERSIONS } from "./migration-catalog-audit.mjs";

const complete = EXPECTED_MIGRATION_VERSIONS.map(version => ({ version, sql: "-- reviewed proposal\nSELECT 1;" }));

test("accepts the exact complete ordered migration catalog and returns deterministic checksums", () => {
  const report = auditMigrationCatalog(complete);
  assert.equal(report.ready, true);
  assert.equal(report.expectedCount, 19);
  assert.equal(report.suppliedCount, 19);
  assert.equal(report.checksums.length, 19);
  assert.match(report.checksums[0].sha256, /^[a-f0-9]{64}$/);
});

test("reports missing and unexpected migration files without database access", () => {
  const report = auditMigrationCatalog([...complete.slice(0, 11), { version: "013_extra.sql", sql: "SELECT 1;" }]);
  assert.equal(report.ready, false);
  assert.deepEqual(report.missing, ["012_session_csrf_tokens.sql", "013_owner_consistency_constraints.sql", "014_provider_secret_reference_integrity.sql", "015_provider_secret_cleanup_jobs.sql", "016_provider_limit_monitor.sql", "017_shared_ai_learning_memory.sql", "018_office_processing_jobs.sql", "019_office_file_quarantine.sql"]);
  assert.deepEqual(report.unexpected, ["013_extra.sql"]);
});

test("rejects reordered and duplicate migration entries", () => {
  const reordered = [...complete];
  [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
  assert.equal(auditMigrationCatalog(reordered).outOfOrder, true);
  assert.equal(auditMigrationCatalog([...complete, complete[0]]).duplicates.length, 1);
});

test("flags destructive SQL for explicit human review", () => {
  const changed = [...complete];
  changed[3] = { ...changed[3], sql: "DROP TABLE app_sessions;" };
  const report = auditMigrationCatalog(changed);
  assert.equal(report.ready, false);
  assert.deepEqual(report.destructive, ["004_oidc_login_sessions.sql"]);
});

test("rejects malformed migration entries", () => {
  const report = auditMigrationCatalog([...complete.slice(0, 11), { version: "012_session_csrf_tokens.sql", sql: " " }]);
  assert.equal(report.ready, false);
  assert.deepEqual(report.invalid, ["012_session_csrf_tokens.sql"]);
});
