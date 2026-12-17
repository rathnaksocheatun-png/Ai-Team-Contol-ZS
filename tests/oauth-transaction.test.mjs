import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createOAuthTransaction,
  getOAuthTransactionTtlMs,
  verifyOAuthTransaction
} from "../backend/security/oauth-transaction.mjs";

test("creates independent OAuth state, PKCE S256 verifier/challenge, and nonce", () => {
  const transaction = createOAuthTransaction({ now: 1000 });
  assert.match(transaction.state, /^[A-Za-z0-9_-]{43}$/);
  assert.match(transaction.codeVerifier, /^[A-Za-z0-9_-]{43}$/);
  assert.match(transaction.nonce, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(transaction.codeChallengeMethod, "S256");
  assert.equal(transaction.codeChallenge, createHash("sha256").update(transaction.codeVerifier, "ascii").digest("base64url"));
  assert.equal(transaction.expiresAt - transaction.createdAt, getOAuthTransactionTtlMs());
  assert.notEqual(transaction.state, transaction.codeVerifier);
  assert.notEqual(transaction.state, transaction.nonce);
});

test("accepts only matching, unexpired OAuth state and valid PKCE binding", () => {
  const transaction = createOAuthTransaction({ now: 5000 });
  assert.equal(verifyOAuthTransaction({ transaction, returnedState: transaction.state, now: 5001 }), true);
  assert.equal(verifyOAuthTransaction({ transaction, returnedState: transaction.state, now: transaction.expiresAt - 1 }), true);
  assert.equal(verifyOAuthTransaction({ transaction, returnedState: transaction.state, now: transaction.expiresAt }), false);
  assert.equal(verifyOAuthTransaction({ transaction, returnedState: "wrong-state", now: 5001 }), false);
  assert.equal(verifyOAuthTransaction({ transaction, returnedState: transaction.state, now: 4999 }), false);
});

test("rejects tampered verifier, challenge, transaction lifetime, and malformed inputs", () => {
  const transaction = createOAuthTransaction({ now: 9000 });
  assert.equal(verifyOAuthTransaction({ transaction: { ...transaction, codeVerifier: "A".repeat(43) }, returnedState: transaction.state, now: 9001 }), false);
  assert.equal(verifyOAuthTransaction({ transaction: { ...transaction, codeChallenge: "A".repeat(43) }, returnedState: transaction.state, now: 9001 }), false);
  assert.equal(verifyOAuthTransaction({ transaction: { ...transaction, expiresAt: transaction.expiresAt + 1 }, returnedState: transaction.state, now: 9001 }), false);
  assert.equal(verifyOAuthTransaction({ transaction: null, returnedState: transaction.state, now: 9001 }), false);
  assert.throws(() => createOAuthTransaction({ now: -1 }), /now/);
});
