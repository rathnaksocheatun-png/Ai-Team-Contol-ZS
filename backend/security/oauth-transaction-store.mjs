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
 * Creates a one-time OAuth transaction service over a storage adapter.
 * Adapter contract:
 * - putIfAbsent(key, value, ttlMs): atomically inserts only if key is absent.
 * - take(key): atomically returns and deletes the value, or null if absent.
 * The adapter must provide shared, durable, atomic semantics in production.
 */
export function createOAuthTransactionService({ storage, now = Date.now }) {
  if (!storage || typeof storage.putIfAbsent !== "function" || typeof storage.take !== "function") {
    throw new TypeError("Storage must implement atomic putIfAbsent() and take().");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function.");

  return Object.freeze({
    async begin({ sessionId }) {
      validateSessionId(sessionId);
      const timestamp = now();
      const transaction = createOAuthTransaction({ now: timestamp });
      const key = digestState(transaction.state);
      const record = Object.freeze({
        sessionId,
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
      const record = await storage.take(digestState(returnedState));
      if (!record || record.sessionId !== sessionId) return null;
      const transaction = { ...record, state: returnedState };
      if (!verifyOAuthTransaction({ transaction, returnedState, now: now() })) return null;
      return Object.freeze({
        codeVerifier: record.codeVerifier,
        nonce: record.nonce,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt
      });
    }
  });
}
