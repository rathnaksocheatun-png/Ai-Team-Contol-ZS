import { createBackendServer } from "./server.mjs";
import { createVerifiedAuthContext } from "./verified-auth-context.mjs";
import { PostgresUserStore } from "./postgres-user-store.mjs";
import { PostgresProviderProfileStore } from "./postgres-provider-profile-store.mjs";
import { PostgresEncryptedSecretStorage } from "./postgres-encrypted-secret-storage.mjs";
import { AesGcmVault } from "./encrypted-vault.mjs";
import { ProviderCredentialService } from "./provider-credential-service.mjs";
import { createDefaultProviderAdapters } from "./ai-provider-adapters.mjs";
import { AIProviderGateway } from "./ai-provider-gateway.mjs";
import { AIProviderModelCatalog } from "./ai-provider-model-catalog.mjs";
import { createProviderManagementApi } from "./provider-management-api.mjs";
import { createProviderVerificationApi } from "./provider-verification-api.mjs";

function required(env, key) {
  const value = env[key];
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing required production configuration: " + key);
  return value.trim();
}
function httpsOrigin(value, key, originOnly = false) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error(key + " must be a valid HTTPS URL."); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
      (originOnly && (parsed.origin !== value || parsed.pathname !== "/" || parsed.search || parsed.hash))) {
    throw new Error(key + " must be an HTTPS " + (originOnly ? "origin" : "URL") + ".");
  }
  return originOnly ? parsed.origin : value.replace(/\/$/, "");
}

export function validateProductionConfig(env = process.env) {
  const appOrigin = httpsOrigin(required(env, "APP_ORIGIN"), "APP_ORIGIN", true);
  const oidcIssuer = httpsOrigin(required(env, "OIDC_ISSUER"), "OIDC_ISSUER");
  const oidcAudience = required(env, "OIDC_AUDIENCE");
  const databaseUrl = required(env, "DATABASE_URL");
  if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) throw new Error("DATABASE_URL must use PostgreSQL.");
  const vaultMasterKey = required(env, "VAULT_MASTER_KEY");
  if (!/^[A-Za-z0-9+/]{43}=$/.test(vaultMasterKey) || Buffer.from(vaultMasterKey, "base64").length !== 32 ||
      Buffer.from(vaultMasterKey, "base64").toString("base64") !== vaultMasterKey) {
    throw new Error("VAULT_MASTER_KEY must be base64 for exactly 32 bytes.");
  }
  const port = Number.parseInt(env.PORT ?? "3000", 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be an integer from 1 to 65535.");
  return Object.freeze({ appOrigin, oidcIssuer, oidcAudience, databaseUrl, vaultMasterKey, port, host: env.HOST ?? "127.0.0.1" });
}

export function createProductionRuntime({
  env = process.env, pool, verifySession, isSecureRequest, fetchImpl = globalThis.fetch
} = {}) {
  const config = validateProductionConfig(env);
  if (!pool || typeof pool.query !== "function") throw new TypeError("A connected PostgreSQL pool is required.");
  if (typeof verifySession !== "function") throw new TypeError("A trusted OIDC/session verifier is required.");
  if (typeof isSecureRequest !== "function") throw new TypeError("A trusted TLS transport verifier is required.");

  const userStore = new PostgresUserStore({ pool });
  const profileStore = new PostgresProviderProfileStore({ pool });
  const secretStorage = new PostgresEncryptedSecretStorage({ pool });
  const vault = new AesGcmVault({ masterKey: config.vaultMasterKey, storage: secretStorage });
  const credentialService = new ProviderCredentialService({ vault, store: profileStore });
  const adapters = createDefaultProviderAdapters({ fetchImpl });
  const gateway = new AIProviderGateway({ vault, adapters });
  const modelCatalog = new AIProviderModelCatalog({ fetchImpl });
  const providerManagementApi = createProviderManagementApi({ credentialService, profileStore, gateway });
  const providerVerificationApi = createProviderVerificationApi({ profileStore, vault, modelCatalog });

  const authenticate = createVerifiedAuthContext({
    userStore,
    verifySession: async request => {
      const claims = await verifySession(request);
      const audiences = Array.isArray(claims?.audience) ? claims.audience : [claims?.audience];
      if (!claims || claims.issuer !== config.oidcIssuer ||
          !audiences.includes(config.oidcAudience) ||
          typeof claims.subject !== "string" || !claims.subject.trim()) {
        const error = new Error("Session claims are invalid.");
        error.code = "unauthorized";
        throw error;
      }
      return { issuer: claims.issuer, subject: claims.subject };
    }
  });

  const server = createBackendServer({
    providerManagementApi, providerVerificationApi, authenticate,
    allowedOrigin: config.appOrigin, isSecureRequest
  });
  return Object.freeze({
    server,
    listen() { server.listen(config.port, config.host); return server; },
    close() { return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); },
    stores: Object.freeze({ userStore, profileStore, secretStorage }),
    // Do not expose the master key or database URL through this runtime object.
    security: Object.freeze({ appOrigin: config.appOrigin, oidcIssuer: config.oidcIssuer, port: config.port, host: config.host })
  });
}
