import { createBackendServer } from "./server.mjs";
import { createVerifiedAuthContext } from "./verified-auth-context.mjs";
import { PostgresUserStore } from "./postgres-user-store.mjs";
import { PostgresProviderProfileStore } from "./postgres-provider-profile-store.mjs";
import { PostgresEncryptedSecretStorage } from "./postgres-encrypted-secret-storage.mjs";
import { PostgresOidcLoginTransactionStore } from "./postgres-oidc-login-transaction-store.mjs";
import { PostgresSessionService } from "./postgres-session-service.mjs";
import { createSessionCookieAdapters } from "./session-cookie-adapters.mjs";
import { createSessionCsrfAdapters } from "./session-csrf-adapters.mjs";
import { createOidcLoginFlow } from "./oidc-login-flow.mjs";
import { AesGcmVault } from "./encrypted-vault.mjs";
import { ProviderCredentialService } from "./provider-credential-service.mjs";
import { createDefaultProviderAdapters } from "./ai-provider-adapters.mjs";
import { AIProviderGateway } from "./ai-provider-gateway.mjs";
import { PostgresAILearningMemoryStore } from "./postgres-ai-learning-memory-store.mjs";
import { AIProviderModelCatalog } from "./ai-provider-model-catalog.mjs";
import { createProviderManagementApi } from "./provider-management-api.mjs";
import { createProviderVerificationApi } from "./provider-verification-api.mjs";
import { createReadinessCheck } from "./runtime-readiness.mjs";
import { PostgresGitHubAccountStore } from "./postgres-github-account-store.mjs";
import { PostgresGitHubInstallationStateStore } from "./postgres-github-installation-state-store.mjs";
import { createGitHubAppInstallationFlow } from "./github-app-installation-flow.mjs";
import { createGitHubAccountRepositoryApi } from "./github-account-repository-api.mjs";
import { createGitHubSourceContextApi } from "./github-source-context-api.mjs";
import { createGitHubSourceBrowserApi } from "./github-source-browser-api.mjs";
import { createGitHubAppRuntimeAdapter } from "./github-app-runtime-adapter.mjs";
import { createGitHubAppHttpApi } from "./github-app-http-api.mjs";
import { PostgresTaskStore } from "./postgres-task-store.mjs";
import { createTaskApi } from "./task-api.mjs";
import { PostgresExecutionRunStore } from "./postgres-execution-run-store.mjs";
import { createExecutionPreflightApi } from "./execution-preflight-api.mjs";
import { PostgresExecutionConfirmationStore } from "./postgres-execution-confirmation-store.mjs";
import { createExecutionConfirmationService } from "./execution-confirmation-service.mjs";
import { createExecutionConfirmationApi } from "./execution-confirmation-api.mjs";
import { PostgresExecutionQueueStore } from "./postgres-execution-queue-store.mjs";
import { PostgresExecutionAdmissionStore } from "./postgres-execution-admission-store.mjs";
import { createExecutionWorkerRuntime, createWholeRunWorkerHandler } from "./execution-worker-runtime.mjs";
import { PostgresProviderSecretCleanupQueue } from "./postgres-provider-secret-cleanup-queue.mjs";
import { ProviderSecretCleanupOperations } from "./provider-secret-cleanup-operations.mjs";
import { createSingleAdminAuthorizer } from "./single-admin-authorizer.mjs";
import { createPrivateIdentityPolicy } from "./private-identity-access.mjs";
import { PrivateMemberDashboard } from "./private-member-dashboard.mjs";
import { PostgresSubscriptionEntitlementStore } from "./postgres-subscription-entitlement-store.mjs";
import { PostgresOfficeFileQuarantineRepository } from "./postgres-office-file-quarantine-repository.mjs";
import { createSecureOfficeObjectStorageAdapter } from "./secure-office-object-storage-adapter.mjs";
import { createOfficeFileUploadApi } from "./office-file-upload-api.mjs";
import { createProductionProviderExecutionAdapters } from "./production-provider-execution-adapters.mjs";
import { createOpenIdClientAdapter } from "./openid-client-adapter.mjs";

import { createSubscriptionEntitlementApi } from "./subscription-entitlement-api.mjs";

function required(env, key) {
  const value = env[key];
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing required production configuration: " + key);
  return value.trim();
}
function boundedInteger(env, key, fallback, minimum, maximum) {
  const raw = env[key] ?? String(fallback);
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!/^\d+$/.test(value)) throw new Error(key + " must be an integer from " + minimum + " to " + maximum + ".");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(key + " must be an integer from " + minimum + " to " + maximum + ".");
  }
  return parsed;
}
function httpsUrl(value, key, originOnly = false) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error(key + " must be a valid HTTPS URL."); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash ||
      (originOnly && (parsed.pathname !== "/" || parsed.search))) {
    throw new Error(key + " must be a safe HTTPS " + (originOnly ? "origin" : "URL") + ".");
  }
  return originOnly ? parsed.origin : parsed.href;
}
export function validateProductionConfig(env = process.env) {
  if (env.NODE_ENV !== "production") throw new Error("NODE_ENV must be production.");
  const appOrigin = httpsUrl(required(env, "APP_ORIGIN"), "APP_ORIGIN", true);
  const oidcIssuer = httpsUrl(required(env, "OIDC_ISSUER"), "OIDC_ISSUER");
  const oidcRedirectUri = httpsUrl(required(env, "OIDC_REDIRECT_URI"), "OIDC_REDIRECT_URI");
  const oidcClientId = required(env, "OIDC_CLIENT_ID");
  if (oidcClientId.length > 512) throw new Error("OIDC_CLIENT_ID is too long.");
  const oidcClientSecret = required(env, "OIDC_CLIENT_SECRET");
  if (oidcClientSecret.length < 16 || oidcClientSecret.length > 4096) throw new Error("OIDC_CLIENT_SECRET must be from 16 to 4096 characters.");
  const oidcAudience = required(env, "OIDC_AUDIENCE");
  if (oidcAudience.length > 256) throw new Error("OIDC_AUDIENCE is too long.");
  const databaseUrl = required(env, "DATABASE_URL");
  let parsedDatabaseUrl;
  try { parsedDatabaseUrl = new URL(databaseUrl); } catch {}
  if (!parsedDatabaseUrl || !["postgres:", "postgresql:"].includes(parsedDatabaseUrl.protocol) || !parsedDatabaseUrl.hostname) {
    throw new Error("DATABASE_URL must use PostgreSQL and include a database host.");
  }
  const vaultMasterKey = required(env, "VAULT_MASTER_KEY");
  if (!/^[A-Za-z0-9+/]{43}=$/.test(vaultMasterKey) || Buffer.from(vaultMasterKey, "base64").length !== 32 ||
      Buffer.from(vaultMasterKey, "base64").toString("base64") !== vaultMasterKey) {
    throw new Error("VAULT_MASTER_KEY must be base64 for exactly 32 bytes.");
  }
  const port = boundedInteger(env, "PORT", 3000, 1, 65535);
  const identityPolicy = createPrivateIdentityPolicy({ issuer: oidcIssuer, adminSubject: env.ADMIN_OIDC_SUBJECT });
  const adminOidcSubject = identityPolicy.adminSubject;
  const sessionLifetimeSeconds = boundedInteger(env, "SESSION_LIFETIME_SECONDS", 43200, 300, 86400);
  return Object.freeze({ appOrigin, oidcIssuer, oidcRedirectUri, oidcClientId, oidcAudience, databaseUrl, vaultMasterKey, adminOidcSubject, identityPolicy, port, sessionLifetimeSeconds, host: env.HOST ?? "0.0.0.0" });
}


/**
 * Production bootstrap that creates one concrete OIDC adapter from trusted
 * server-side configuration before composing the runtime.
 */
export async function createProductionRuntimeWithOidc(options = {}) {
  const env = options.env ?? process.env;
  const config = validateProductionConfig(env);
  if (!options.pool || typeof options.pool.query !== "function") {
    throw new TypeError("A connected PostgreSQL pool is required.");
  }
  if (typeof options.isSecureRequest !== "function") {
    throw new TypeError("A trusted TLS transport verifier is required.");
  }
  if (typeof options.authRateLimiter !== "function") {
    throw new TypeError("A shared authentication rate limiter is required.");
  }
  const adapterFactory = options.oidcAdapterFactory ?? createOpenIdClientAdapter;
  if (typeof adapterFactory !== "function") {
    throw new TypeError("A maintained OIDC adapter factory is required.");
  }
  const oidcAdapter = await adapterFactory({
    issuer: config.oidcIssuer,
    clientId: config.oidcClientId,
    clientSecret: required(env, "OIDC_CLIENT_SECRET"),
    redirectUri: config.oidcRedirectUri
  });
  return createProductionRuntime({ ...options, env, oidcAdapter });
}

export function createProductionRuntime({ env = process.env, pool, oidcAdapter, isSecureRequest, authRateLimiter, fetchImpl = globalThis.fetch, createGitHubAppClient, createGitHubInstallationClient, officeStorageDriver, officeEnvelopeCrypto, providerExecutionConfig = null, wholeRunOrchestrator = null } = {}) {
  const config = validateProductionConfig(env);
  if (!pool || typeof pool.query !== "function") throw new TypeError("A connected PostgreSQL pool is required.");
  if (!oidcAdapter || typeof oidcAdapter.buildAuthorizationUrl !== "function" || typeof oidcAdapter.completeAuthorizationCode !== "function") throw new TypeError("One discovered OIDC adapter with authorization and validated code-grant methods is required.");
  if (typeof isSecureRequest !== "function") throw new TypeError("A trusted TLS transport verifier is required.");
  if (typeof authRateLimiter !== "function") throw new TypeError("A shared authentication rate limiter is required.");

  const userStore = new PostgresUserStore({ pool });
  const subscriptionStore = new PostgresSubscriptionEntitlementStore({ pool });
  const featureAccess = ({ userId, featureKey }) => subscriptionStore.hasActiveFeature({ userId, featureKey });
  if (Boolean(officeStorageDriver) !== Boolean(officeEnvelopeCrypto)) throw new TypeError("Both private office storage driver and envelope crypto adapters are required together.");
  const officeFileQuarantineRepository = officeStorageDriver ? new PostgresOfficeFileQuarantineRepository({ pool }) : null;
  const officeStorage = officeStorageDriver ? createSecureOfficeObjectStorageAdapter({ driver: officeStorageDriver, envelopeCrypto: officeEnvelopeCrypto }) : null;
  const officeFileUploadApi = officeStorage ? createOfficeFileUploadApi({ quarantineRepository: officeFileQuarantineRepository, storage: officeStorage, featureAccess }) : null;
  const subscriptionApi = createSubscriptionEntitlementApi({ store: subscriptionStore });
  const profileStore = new PostgresProviderProfileStore({ pool });
  const secretStorage = new PostgresEncryptedSecretStorage({ pool });
  const vault = new AesGcmVault({ masterKey: config.vaultMasterKey, storage: secretStorage });
  const credentialService = new ProviderCredentialService({ vault, store: profileStore });
  const adapters = createDefaultProviderAdapters({ fetchImpl });
  const learningMemoryStore = new PostgresAILearningMemoryStore({
    pool,
    authorizeAdmin: createSingleAdminAuthorizer({ pool, issuer: config.oidcIssuer, subject: config.adminOidcSubject })
  });
  const gateway = new AIProviderGateway({ vault, adapters, learningMemoryStore });
  const providerExecutionAdapters = providerExecutionConfig === null ? null : createProductionProviderExecutionAdapters({ pool, profileStore, gateway, ...providerExecutionConfig });
  const modelCatalog = new AIProviderModelCatalog({ fetchImpl });
  const providerManagementApi = createProviderManagementApi({ credentialService, profileStore, gateway });
  const providerVerificationApi = createProviderVerificationApi({ profileStore, vault, modelCatalog });

  const transactionStore = new PostgresOidcLoginTransactionStore({ pool, masterKey: config.vaultMasterKey });
  const sessionService = new PostgresSessionService({ pool, userStore, audience: config.oidcAudience, lifetimeSeconds: config.sessionLifetimeSeconds });
  const cookies = createSessionCookieAdapters({ maxAgeSeconds: config.sessionLifetimeSeconds, loginStateTtlSeconds: 300 });
  const oidcLoginFlow = createOidcLoginFlow({
    issuer: config.oidcIssuer,
    clientId: config.oidcClientId, redirectUri: config.oidcRedirectUri, transactionStore,
    buildAuthorizationUrl: parameters => oidcAdapter.buildAuthorizationUrl(parameters),
    completeAuthorizationCode: input => oidcAdapter.completeAuthorizationCode(input), authorizeIdentity: config.identityPolicy.isAllowed, sessionService,
    writeSessionCookie: cookies.writeSessionCookie, clearSessionCookie: cookies.clearSessionCookie,
    readSessionToken: cookies.readSessionToken, revokeSession: token => sessionService.revoke(token),
    readLoginStateCookie: cookies.readLoginStateCookie, writeLoginStateCookie: cookies.writeLoginStateCookie,
    clearLoginStateCookie: cookies.clearLoginStateCookie, verifySession: token => sessionService.verify(token)
  });
  const verifySession = async request => {
    const token = cookies.readSessionToken(request);
    if (!token) { const error = new Error("Authentication required."); error.code = "unauthorized"; throw error; }
    const claims = await sessionService.verify(token);
    if (!claims) { const error = new Error("Authentication required."); error.code = "unauthorized"; throw error; }
    return { issuer: claims.iss, subject: claims.sub, audience: claims.aud, issuedAt: claims.iat, expiresAt: claims.exp };
  };
  const authenticate = createVerifiedAuthContext({ userStore, verifySession, identityPolicy: config.identityPolicy });
  const csrf = createSessionCsrfAdapters({ readSessionToken: cookies.readSessionToken, sessionService });
  let githubAppApi = null;
  let githubSourceContextApi = null;
  let githubSourceBrowserApi = null;
  let githubAccountStore = null;
  let taskStore = null;
  let taskApi = null;
  let executionRunStore = null;
  let executionConfirmationStore = null;
  let executionQueueStore = null;
  let executionWorker = null;
  let executionApi = null;
  if (env.GITHUB_APP_SLUG) {
    const githubAdapter = createGitHubAppRuntimeAdapter({ appSlug: env.GITHUB_APP_SLUG, createAppClient: createGitHubAppClient, createInstallationClient: createGitHubInstallationClient });
    githubAccountStore = new PostgresGitHubAccountStore({ pool });
    const installationFlow = createGitHubAppInstallationFlow({ appSlug: githubAdapter.appSlug, stateStore: new PostgresGitHubInstallationStateStore({ pool }), accountStore: githubAccountStore, inspectInstallation: githubAdapter.inspectInstallation });
    const createSelectedInstallationClient = async ({ account }) => githubAdapter.createInstallationClient({ installationId: account.installationId });
    const accountApi = createGitHubAccountRepositoryApi({ accountStore: githubAccountStore, createInstallationClient: createSelectedInstallationClient });
    githubSourceContextApi = createGitHubSourceContextApi({ accountStore: githubAccountStore, accountApi, createInstallationClient: createSelectedInstallationClient });
    githubSourceBrowserApi = createGitHubSourceBrowserApi({ accountStore: githubAccountStore, accountApi, createInstallationClient: createSelectedInstallationClient });
    githubAppApi = createGitHubAppHttpApi({ installationFlow, accountApi, authenticate, allowedOrigin: config.appOrigin, isSecureRequest, verifyCsrfToken: csrf.verifyCsrfToken, authRateLimiter });
    taskStore = new PostgresTaskStore({ pool });
    taskApi = createTaskApi({ taskStore, accountStore: githubAccountStore, accountApi, profileStore, gateway, featureAccess, sourceContextApi: githubSourceContextApi });
    executionRunStore = new PostgresExecutionRunStore({ pool });
    executionConfirmationStore = new PostgresExecutionConfirmationStore({ pool });
    const executionAdmissionStore = new PostgresExecutionAdmissionStore({ pool });
    const confirmationService = createExecutionConfirmationService({ store: executionConfirmationStore });
    executionQueueStore = new PostgresExecutionQueueStore({ pool });
    const configuredOrchestrator = wholeRunOrchestrator ??
      (providerExecutionAdapters ? providerExecutionAdapters.createOrchestrator({ queueStore: executionQueueStore }) : null);
    const executionHandler = configuredOrchestrator
      ? createWholeRunWorkerHandler({ orchestrator: configuredOrchestrator })
      : async () => { throw new Error("execution_handler_not_configured"); };
    executionWorker = createExecutionWorkerRuntime({ queueStore: executionQueueStore, enabled: false, handler: executionHandler });
    const preflightApi = createExecutionPreflightApi({ taskStore, runStore: executionRunStore, accountStore: githubAccountStore, accountApi, profileStore, featureAccess });
    const confirmationApi = createExecutionConfirmationApi({ runStore: executionRunStore, confirmationService, admissionStore: executionAdmissionStore, featureAccess });
    executionApi = Object.freeze({ ...preflightApi, ...confirmationApi });
  }
  const privateMemberDashboard = new PrivateMemberDashboard({ pool, issuer: config.oidcIssuer, adminSubject: config.adminOidcSubject, authorizeAdmin: createSingleAdminAuthorizer({ pool, issuer: config.oidcIssuer, subject: config.adminOidcSubject }) });
  let providerSecretCleanupQueue = null;
  let providerSecretCleanupOperations = null;
  if (config.adminOidcSubject) {
    providerSecretCleanupQueue = new PostgresProviderSecretCleanupQueue({ pool });
    providerSecretCleanupOperations = new ProviderSecretCleanupOperations({ queue: providerSecretCleanupQueue, authorizeAdmin: createSingleAdminAuthorizer({ pool, issuer: config.oidcIssuer, subject: config.adminOidcSubject }) });
  }
  const checkReadiness = createReadinessCheck({ pool, requiredDependencies: { oidc: true, sessions: true, vault: true, providerGateway: true, rateLimiter: true, tlsVerifier: true } });
  const server = createBackendServer({ providerManagementApi, providerVerificationApi, githubAppApi, githubSourceContextApi, githubSourceBrowserApi, taskApi, executionApi, providerSecretCleanupOperations, privateMemberDashboard, subscriptionApi, officeFileUploadApi, authenticate, oidcLoginFlow, allowedOrigin: config.appOrigin, isSecureRequest, authRateLimiter, verifyCsrfToken: csrf.verifyCsrfToken, issueCsrfToken: csrf.issueCsrfToken, checkReadiness });

  return Object.freeze({
    server,
    listen() { server.listen(config.port, config.host); return server; },
    async close() { await executionWorker?.shutdown(); return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); },
    stores: Object.freeze({ userStore, profileStore, secretStorage, transactionStore, sessionService, learningMemoryStore, githubAccountStore, taskStore, executionRunStore, executionConfirmationStore, executionQueueStore, providerExecutionAdapters, providerSecretCleanupQueue, subscriptionStore, subscriptionApi, officeFileQuarantineRepository, officeStorage }),
    executionWorker,
    providerExecutionAdapters,
    security: Object.freeze({ appOrigin: config.appOrigin, oidcIssuer: config.oidcIssuer, port: config.port, host: config.host, sessionLifetimeSeconds: config.sessionLifetimeSeconds, singleAdminConfigured: Boolean(config.adminOidcSubject), privateAccessConfigured: true, memberCapacity: "unlimited", githubWriteApprovalApiEnabled: false, githubWritesEnabled: false })
  });
}
