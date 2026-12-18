import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const TOKEN_BYTES = 32;
const TRANSACTION_TTL_MS = 10 * 60 * 1000;

function constantTimeTokenMatch(expected, supplied) {
  if (typeof expected !== "string" || typeof supplied !== "string") return false;
  if (!/^[A-Za-z0-9_-]{43}$/.test(expected) || !/^[A-Za-z0-9_-]{43}$/.test(supplied)) return false;
  const left = Buffer.from(expected, "base64url");
  const right = Buffer.from(supplied, "base64url");
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createOAuthTransaction({ now = Date.now() } = {}) {
  if (!Number.isSafeInteger(now) || now < 0) throw new TypeError("now must be a non-negative safe integer.");
  const state = randomBytes(TOKEN_BYTES).toString("base64url");
  const codeVerifier = randomBytes(TOKEN_BYTES).toString("base64url");
  const nonce = randomBytes(TOKEN_BYTES).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  return Object.freeze({
    state,
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: "S256",
    nonce,
    createdAt: now,
    expiresAt: now + TRANSACTION_TTL_MS
  });
}

export function verifyOAuthTransaction({ transaction, returnedState, now = Date.now() }) {
  if (!transaction || typeof transaction !== "object" || !Number.isSafeInteger(now) || now < 0) return false;
  if (!Number.isSafeInteger(transaction.createdAt) || !Number.isSafeInteger(transaction.expiresAt)) return false;
  if (transaction.expiresAt - transaction.createdAt !== TRANSACTION_TTL_MS) return false;
  if (transaction.createdAt > now || transaction.expiresAt <= now) return false;
  if (transaction.codeChallengeMethod !== "S256") return false;
  if (!constantTimeTokenMatch(transaction.state, returnedState)) return false;
  if (!/^[A-Za-z0-9_-]{43}$/.test(transaction.codeVerifier ?? "")) return false;
  if (!/^[A-Za-z0-9_-]{43}$/.test(transaction.nonce ?? "")) return false;
  const expectedChallenge = createHash("sha256").update(transaction.codeVerifier, "ascii").digest("base64url");
  return typeof transaction.codeChallenge === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(transaction.codeChallenge) &&
    constantTimeTokenMatch(expectedChallenge, transaction.codeChallenge);
}

export function getOAuthTransactionTtlMs() {
  return TRANSACTION_TTL_MS;
}
