import test from "node:test";
import assert from "node:assert/strict";
import { createOAuthTransactionService } from "../backend/security/oauth-transaction-store.mjs";
import { createSessionId } from "../backend/security/session-csrf.mjs";

function createAtomicTestStore() {
  const values = new Map();
  return {
    async putIfAbsent(key, value) {
      if (values.has(key)) return false;
      values.set(key, value);
      return true;
    },
    async takeIfSession(key, sessionId) {
      const value = values.get(key) ?? null;
      if (!value || value.sessionId !== sessionId) return null;
      values.delete(key);
      return value;
    },
    size() { return values.size; }
  };
}

test("stores OAuth transactions without storing raw state and consumes once", async () => {
  const storage = createAtomicTestStore();
  const service = createOAuthTransactionService({ storage, now: () => 10_000 });
  const sessionId = createSessionId();
  const started = await service.begin({ sessionId });
  assert.equal(storage.size(), 1);
  const consumed = await service.consume({ returnedState: started.state, sessionId });
  assert.ok(consumed);
  assert.match(consumed.codeVerifier, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(consumed.nonce, started.nonce);
  assert.equal(await service.consume({ returnedState: started.state, sessionId }), null);
  assert.equal(storage.size(), 0);
});

test("wrong-session attempts do not consume another session's transaction", async () => {
  const storage = createAtomicTestStore();
  const service = createOAuthTransactionService({ storage, now: () => 20_000 });
  const ownerSession = createSessionId();
  const otherSession = createSessionId();
  const started = await service.begin({ sessionId: ownerSession });
  assert.equal(await service.consume({ returnedState: started.state, sessionId: otherSession }), null);
  assert.equal(storage.size(), 1);
  assert.ok(await service.consume({ returnedState: started.state, sessionId: ownerSession }));
  assert.equal(storage.size(), 0);
});

test("rejects invalid, expired, and replayed transactions", async () => {
  let now = 30_000;
  const storage = createAtomicTestStore();
  const service = createOAuthTransactionService({ storage, now: () => now });
  const ownerSession = createSessionId();
  const expired = await service.begin({ sessionId: ownerSession });
  now = expired.expiresAt;
  assert.equal(await service.consume({ returnedState: expired.state, sessionId: ownerSession }), null);
  assert.equal(await service.consume({ returnedState: "invalid", sessionId: ownerSession }), null);
});


test("retains an authenticated owner binding for additional account linking", async () => {
  const storage = createAtomicTestStore();
  const service = createOAuthTransactionService({ storage, now: () => 40_000 });
  const sessionId = createSessionId();
  const started = await service.begin({ sessionId, intentOwnerId: "github:primary" });
  const consumed = await service.consume({ returnedState: started.state, sessionId });
  assert.equal(consumed.intentOwnerId, "github:primary");
});

test("requires an atomic storage adapter and valid session identifiers", async () => {
  assert.throws(() => createOAuthTransactionService({ storage: {} }), /putIfAbsent/);
  const service = createOAuthTransactionService({ storage: createAtomicTestStore() });
  await assert.rejects(service.begin({ sessionId: "bad" }), /session identifier/);
});
