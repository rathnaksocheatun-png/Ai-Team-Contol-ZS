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
  const gaps = [];
  for (let i = 0; i < entries.length; i++) {
    if (i > 0 && entries[i].version === entries[i - 1].version) duplicates.push(entries[i].version);
    const expected = i + 1;
    if (entries[i].version !== expected) gaps.push({ expected, found: entries[i].version });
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
    { file: "012_session_csrf_tokens.sql", prior: "004_oidc_login_sessions.sql", object: "app_sessions" }
  ];

  const names = new Set(entries.map(item => item.filename));
  const dependencyIssues = requiredObjects.filter(dep => {
    if (!names.has(dep.file) || !names.has(dep.prior)) return true;
    const source = entries.find(item => item.filename === dep.prior)?.sql ?? "";
    return !source.includes("CREATE TABLE " + dep.object) &&
      !source.includes("ALTER TABLE " + dep.object);
  }).map(dep => ({ ...dep, reason: "Required predecessor file/object is missing." }));

  return Object.freeze({
    count: entries.length,
    orderedFiles: entries.map(item => item.filename),
    duplicates: Object.freeze(duplicates),
    gaps: Object.freeze(gaps),
    dependencyIssues: Object.freeze(dependencyIssues),
    valid: entries.length > 0 && duplicates.length === 0 && gaps.length === 0 && dependencyIssues.length === 0
  });
}
