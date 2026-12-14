const REQUIRED_DEPENDENCIES = ["oidc", "sessions", "vault", "providerGateway", "rateLimiter", "tlsVerifier"];

export function createReadinessCheck({ pool, requiredDependencies = {} } = {}) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL query pool is required.");
  const missing = REQUIRED_DEPENDENCIES.filter(name => requiredDependencies[name] !== true);
  return async function checkReadiness() {
    if (missing.length) return false;
    try {
      const result = await pool.query("SELECT 1 AS ready");
      return Array.isArray(result?.rows) && result.rows.length === 1 && Number(result.rows[0].ready) === 1;
    } catch {
      return false;
    }
  };
}
