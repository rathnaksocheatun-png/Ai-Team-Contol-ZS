import test from "node:test";
import assert from "node:assert/strict";
import { createSessionService } from "../backend/security/session-service.mjs";

function createStore() {
  const records = new Map();
  return {
    async putIfAbsent(key, value) {
      if (records.has(key)) return false;
      records.set(key, value);
      return true;
    },
    async get(key) { return records.get(key) ?? null; },
    async take(key) {
      const value = records.get(key) ?? null;
      records.delete(key);
      return value;
    },
    async takeIfOwner(key, ownerId) {
      const value = records.get(key) ?? null;
      if (!value || value.ownerId !== ownerId) return null;
      records.delete(key);
      return value;
    },
    size() { return records.size; }
  };
}

test("creates opaque sessions with HttpOnly cookie and session-bound CSRF token", async () => {
  const storage = createStore();
  const service = createSessionService({ storage, now: () => 1000 });
  const issued = await service.create("user-123");
  assert.match(issued.sessionId, /^[A-Za-z0-9_-]{43}$/);
  assert.match(issued.cookie, /HttpOnly/);
  assert.match(issued.cookie, /Secure/);
  assert.match(issued.cookie, /SameSite=Lax/);
  const session = await service.get({ sessionId: issued.sessionId });
  assert.equal(session.ownerId, "user-123");
  assert.equal(session.csrfToken, issued.csrfToken);
  assert.equal(await service.verifyCsrf({ sessionId: issued.sessionId, suppliedToken: issued.csrfToken }), true);
  assert.equal(storage.size(), 1);
});

test("expires and revokes sessions server-side", async () => {
  let now = 5000;
  const storage = createStore();
  const service = createSessionService({ storage, now: () => now, ttlSeconds: 60 });
  const issued = await service.create("user-abc");
  assert.equal(await service.revoke({ sessionId: issued.sessionId }), true);
  assert.equal(await service.get({ sessionId: issued.sessionId }), null);
  const second = await service.create("user-abc");
  now = second.expiresAt;
  assert.equal(await service.get({ sessionId: second.sessionId }), null);
  assert.equal(await service.verifyCsrf({ sessionId: second.sessionId, suppliedToken: second.csrfToken }), false);
});

test("rotates session identifiers and rejects owner mismatch", async () => {
  const storage = createStore();
  const service = createSessionService({ storage, now: () => 9000 });
  const oldSession = await service.create("owner-a");
  assert.equal(await service.rotate({ sessionId: oldSession.sessionId, ownerId: "owner-b" }), null);
  const rotated = await service.rotate({ sessionId: oldSession.sessionId, ownerId: "owner-a" });
  assert.ok(rotated);
  assert.notEqual(rotated.sessionId, oldSession.sessionId);
  assert.equal(await service.get({ sessionId: oldSession.sessionId }), null);
  assert.equal((await service.get({ sessionId: rotated.sessionId })).ownerId, "owner-a");
});

test("can rotate an anonymous session into a verified owner without reusing its identifier", async () => {
  const storage = createStore();
  const service = createSessionService({ storage, now: () => 11_000 });
  const anonymous = await service.create("anonymous:browser");
  const authenticated = await service.rotate({
    sessionId: anonymous.sessionId,
    ownerId: "anonymous:browser",
    newOwnerId: "github:12345"
  });
  assert.ok(authenticated);
  assert.equal(await service.get({ sessionId: anonymous.sessionId }), null);
  assert.equal((await service.get({ sessionId: authenticated.sessionId })).ownerId, "github:12345");
});

test("rejects session rotation when the current owner does not match", async () => {
  const storage = createStore();
  const service = createSessionService({ storage, now: () => 11_500 });
  const anonymous = await service.create("anonymous:browser");
  assert.equal(await service.rotate({
    sessionId: anonymous.sessionId,
    ownerId: "attacker",
    newOwnerId: "github:12345"
  }), null);
  assert.equal((await service.get({ sessionId: anonymous.sessionId })).ownerId, "anonymous:browser");
});

test("allows only one concurrent rotation of a session", async () => {
  const storage = createStore();
  const service = createSessionService({ storage, now: () => 12_000 });
  const original = await service.create("owner-race");
  const results = await Promise.all([
    service.rotate({ sessionId: original.sessionId, ownerId: "owner-race" }),
    service.rotate({ sessionId: original.sessionId, ownerId: "owner-race" })
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(await service.get({ sessionId: original.sessionId }), null);
});


test("rotates a session to a new authenticated owner after login", async () => {
  const storage = createStore();
  const service = createSessionService({ storage, now: () => 15_000 });
  const anonymous = await service.create("anonymous:challenge");
  const authenticated = await service.rotate({
    sessionId: anonymous.sessionId,
    ownerId: "anonymous:challenge",
    newOwnerId: "github:12345"
  });
  assert.ok(authenticated);
  assert.equal((await service.get({ sessionId: authenticated.sessionId })).ownerId, "github:12345");
  assert.equal(await service.get({ sessionId: anonymous.sessionId }), null);
});
\ntest("requires a durable-store contract and valid session settings", () => {
  assert.throws(() => createSessionService({ storage: {} }), /putIfAbsent/);
  assert.throws(() => createSessionService({ storage: createStore(), ttlSeconds: 0 }), /TTL/);
});
