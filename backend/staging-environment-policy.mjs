const STAGING_ID = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const DATABASE_MARKER = /(?:^|[-_])staging(?:$|[-_])/i;
const DISABLED_FLAGS = [
  "GITHUB_WRITES_ENABLED",
  "GITHUB_WRITE_APPROVAL_API_ENABLED",
  "EXECUTION_WORKER_ENABLED",
  "PROVIDER_EXECUTION_ENABLED",
  "MERGE_ENABLED",
  "DEPLOYMENT_ENABLED"
];

function required(env, key) {
  const value = env[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(key + " is required for the staging environment.");
  }
  return value.trim();
}

function parseHttpsOrigin(value, key) {
  let parsed;
  try { parsed = new URL(value); } catch {
    throw new Error(key + " must be a valid HTTPS origin.");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
      parsed.pathname !== "/" || parsed.search || parsed.hash ||
      ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname)) {
    throw new Error(key + " must be a public HTTPS origin without credentials, path, query, or fragment.");
  }
  return parsed.origin;
}

function validateDisabledFlag(env, key) {
  const value = env[key];
  if (value === undefined || value === "" || value === "false" || value === "0") return;
  if (value === "true" || value === "1") {
    throw new Error(key + " must remain disabled in the staging safety phase.");
  }
  throw new Error(key + " must be unset, false, or 0.");
}

/**
 * Validates a staging-only deployment contract.
 *
 * This function deliberately does not connect to PostgreSQL, run migrations,
 * create cloud resources, enable workers, or authorize GitHub operations.
 * The returned object omits the database URL so callers cannot accidentally
 * expose it through ordinary configuration logging.
 */
export function validateStagingEnvironment(env = process.env) {
  if (env.NODE_ENV !== "staging") {
    throw new Error("NODE_ENV must be staging; this policy cannot configure production.");
  }

  const environmentId = required(env, "STAGING_ENVIRONMENT_ID");
  if (!STAGING_ID.test(environmentId)) {
    throw new Error("STAGING_ENVIRONMENT_ID must be a lowercase, URL-safe staging identifier.");
  }

  const appOrigin = parseHttpsOrigin(required(env, "APP_ORIGIN"), "APP_ORIGIN");
  const databaseUrl = required(env, "DATABASE_URL");
  let database;
  try { database = new URL(databaseUrl); } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (!["postgres:", "postgresql:"].includes(database.protocol) || !database.hostname ||
      !database.username || !database.password) {
    throw new Error("DATABASE_URL must identify a PostgreSQL host and use a database-specific credential.");
  }

  let databaseName;
  try { databaseName = decodeURIComponent(database.pathname.replace(/^\//, "")); } catch {
    throw new Error("DATABASE_URL contains an invalid database name.");
  }
  if (!databaseName || !DATABASE_MARKER.test(databaseName)) {
    throw new Error("The PostgreSQL database name must contain a separate staging marker.");
  }
  const sslMode = database.searchParams.get("sslmode");
  if (!["require", "verify-ca", "verify-full"].includes(sslMode)) {
    throw new Error("DATABASE_URL must require PostgreSQL TLS with sslmode=require, verify-ca, or verify-full.");
  }

  for (const key of DISABLED_FLAGS) validateDisabledFlag(env, key);

  return Object.freeze({
    environmentId,
    appOrigin,
    databaseName,
    nodeEnv: "staging",
    githubWritesEnabled: false,
    githubWriteApprovalApiEnabled: false,
    executionWorkerEnabled: false,
    providerExecutionEnabled: false,
    mergeEnabled: false,
    deploymentEnabled: false
  });
}
