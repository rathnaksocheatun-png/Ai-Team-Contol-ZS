import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { randomBytes, randomUUID } from "node:crypto";
import { readSessionCookie } from "./security/session-csrf.mjs";
import { validateTaskRequest } from "./task-validation.mjs";
import { getProviderCatalog } from "./providers/catalog.mjs";
import { encryptProviderSecret } from "./security/provider-secret-envelope.mjs";

const MAX_BODY_BYTES = 24 * 1024;
const STATIC_ASSETS = new Map([
  ["/", { url: new URL("../index.html", import.meta.url), type: "text/html; charset=utf-8" }],
  ["/index.html", { url: new URL("../index.html", import.meta.url), type: "text/html; charset=utf-8" }],
  ["/app.js", { url: new URL("../app.js", import.meta.url), type: "text/javascript; charset=utf-8" }],
  ["/i18n.js", { url: new URL("../i18n.js", import.meta.url), type: "text/javascript; charset=utf-8" }],
  ["/styles.css", { url: new URL("../styles.css", import.meta.url), type: "text/css; charset=utf-8" }]
]);

function sendJson(response, status, payload, extraHeaders = {}) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...extraHeaders
  });
  response.end(JSON.stringify(payload));
}

function applySecurityHeaders(response) {
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("x-frame-options", "DENY");
  response.setHeader("referrer-policy", "no-referrer");
  if (process.env.NODE_ENV === "production") response.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
  response.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
}

function isSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error("Request body is too large."), { statusCode: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must contain valid JSON."), { statusCode: 400 });
  }
}

export function createServer({ sessionService = null, githubOAuth = null, credentialStore = null, trainingStore = null, taskStore = null, encryptionKey = null, rateLimiter = null } = {}) {
  const server = createHttpServer(async (request, response) => {
    applySecurityHeaders(response);

    async function currentSession() {
      const id = readSessionCookie(request.headers.cookie);
      return id && sessionService ? { id, session: await sessionService.get({ sessionId: id }) } : null;
    }
    async function csrfProtectedSession() {
      const current = await currentSession();
      if (!current?.session || !sessionService ||
          !await sessionService.verifyCsrf({ sessionId: current.id, suppliedToken: request.headers["x-csrf-token"] })) {
        sendJson(response, 403, { error: "A valid session and CSRF token are required." });
        return null;
      }
      return current;
    }
    async function authorizedMutation() {
      const current = await csrfProtectedSession();
      if (!current) return null;
      if (current.session.ownerId.startsWith("anonymous:")) {
        sendJson(response, 403, { error: "Sign in before performing this action." });
        return null;
      }
      return current;
    }
    async function enforceRateLimit(key, limit, windowMs) {
      if (!rateLimiter) return true;
      try {
        const result = await rateLimiter.consume({ key, limit, windowMs });
        if (result.allowed) return true;
        const retryAfterSeconds = Math.max(1, Math.ceil((result.retryAfterMs ?? windowMs) / 1000));
        sendJson(response, 429, { error: "Too many requests. Please wait before trying again.", retryAfterSeconds }, {
          "retry-after": String(retryAfterSeconds)
        });
        return false;
      } catch {
        sendJson(response, 503, { error: "Rate-limit protection is temporarily unavailable. Please retry later." });
        return false;
      }
    }

    const url = new URL(request.url ?? "/", "http://localhost");
    const isOAuthCallback = request.method === "GET" && url.pathname === "/auth/github/callback";
    if (!isOAuthCallback && !isSameOrigin(request)) {
      sendJson(response, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    if (request.method === "GET" && STATIC_ASSETS.has(url.pathname)) {
      const asset = STATIC_ASSETS.get(url.pathname);
      try {
        const content = await readFile(asset.url);
        response.writeHead(200, {
          "content-type": asset.type,
          "cache-control": "no-store"
        });
        response.end(content);
      } catch {
        sendJson(response, 500, { error: "Unable to load the application asset." });
      }
      return;
    }


    if (request.method === "POST" && url.pathname === "/auth/github/start") {
      if (!sessionService || !githubOAuth) {
        sendJson(response, 503, { error: "Authentication is not configured. Set PostgreSQL and GitHub App secrets first." });
        return;
      }
      const current = await csrfProtectedSession();
      if (!current) return;
      if (!await enforceRateLimit("github-oauth-start:" + current.session.ownerId, 5, 15 * 60 * 1000)) return;
      try {
        const intentOwnerId = current.session.ownerId.startsWith("anonymous:") ? null : current.session.ownerId;
        const authorization = await githubOAuth.begin({ sessionId: current.id, intentOwnerId });
        sendJson(response, 200, { url: authorization.url, expiresAt: authorization.expiresAt });
      } catch {
        sendJson(response, 503, { error: "Unable to start GitHub authorization." });
      }
      return;
    }

    if (request.method === "GET" && url.pathname === "/auth/github/callback") {
      if (!sessionService || !githubOAuth) {
        sendJson(response, 503, { error: "Authentication is not configured." });
        return;
      }
      if (url.searchParams.has("error")) {
        response.writeHead(303, { location: "/?auth=denied", "cache-control": "no-store" });
        response.end();
        return;
      }
      try {
        const sessionId = readSessionCookie(request.headers.cookie);
        const session = sessionId ? await sessionService.get({ sessionId }) : null;
        if (!session) throw new Error("The initiating browser session has expired.");
        const completed = await githubOAuth.complete({
          code: url.searchParams.get("code"),
          state: url.searchParams.get("state"),
          sessionId,
          sessionOwnerId: session.ownerId
        });
        response.writeHead(303, {
          "set-cookie": completed.session.cookie,
          location: "/?auth=connected",
          "cache-control": "no-store"
        });
        response.end();
      } catch {
        response.writeHead(303, { location: "/?auth=failed", "cache-control": "no-store" });
        response.end();
      }
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/me") {
      if (!sessionService) {
        sendJson(response, 200, { authenticated: false });
        return;
      }
      let sessionId = readSessionCookie(request.headers.cookie);
      let session = sessionId ? await sessionService.get({ sessionId }) : null;
      const headers = {};
      if (!session) {
        const issued = await sessionService.create("anonymous:" + randomBytes(18).toString("hex"));
        sessionId = issued.sessionId;
        session = await sessionService.get({ sessionId });
        headers["set-cookie"] = issued.cookie;
      }
      if (!session) {
        sendJson(response, 503, { error: "Unable to establish a browser session." });
        return;
      }
      if (session.ownerId.startsWith("anonymous:")) {
        sendJson(response, 200, { authenticated: false, csrfToken: session.csrfToken }, headers);
        return;
      }
      sendJson(response, 200, {
        authenticated: true,
        ownerId: session.ownerId,
        csrfToken: session.csrfToken,
        accounts: githubOAuth ? await githubOAuth.listAccounts(session.ownerId) : []
      }, headers);
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/github/repos") {
      if (!sessionService || !githubOAuth) {
        sendJson(response, 503, { error: "GitHub integration is not configured." });
        return;
      }
      const sessionId = readSessionCookie(request.headers.cookie);
      const session = sessionId ? await sessionService.get({ sessionId }) : null;
      if (!session || session.ownerId.startsWith("anonymous:")) {
        sendJson(response, 401, { error: "Sign in first." });
        return;
      }
      const accountId = url.searchParams.get("accountId");
      if (!accountId || !/^\d{1,20}$/.test(accountId)) {
        sendJson(response, 400, { error: "Select a linked GitHub account." });
        return;
      }
      try {
        sendJson(response, 200, {
          repositories: await githubOAuth.listRepositories({ ownerId: session.ownerId, accountId })
        });
      } catch {
        sendJson(response, 502, { error: "Unable to load repositories for the selected account." });
      }
      return;
    }

    if (request.method === "POST" && url.pathname === "/auth/logout") {
      if (!sessionService) {
        sendJson(response, 503, { error: "Authentication is not configured." });
        return;
      }
      const sessionId = readSessionCookie(request.headers.cookie);
      if (!sessionId) {
        response.writeHead(204);
        response.end();
        return;
      }
      const session = await sessionService.get({ sessionId });
      if (!session || !await sessionService.verifyCsrf({
        sessionId,
        suppliedToken: request.headers["x-csrf-token"]
      })) {
        sendJson(response, 403, { error: "A valid session and CSRF token are required." });
        return;
      }
      await sessionService.revoke({ sessionId });
      response.writeHead(204, {
        "set-cookie": sessionService.logoutCookie(),
        "cache-control": "no-store"
      });
      response.end();
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/training/notes") {
      if (!trainingStore || !sessionService) { sendJson(response, 503, { error: "Private training storage is not configured." }); return; }
      const current = await currentSession();
      if (!current?.session || current.session.ownerId.startsWith("anonymous:")) { sendJson(response, 401, { error: "Sign in first." }); return; }
      sendJson(response, 200, { notes: await trainingStore.list(current.session.ownerId) });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/training/notes") {
      if (!trainingStore) { sendJson(response, 503, { error: "Private training storage is not configured." }); return; }
      const current = await authorizedMutation();
      if (!current) return;
      try {
        const body = await readJson(request);
        const title = typeof body.title === "string" ? body.title.trim() : "";
        const content = typeof body.content === "string" ? body.content.trim() : "";
        const noteId = typeof body.noteId === "string" && /^[a-f0-9-]{36}$/.test(body.noteId) ? body.noteId : randomUUID();
        if (!title || title.length > 120 || !content || Buffer.byteLength(content, "utf8") > 20 * 1024) {
          sendJson(response, 400, { error: "A title up to 120 characters and content up to 20 KiB are required." });
          return;
        }
        await trainingStore.upsert({ ownerId: current.session.ownerId, noteId, title, content });
        sendJson(response, 200, { saved: true, noteId });
      } catch (error) { sendJson(response, 400, { error: error.message || "Unable to save private training note." }); }
      return;
    }

    if (request.method === "DELETE" && /^\/api\/training\/notes\/[a-f0-9-]{36}$/.test(url.pathname)) {
      if (!trainingStore) { sendJson(response, 503, { error: "Private training storage is not configured." }); return; }
      const current = await authorizedMutation();
      if (!current) return;
      const noteId = url.pathname.split("/").pop();
      const removed = await trainingStore.remove(current.session.ownerId, noteId);
      sendJson(response, 200, { removed });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/health") {
      sendJson(response, 200, {
        status: "ok",
        service: "ai-team-control-center",
        persistenceConfigured: Boolean(sessionService),
        githubOAuthConfigured: Boolean(githubOAuth),
        providerCredentialsConfigured: Boolean(credentialStore && encryptionKey),
        taskQueueConfigured: Boolean(taskStore),
        executionEnabled: false,
        providersConnected: false
      });
      return;
    }

    if (request.method === "POST" && /^\/api\/providers\/[a-z]+\/credential$/.test(url.pathname)) {
      if (!credentialStore || !Buffer.isBuffer(encryptionKey)) { sendJson(response, 503, { error: "Encrypted provider credential storage is not configured." }); return; }
      const current = await authorizedMutation();
      if (!current) return;
      if (!await enforceRateLimit("provider-credential-write:" + current.session.ownerId, 20, 60 * 60 * 1000)) return;
      const providerId = url.pathname.split("/")[3];
      if (!["openai", "anthropic", "google", "deepseek", "xai"].includes(providerId)) { sendJson(response, 404, { error: "Unknown AI provider." }); return; }
      if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) { sendJson(response, 415, { error: "Content-Type must be application/json." }); return; }
      try {
        const body = await readJson(request);
        const rawKey = body?.apiKey;
        if (typeof rawKey !== "string" || rawKey.trim().length < 8 || rawKey.length > 4096 || /[\s\u0000-\u001f\u007f]/.test(rawKey)) {
          sendJson(response, 400, { error: "Enter a valid provider API key (8 to 4096 characters, no whitespace or control characters)." });
          return;
        }
        const envelope = encryptProviderSecret({ secret: rawKey, key: encryptionKey, ownerId: current.session.ownerId, providerId, credentialId: "default" });
        await credentialStore.upsert({ ownerId: current.session.ownerId, providerId, credentialId: "default", envelope });
        sendJson(response, 200, { saved: true, providerId });
      } catch (error) { sendJson(response, 400, { error: "Unable to save provider credential." }); }
      return;
    }

    if (request.method === "DELETE" && /^\/api\/providers\/[a-z]+\/credential$/.test(url.pathname)) {
      if (!credentialStore) { sendJson(response, 503, { error: "Provider credential storage is not configured." }); return; }
      const current = await authorizedMutation();
      if (!current) return;
      const providerId = url.pathname.split("/")[3];
      if (!["openai", "anthropic", "google", "deepseek", "xai"].includes(providerId)) { sendJson(response, 404, { error: "Unknown AI provider." }); return; }
      const removed = await credentialStore.remove(current.session.ownerId, providerId, "default");
      sendJson(response, 200, { removed, providerId });
      return;
    }

    if (request.method === "POST" && /^\/api\/providers\/[a-z]+\/chat$/.test(url.pathname)) {
      const providerId = url.pathname.split("/")[3];
      if (!["openai", "anthropic", "google", "deepseek", "xai"].includes(providerId)) {
        sendJson(response, 404, { error: "Unknown AI provider." });
        return;
      }
      sendJson(response, 503, {
        error: "AI execution is disabled until durable per-user quotas, cost limits, concurrency controls, and audit logging are enabled."
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/providers") {
      const current = await currentSession();
      const configured = current?.session && credentialStore ? await credentialStore.list(current.session.ownerId) : [];
      const configuredIds = new Set(configured.map(item => item.provider_id));
      sendJson(response, 200, {
        providers: getProviderCatalog().map(provider => ({
          ...provider,
          connected: configuredIds.has(provider.id),
          status: configuredIds.has(provider.id) ? "credential_saved" : "credential_missing",
          chatEnabled: false
        })),
        message: "API keys can be stored encrypted by the signed-in owner; AI execution remains disabled pending quota, cost, concurrency, and audit controls."
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/tasks") {
      if (!taskStore || !sessionService) { sendJson(response, 503, { error: "Persistent task queue is not configured." }); return; }
      const current = await currentSession();
      if (!current?.session || current.session.ownerId.startsWith("anonymous:")) { sendJson(response, 401, { error: "Sign in first." }); return; }
      sendJson(response, 200, { tasks: await taskStore.list(current.session.ownerId) });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/tasks") {
      if (!taskStore || !sessionService || !githubOAuth) { sendJson(response, 503, { error: "Persistent task queue and GitHub integration are not configured." }); return; }
      const current = await authorizedMutation();
      if (!current) return;
      if (!await enforceRateLimit("task-create:" + current.session.ownerId, 10, 60 * 60 * 1000)) return;
      if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) { sendJson(response, 415, { error: "Content-Type must be application/json." }); return; }
      try {
        const body = await readJson(request);
        const validated = validateTaskRequest({
          account: body.account,
          repository: body.repository,
          task: body.task,
          approved: body.approved
        });
        if (!validated.ok) { sendJson(response, 400, { error: validated.error }); return; }
        const accountId = typeof body.accountId === "string" ? body.accountId : "";
        if (!/^\d{1,20}$/.test(accountId)) { sendJson(response, 400, { error: "Select a linked GitHub account." }); return; }
        const accounts = await githubOAuth.listAccounts(current.session.ownerId);
        const account = accounts.find(item => String(item.account_id) === accountId && item.login === validated.value.account);
        if (!account) { sendJson(response, 403, { error: "The selected GitHub account is not linked to this workspace." }); return; }
        const repositories = await githubOAuth.listRepositories({ ownerId: current.session.ownerId, accountId });
        const selectedRepository = repositories.find(item => item.fullName === validated.value.repository);
        if (!selectedRepository || selectedRepository.permissions?.push !== true) {
          sendJson(response, 403, { error: "The selected repository is not accessible with write permission for this GitHub account." });
          return;
        }
        const task = await taskStore.create({
          ownerId: current.session.ownerId,
          githubAccountId: accountId,
          githubLogin: validated.value.account,
          repository: validated.value.repository,
          description: validated.value.task,
          idempotencyKey: body.idempotencyKey || randomUUID()
        });
        sendJson(response, 202, {
          task,
          message: "Task saved as queued. No AI provider call, code execution, or repository change has started."
        });
      } catch (error) {
        const status = /idempotency key was already used/i.test(error.message || "") ? 409 : (error.statusCode || 400);
        sendJson(response, status, { error: error.message || "Unable to queue task." });
      }
      return;
    }

    if (request.method === "GET" && /^\/api\/tasks\/[a-f0-9-]{36}$/.test(url.pathname)) {
      if (!taskStore || !sessionService) { sendJson(response, 503, { error: "Persistent task queue is not configured." }); return; }
      const current = await currentSession();
      if (!current?.session || current.session.ownerId.startsWith("anonymous:")) { sendJson(response, 401, { error: "Sign in first." }); return; }
      const task = await taskStore.get(current.session.ownerId, url.pathname.split("/").pop());
      if (!task) { sendJson(response, 404, { error: "Task not found." }); return; }
      sendJson(response, 200, { task });
      return;
    }

    if (request.method === "POST" && /^\/api\/tasks\/[a-f0-9-]{36}\/approve$/.test(url.pathname)) {
      if (!taskStore || typeof taskStore.approve !== "function") { sendJson(response, 503, { error: "Task approval is not configured." }); return; }
      const current = await authorizedMutation();
      if (!current) return;
      if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) { sendJson(response, 415, { error: "Content-Type must be application/json." }); return; }
      try {
        const body = await readJson(request);
        if (!Number.isSafeInteger(body.taskVersion) || body.taskVersion < 1 ||
            typeof body.approvalDigest !== "string" || !/^[a-f0-9]{64}$/.test(body.approvalDigest)) {
          sendJson(response, 400, { error: "A valid task version and plan approval digest are required." }); return;
        }
        const task = await taskStore.approve({
          ownerId: current.session.ownerId, taskId: url.pathname.split("/")[3],
          taskVersion: body.taskVersion, suppliedDigest: body.approvalDigest
        });
        if (!task) { sendJson(response, 404, { error: "Task not found." }); return; }
        sendJson(response, 200, { task, message: "Plan approved. No code execution, repository write, merge, or deployment has started." });
      } catch (error) { sendJson(response, 409, { error: error.message || "Unable to approve this task plan." }); }
      return;
    }

    if (request.method === "POST" && /^\/api\/tasks\/[a-f0-9-]{36}\/cancel$/.test(url.pathname)) {
      if (!taskStore) { sendJson(response, 503, { error: "Persistent task queue is not configured." }); return; }
      const current = await authorizedMutation();
      if (!current) return;
      try {
        const task = await taskStore.cancel({ ownerId: current.session.ownerId, taskId: url.pathname.split("/")[3] });
        if (!task) { sendJson(response, 404, { error: "Task not found." }); return; }
        sendJson(response, 200, { task });
      } catch (error) { sendJson(response, 409, { error: error.message || "Unable to cancel task." }); }
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/tasks/validate") {
      if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
        sendJson(response, 415, { error: "Content-Type must be application/json." });
        return;
      }
      try {
        const result = validateTaskRequest(await readJson(request));
        if (!result.ok) {
          sendJson(response, 400, { error: result.error });
          return;
        }
        sendJson(response, 200, {
          task: result.value,
          message: "Preflight passed. No AI provider or GitHub operation was started."
        });
      } catch (error) {
        sendJson(response, error.statusCode ?? 400, { error: error.message ?? "Invalid request." });
      }
      return;
    }

    sendJson(response, 404, { error: "Not found." });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 50;
  return server;
}


async function createProductionServices() {
  const isProduction = process.env.NODE_ENV === "production";
  if (!process.env.DATABASE_URL) {
    if (isProduction) throw new Error("DATABASE_URL is required in production. Run npm run migrate before starting the service.");
    return {};
  }
  const { createConfiguredPostgresPool, createPostgresStorage, createGitHubIdentityStore, createProviderCredentialStore, createPrivateTrainingStore, createPostgresRateLimitStore } = await import("./storage/postgres.mjs");
  const { createRateLimiter } = await import("./security/rate-limiter.mjs");
  const { createPostgresTaskStore } = await import("./storage/postgres-task-store.mjs");
  const { createSessionService } = await import("./security/session-service.mjs");
  const { createOAuthTransactionService } = await import("./security/oauth-transaction-store.mjs");
  const pool = await createConfiguredPostgresPool();
  const rateLimitStore = createPostgresRateLimitStore({ pool });
  await rateLimitStore.purgeExpired();
  const rateLimiter = createRateLimiter({ storage: rateLimitStore });
  const sessionService = createSessionService({
    storage: createPostgresStorage({ pool, namespace: "session" })
  });
  const services = { sessionService, rateLimiter, pool, trainingStore: createPrivateTrainingStore({ pool }), taskStore: createPostgresTaskStore({ pool }) };
  if (process.env.CREDENTIAL_ENCRYPTION_KEY) {
    const key = Buffer.from(process.env.CREDENTIAL_ENCRYPTION_KEY, "base64");
    if (key.length !== 32 || key.toString("base64") !== process.env.CREDENTIAL_ENCRYPTION_KEY) {
      throw new Error("CREDENTIAL_ENCRYPTION_KEY must be canonical base64 for exactly 32 random bytes.");
    }
    services.encryptionKey = key;
    services.credentialStore = createProviderCredentialStore({ pool });
  }
  const githubConfig = [
    process.env.GITHUB_APP_CLIENT_ID,
    process.env.GITHUB_APP_CLIENT_SECRET,
    process.env.GITHUB_APP_CALLBACK_URL
  ];
  if (githubConfig.some(Boolean) && (!githubConfig.every(Boolean) || !services.encryptionKey)) {
    throw new Error("GitHub OAuth requires client ID, client secret, callback URL, and CREDENTIAL_ENCRYPTION_KEY.");
  }
  if (isProduction && !services.encryptionKey) {
    throw new Error("CREDENTIAL_ENCRYPTION_KEY is required in production.");
  }
  if (isProduction && !githubConfig.every(Boolean)) {
    throw new Error("GitHub OAuth client ID, client secret, and callback URL are required in production.");
  }
  if (githubConfig.every(Boolean) && services.encryptionKey) {
    const { createGitHubAppOAuth } = await import("./github/oauth.mjs");
    const transactions = createOAuthTransactionService({
      storage: createPostgresStorage({ pool, namespace: "oauth" })
    });
    services.githubOAuth = createGitHubAppOAuth({
      clientId: process.env.GITHUB_APP_CLIENT_ID,
      clientSecret: process.env.GITHUB_APP_CLIENT_SECRET,
      callbackUrl: process.env.GITHUB_APP_CALLBACK_URL,
      transactions,
      sessions: sessionService,
      identities: createGitHubIdentityStore({ pool }),
      encryptionKey: services.encryptionKey
    });
  }
  return services;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || "0.0.0.0";
  const port = Number.parseInt(process.env.PORT || "3000", 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  const services = await createProductionServices();
  createServer(services).listen(port, host, () => {
    process.stdout.write(`AI Team Control Center listening on http://${host}:${port}\n`);
  });
}
