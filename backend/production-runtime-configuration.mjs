const REQUIRED = Object.freeze([
  "APP_ORIGIN",
  "DATABASE_URL",
  "VAULT_MASTER_KEY",
  "SESSION_AUDIENCE",
  "OIDC_ISSUER",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET"
]);

function nonEmpty(env, name) {
  return typeof env?.[name] === "string" && env[name].trim().length > 0;
}

function validHttpsUrl(value, { originOnly = false } = {}) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return false;
    if (originOnly && (url.pathname !== "/" || url.search || url.hash)) return false;
    return true;
  } catch {
    return false;
  }
}

function validDatabaseUrl(value) {
  try {
    const url = new URL(value);
    return ["postgres:", "postgresql:"].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function validVaultKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return false;
  try {
    const decoded = Buffer.from(value, "base64");
    return decoded.length === 32 && decoded.toString("base64") === value;
  } catch {
    return false;
  }
}

/**
 * Inspect required production environment configuration without returning or
 * logging any supplied values. This is a static configuration check only:
 * it does not connect to PostgreSQL, verify OIDC, initialize a KMS, or enable
 * provider routes/workers.
 */
export function inspectProductionRuntimeConfiguration(env = process.env) {
  const missing = REQUIRED.filter(name => !nonEmpty(env, name));
  const invalid = [];
  if (nonEmpty(env, "APP_ORIGIN") && !validHttpsUrl(env.APP_ORIGIN, { originOnly: true })) invalid.push("APP_ORIGIN");
  if (nonEmpty(env, "DATABASE_URL") && !validDatabaseUrl(env.DATABASE_URL)) invalid.push("DATABASE_URL");
  if (nonEmpty(env, "VAULT_MASTER_KEY") && !validVaultKey(env.VAULT_MASTER_KEY)) invalid.push("VAULT_MASTER_KEY");
  if (nonEmpty(env, "SESSION_AUDIENCE") && env.SESSION_AUDIENCE.trim().length > 256) invalid.push("SESSION_AUDIENCE");
  if (nonEmpty(env, "OIDC_ISSUER") && !validHttpsUrl(env.OIDC_ISSUER)) invalid.push("OIDC_ISSUER");
  if (nonEmpty(env, "OIDC_CLIENT_ID") && env.OIDC_CLIENT_ID.trim().length > 256) invalid.push("OIDC_CLIENT_ID");
  if (nonEmpty(env, "OIDC_CLIENT_SECRET") && (env.OIDC_CLIENT_SECRET.length < 16 || env.OIDC_CLIENT_SECRET.length > 4096)) invalid.push("OIDC_CLIENT_SECRET");
  if (nonEmpty(env, "ADMIN_OIDC_SUBJECT") && env.ADMIN_OIDC_SUBJECT.trim().length > 255) invalid.push("ADMIN_OIDC_SUBJECT");\n  if (env.NODE_ENV !== "production") invalid.push("NODE_ENV");
  const safeMissing = Object.freeze([...missing]);
  const safeInvalid = Object.freeze([...new Set(invalid)]);
  return Object.freeze({
    status: safeMissing.length === 0 && safeInvalid.length === 0 ? "configuration_present" : "configuration_incomplete",
    configured: safeMissing.length === 0 && safeInvalid.length === 0,
    missing: safeMissing,
    invalid: safeInvalid,
    requiredCount: REQUIRED.length
  });
}
