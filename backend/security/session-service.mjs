import { createHash, randomBytes } from "node:crypto";
import {
  buildLogoutCookie,
  buildSessionCookie,
  createCsrfToken,
  createSessionId,
  verifyCsrfToken
} from "./session-csrf.mjs";

const DEFAULT_TTL_SECONDS = 3600;
const MAX_TTL_SECONDS = 86400;

function digestSessionId(sessionId) {
  return createHash("sha256").update(sessionId, "utf8").digest("hex");
}

function validateOwnerId(ownerId) {
  if (typeof ownerId !== "string" || ownerId.length < 1 || ownerId.length > 256) {
    throw new TypeError("A valid owner identifier is required.");
  }
}

/**
 * Server-side session lifecycle over a storage adapter.
 * Required adapter methods:
 * - putIfAbsent(key, value, ttlMs): atomic insert-if-absent.
 * - get(key): read without mutation.
 * - take(key): atomic read-and-delete.
 * - takeIfOwner(key, ownerId): atomically compare the owner and delete/return
 *   the record only when it matches; otherwise leave it untouched.
 * Use a shared durable store in production; never use process-local memory
 * for a multi-instance deployment.
 */
export function createSessionService({ storage, now = Date.now, ttlSeconds = DEFAULT_TTL_SECONDS }) {
  if (!storage || typeof storage.putIfAbsent !== "function" ||
      typeof storage.get !== "function" || typeof storage.take !== "function" ||
      typeof storage.takeIfOwner !== "function") {
    throw new TypeError("Storage must implement putIfAbsent(), get(), take(), and takeIfOwner().");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function.");
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_TTL_SECONDS) {
    throw new TypeError("Session TTL must be between 1 and 86400 seconds.");
  }

  async function issue(ownerId) {
    validateOwnerId(ownerId);
    const createdAt = now();
    if (!Number.isSafeInteger(createdAt) || createdAt < 0) throw new TypeError("Clock returned an invalid timestamp.");
    const sessionId = createSessionId();
    const csrfSecret = randomBytes(32);
    const record = Object.freeze({
      ownerId,
      createdAt,
      expiresAt: createdAt + ttlSeconds * 1000,
      csrfSecret: csrfSecret.toString("base64url")
    });
    const inserted = await storage.putIfAbsent(digestSessionId(sessionId), record, ttlSeconds * 1000);
    if (inserted !== true) throw new Error("Unable to reserve a unique session identifier.");
    return Object.freeze({
      sessionId,
      cookie: buildSessionCookie({ sessionId, maxAgeSeconds: ttlSeconds }),
      csrfToken: createCsrfToken({ sessionId, secret: csrfSecret }),
      expiresAt: record.expiresAt
    });
  }

  return Object.freeze({
    create: issue,

    async get({ sessionId }) {
      if (typeof sessionId !== "string") return null;
      const key = digestSessionId(sessionId);
      const record = await storage.get(key);
      if (!record || !Number.isSafeInteger(record.expiresAt) || record.expiresAt <= now()) {
        await storage.take(key);
        return null;
      }
      let secret;
      try {
        secret = Buffer.from(record.csrfSecret, "base64url");
        if (secret.length !== 32 || secret.toString("base64url") !== record.csrfSecret) return null;
      } catch {
        return null;
      }
      return Object.freeze({
        ownerId: record.ownerId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        csrfToken: createCsrfToken({ sessionId, secret })
      });
    },

    async verifyCsrf({ sessionId, suppliedToken }) {
      const session = await this.get({ sessionId });
      if (!session) return false;
      const record = await storage.get(digestSessionId(sessionId));
      if (!record) return false;
      const secret = Buffer.from(record.csrfSecret, "base64url");
      return verifyCsrfToken({ sessionId, secret, suppliedToken });
    },

    async revoke({ sessionId }) {
      if (typeof sessionId !== "string") return false;
      const record = await storage.take(digestSessionId(sessionId));
      return record !== null && record !== undefined;
    },

    async rotate({ sessionId, ownerId, newOwnerId = ownerId }) {
      validateOwnerId(ownerId);
      validateOwnerId(newOwnerId);
      if (typeof sessionId !== "string") return null;
      const record = await storage.takeIfOwner(digestSessionId(sessionId), ownerId);
      if (!record || !Number.isSafeInteger(record.expiresAt) || record.expiresAt <= now()) return null;
      return issue(newOwnerId);
    },

    logoutCookie: buildLogoutCookie
  });
}
