import { createBackendServer } from "./server.mjs";
import { createVerifiedAuthContext } from "./verified-auth-context.mjs";
import { PostgresUserStore } from "./postgres-user-store.mjs";
import { PostgresOidcLoginTransactionStore } from "./postgres-oidc-login-transaction-store.mjs";
import { PostgresSessionService } from "./postgres-session-service.mjs";
import { createSessionCookieAdapters } from "./session-cookie-adapters.mjs";
import { createSessionCsrfAdapters } from "./session-csrf-adapters.mjs";
import { createOidcLoginFlow } from "./oidc-login-flow.mjs";
import { validateStagingEnvironment } from "./staging-environment-policy.mjs";
import { createOpenIdClientAdapter } from "./openid-client-adapter.mjs";

function required(env, key, maximum = 4096) {
  const value = env[key];
  if (typeof value !== "string" || !value.trim() || value.length > maximum) {
    throw new Error(key + " is required for the staging runtime.");
  }
  return value.trim();
}

function httpsUrl(value, key, originOnly = false) {
  let parsed;
  try { parsed = new URL(value); } catch {
    throw new Error(key + " must be a valid HTTPS URL.");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash ||
      (originOnly && (parsed.pathname !== "/" || parsed.search))) {
    throw new Error(key + " must be a safe HTTPS " + (originOnly ? "origin" : "URL") + ".");
  }
  return originOnly ? parsed.origin : parsed.href;
}

function boundedInteger(env, key, fallback, minimum, maximum) {
  const raw = env[key] ?? String(fallback);
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim())) {
    throw new Error(key + " must be an integer from " + minimum + " to " + maximum + ".");
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(key + " must be an integer from " + minimum + " to " + maximum + ".");
  }
  return value;
}

function validateRuntimeConfig(env) {
  const staging = validateStagingEnvironment(env);
  const oidcIssuer = httpsUrl(required(env, "OIDC_ISSUER", 1024), "OIDC_ISSUER");
  const oidcRedirectUri = httpsUrl(required(env, "OIDC_REDIRECT_URI", 2048), "OIDC_REDIRECT_URI");
  const oidcClientId = required(env, "OIDC_CLIENT_ID", 512);
  const oidcClientSecret = required(env, "OIDC_CLIENT_SECRET", 4096);
  if (oidcClientSecret.length < 16) throw new Error("OIDC_CLIENT_SECRET must contain at least 16 characters.");
  const oidcAudience = required(env, "OIDC_AUDIENCE", 256);
  const vaultMasterKey = required(env, "VAULT_MASTER_KEY", 128);
  if (!/^[A-Za-z0-9+/]{43}=$/.test(vaultMasterKey) ||
      Buffer.from(vaultMasterKey, "base64").length !== 32 ||
      Buffer.from(vaultMasterKey, "base64").toString("base64") !== vaultMasterKey) {
    throw new Error("VAULT_MASTER_KEY must be canonical base64 for exactly 32 bytes.");
  }
  const port = boundedInteger(env, "PORT", 3000, 1, 65535);
  const host = env.HOST === undefined ? "0.0.0.0" : required(env, "HOST", 255);
  return Object.freeze({
    ...staging, oidcIssuer, oidcRedirectUri,
    oidcClientId, oidcClientSecret, oidcAudience, vaultMasterKey, port, host,
    sessionLifetimeSeconds: boundedInteger(env, "SESSION_LIFETIME_SECONDS", 43200, 300, 86400)
  });
}

/**
 * Compose only the authenticated staging HTTP surface.
 *
 * The caller must supply a TLS PostgreSQL pool, maintained OIDC adapters,
 * a trusted transport verifier, and a shared authentication rate limiter.
 * The pool is checked against the configured staging database before any
 * routes are composed. No provider, GitHub, worker, approval, merge, or
 * deployment execution services are constructed here.
 */
export async function createStagingRuntime({
  env = process.env,
  pool,
  oidcAdapter: suppliedOidcAdapter,
  oidcAdapterFactory = createOpenIdClientAdapter,
  isSecureRequest,
  authRateLimiter
} = {}) {
  const config = validateRuntimeConfig(env);
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A connected staging PostgreSQL pool is required.");
  }
  if (typeof isSecureRequest !== "function") {
    throw new TypeError("A trusted TLS transport verifier is required.");
  }
  if (typeof authRateLimiter !== "function") {
    throw new TypeError("A shared authentication rate limiter is required.");
  }

  // Verify the actual connected database, not merely the supplied URL label.
  const databaseResult = await pool.query("SELECT current_database() AS database_name, ssl AS tls_enabled FROM pg_stat_ssl WHERE pid = pg_backend_pid()");
  if (databaseResult.rows?.length !== 1 ||
      databaseResult.rows[0].database_name !== config.databaseName ||
      databaseResult.rows[0].tls_enabled !== true) {
    throw new Error("Connected PostgreSQL database must match the staging database and use TLS.");
  }

  if (typeof oidcAdapterFactory !== "function") {
    throw new TypeError("A maintained OIDC adapter factory is required.");
  }
  const oidcAdapter = suppliedOidcAdapter ?? await oidcAdapterFactory({
    issuer: config.oidcIssuer,
    clientId: config.oidcClientId,
    clientSecret: config.oidcClientSecret,
    redirectUri: config.oidcRedirectUri
  });
  if (!oidcAdapter || typeof oidcAdapter.buildAuthorizationUrl !== "function" ||
      typeof oidcAdapter.completeAuthorizationCode !== "function") {
    throw new TypeError("One discovered OIDC adapter with authorization and validated code-grant methods is required.");
  }

  const userStore = new PostgresUserStore({ pool });
  const transactionStore = new PostgresOidcLoginTransactionStore({
    pool, masterKey: config.vaultMasterKey
  });
  const sessionService = new PostgresSessionService({
    pool, userStore, audience: config.oidcAudience,
    lifetimeSeconds: config.sessionLifetimeSeconds
  });
  const cookies = createSessionCookieAdapters({
    maxAgeSeconds: config.sessionLifetimeSeconds,
    loginStateTtlSeconds: 300
  });
  const verifySessionToken = async token => {
    if (typeof token !== "string") return null;
    const claims = await sessionService.verify(token);
    const now = Math.floor(Date.now() / 1000);
    if (!claims || claims.iss !== config.oidcIssuer ||
        claims.aud !== config.oidcAudience ||
        typeof claims.sub !== "string" || !claims.sub.trim() || claims.sub.length > 255 ||
        !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) ||
        claims.iat > now + 60 || claims.exp <= now || claims.exp <= claims.iat) {
      return null;
    }
    return {
      issuer: claims.iss, subject: claims.sub,
      audience: claims.aud, issuedAt: claims.iat, expiresAt: claims.exp
    };
  };
  const oidcLoginFlow = createOidcLoginFlow({
    issuer: config.oidcIssuer,
    clientId: config.oidcClientId,
    redirectUri: config.oidcRedirectUri,
    transactionStore,
    buildAuthorizationUrl: parameters => oidcAdapter.buildAuthorizationUrl(parameters),
    completeAuthorizationCode: input => oidcAdapter.completeAuthorizationCode(input),
    authorizeIdentity: ({ issuer, subject }) =>
      issuer === config.oidcIssuer && typeof subject === "string" &&
      subject.trim().length > 0 && subject === subject.trim() && subject.length <= 255,
    sessionService,
    writeSessionCookie: cookies.writeSessionCookie,
    clearSessionCookie: cookies.clearSessionCookie,
    readSessionToken: cookies.readSessionToken,
    revokeSession: token => sessionService.revoke(token),
    readLoginStateCookie: cookies.readLoginStateCookie,
    writeLoginStateCookie: cookies.writeLoginStateCookie,
    clearLoginStateCookie: cookies.clearLoginStateCookie,
    verifySession: verifySessionToken
  });

  const verifySession = async request => {
    const token = cookies.readSessionToken(request);
    return token ? verifySessionToken(token) : null;
  };
  const authenticate = createVerifiedAuthContext({ userStore, verifySession });
  const csrf = createSessionCsrfAdapters({
    readSessionToken: cookies.readSessionToken, sessionService
  });
  const checkReadiness = async () => {
    try {
      const result = await pool.query("SELECT 1 AS ready");
      return result.rows?.length === 1 && Number(result.rows[0].ready) === 1;
    } catch {
      return false;
    }
  };
  const server = createBackendServer({
    authenticate, oidcLoginFlow, allowedOrigin: config.appOrigin,
    isSecureRequest, authRateLimiter,
    verifyCsrfToken: csrf.verifyCsrfToken,
    issueCsrfToken: csrf.issueCsrfToken,
    checkReadiness
  });
  let lifecycle = "created";
  let closePromise = null;

  return Object.freeze({
    server,
    listen() {
      if (lifecycle !== "created" || server.listening) {
        throw new Error("Staging server can only be started once before shutdown.");
      }
      lifecycle = "listening";
      try {
        server.listen(config.port, config.host);
      } catch (error) {
        lifecycle = "closed";
        throw error;
      }
      return server;
    },
    close() {
      if (closePromise) return closePromise;
      if (lifecycle === "closed") return;
      if (lifecycle === "created" && !server.listening) {
        lifecycle = "closed";
        return;
      }
      lifecycle = "closing";
      closePromise = new Promise((resolve, reject) => {
        server.close(error => {
          lifecycle = "closed";
          if (error) reject(error);
          else resolve();
        });
      });
      return closePromise;
    },
    stores: Object.freeze({ userStore, transactionStore, sessionService }),
    security: Object.freeze({
      environment: "staging",
      environmentId: config.environmentId,
      databaseName: config.databaseName,
      appOrigin: config.appOrigin,
      oidcIssuer: config.oidcIssuer,
      port: config.port,
      host: config.host,
      githubWritesEnabled: false,
      githubWriteApprovalApiEnabled: false,
      executionWorkerEnabled: false,
      providerExecutionEnabled: false,
      mergeEnabled: false,
      deploymentEnabled: false
    })
  });
}
