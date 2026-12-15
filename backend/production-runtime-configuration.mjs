const REQUIRED = Object.freeze([
  "NODE_ENV",
  "APP_ORIGIN",
  "DATABASE_URL",
  "VAULT_MASTER_KEY",
  "OIDC_ISSUER",
  "OIDC_AUTHORIZATION_ENDPOINT",
  "OIDC_REDIRECT_URI",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET",
  "OIDC_AUDIENCE",
  "ADMIN_OIDC_SUBJECT"
]);

function nonEmpty(env, name) {
  return typeof env?.[name] === "string" && env[name].trim().length > 0;
}

function validHttpsUrl(value, { originOnly = false } = {}) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.hash) return false;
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

function validOptionalGitHubAppSlug(env) {
  // The runtime enables GitHub App integration only for a truthy slug.
  // Match the adapter's exact slug grammar before runtime construction.
  if (!env?.GITHUB_APP_SLUG) return true;
  return typeof env.GITHUB_APP_SLUG === "string" &&
    /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(env.GITHUB_APP_SLUG);
}

function validOptionalHost(env) {
  // Runtime passes HOST directly to server.listen when it is not nullish.
  // Preserve its accepted string values while rejecting types that would
  // make the runtime listener configuration invalid.
  return env?.HOST == null || typeof env.HOST === "string";
}

function validOptionalBoundedInteger(env, name, minimum, maximum) {
  // Runtime defaults only when the variable is nullish. An explicitly supplied
  // empty, non-string, malformed, unsafe, or out-of-range value is rejected.
  if (env?.[name] == null) return true;
  const raw = env[name];
  if (typeof raw !== "string") return false;
  const value = raw.trim();
  if (!/^[0-9]+$/.test(value)) return false;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum;
}

/**
 * Static preflight for the exact production-runtime environment contract.
 * It never returns or logs configured values and performs no network/database
 * access. The injected OIDC code-exchange adapter must read its client secret
 * from the trusted server environment, never from browser input.
 */
export function inspectProductionRuntimeConfiguration(env = process.env) {
  const missing = REQUIRED.filter(name => !nonEmpty(env, name));
  const invalid = [];
  if (nonEmpty(env, "NODE_ENV") && env.NODE_ENV !== "production") invalid.push("NODE_ENV");
  if (nonEmpty(env, "APP_ORIGIN") && !validHttpsUrl(env.APP_ORIGIN, { originOnly: true })) invalid.push("APP_ORIGIN");
  if (nonEmpty(env, "DATABASE_URL") && !validDatabaseUrl(env.DATABASE_URL)) invalid.push("DATABASE_URL");
  if (nonEmpty(env, "VAULT_MASTER_KEY") && !validVaultKey(env.VAULT_MASTER_KEY)) invalid.push("VAULT_MASTER_KEY");
  if (nonEmpty(env, "OIDC_ISSUER") && !validHttpsUrl(env.OIDC_ISSUER)) invalid.push("OIDC_ISSUER");
  if (nonEmpty(env, "OIDC_AUTHORIZATION_ENDPOINT") && !validHttpsUrl(env.OIDC_AUTHORIZATION_ENDPOINT)) invalid.push("OIDC_AUTHORIZATION_ENDPOINT");
  if (nonEmpty(env, "OIDC_REDIRECT_URI") && !validHttpsUrl(env.OIDC_REDIRECT_URI)) invalid.push("OIDC_REDIRECT_URI");
  if (nonEmpty(env, "OIDC_CLIENT_ID") && env.OIDC_CLIENT_ID.trim().length > 512) invalid.push("OIDC_CLIENT_ID");
  if (nonEmpty(env, "OIDC_CLIENT_SECRET") && (env.OIDC_CLIENT_SECRET.trim().length < 16 || env.OIDC_CLIENT_SECRET.trim().length > 4096)) invalid.push("OIDC_CLIENT_SECRET");
  if (nonEmpty(env, "OIDC_AUDIENCE") && env.OIDC_AUDIENCE.trim().length > 256) invalid.push("OIDC_AUDIENCE");
  if (nonEmpty(env, "ADMIN_OIDC_SUBJECT") && (env.ADMIN_OIDC_SUBJECT !== env.ADMIN_OIDC_SUBJECT.trim() || env.ADMIN_OIDC_SUBJECT.length > 255)) invalid.push("ADMIN_OIDC_SUBJECT");
  if (!validOptionalGitHubAppSlug(env)) invalid.push("GITHUB_APP_SLUG");
  if (!validOptionalHost(env)) invalid.push("HOST");
  if (!validOptionalBoundedInteger(env, "PORT", 1, 65535)) invalid.push("PORT");
  if (!validOptionalBoundedInteger(env, "SESSION_LIFETIME_SECONDS", 300, 86400)) invalid.push("SESSION_LIFETIME_SECONDS");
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
