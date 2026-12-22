import { createHash } from "node:crypto";
import { createOAuthTransaction, verifyOAuthTransaction, getOAuthTransactionTtlMs } from "./oauth-transaction.mjs";

function digestState(state) {
  return createHash("sha256").update(state, "utf8").digest("hex");
}

function validateSessionId(sessionId) {
  if (typeof sessionId !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(sessionId)) {
    throw new TypeError("A valid initiating session identifier is required.");
  }
}

/**
 * Creates a one-time OAuth transaction service over a shared storage adapter.
 * Adapter contract:
 * - putIfAbsent(key, value, ttlMs): atomic insert-if-absent.
 * - takeIfSession(key, sessionId): atomically compare the stored sessionId and
 *   delete/return the record only when it matches; otherwise leave it untouched.
 * The adapter must provide shared, durable, atomic semantics in production.
 */
export function createOAuthTransactionService({ storage, now = Date.now }) {
  if (!storage || typeof storage.putIfAbsent !== "function" ||
      typeof storage.takeIfSession !== "function") {
    throw new TypeError("Storage must implement atomic putIfAbsent() and takeIfSession().");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function.");

  return Object.freeze({
    async begin({ sessionId, intentOwnerId = null }) {
      validateSessionId(sessionId);
      const timestamp = now();
      const transaction = createOAuthTransaction({ now: timestamp });
      const key = digestState(transaction.state);
      const record = Object.freeze({
        sessionId,
        intentOwnerId: typeof intentOwnerId === "string" ? intentOwnerId : null,
        createdAt: transaction.createdAt,
        expiresAt: transaction.expiresAt,
        codeVerifier: transaction.codeVerifier,
        codeChallenge: transaction.codeChallenge,
        codeChallengeMethod: transaction.codeChallengeMethod,
        nonce: transaction.nonce
      });
      const inserted = await storage.putIfAbsent(key, record, getOAuthTransactionTtlMs());
      if (inserted !== true) throw new Error("Unable to reserve a unique OAuth transaction.");
      return Object.freeze({
        state: transaction.state,
        codeChallenge: transaction.codeChallenge,
        codeChallengeMethod: transaction.codeChallengeMethod,
        nonce: transaction.nonce,
        expiresAt: transaction.expiresAt
      });
    },

    async consume({ returnedState, sessionId }) {
      validateSessionId(sessionId);
      if (typeof returnedState !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(returnedState)) return null;
      // Wrong-session requests must not consume another browser's transaction.
      // The comparison and deletion must be one atomic storage operation.
      const record = await storage.takeIfSession(digestState(returnedState), sessionId);
      if (!record) return null;
      const transaction = { ...record, state: returnedState };
      if (!verifyOAuthTransaction({ transaction, returnedState, now: now() })) return null;
      return Object.freeze({
        codeVerifier: record.codeVerifier,
        nonce: record.nonce,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        intentOwnerId: record.intentOwnerId
      });
    }
  });
}
