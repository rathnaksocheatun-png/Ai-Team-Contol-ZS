import test from "node:test";
import assert from "node:assert/strict";
import { PostgresUserStore } from "./postgres-user-store.mjs";
import { createVerifiedAuthContext } from "./verified-auth-context.mjs";

test("maps verified issuer and subject to a stable app user id", async () => {
  const calls = [];
  const pool = { async query(sql, values) {
    calls.push({ sql, values });
    return { rows: [{ id: "11111111-1111-4111-8111-111111111111" }] };
  }};
  const store = new PostgresUserStore({ pool, makeId: () => "22222222-2222-4222-8222-222222222222" });
  const id = await store.resolveVerifiedIdentity({ issuer: "https://identity.example/", subject: "sub-123" });
  assert.equal(id, "11111111-1111-4111-8111-111111111111");
  assert.equal(calls[0].values[1], "https://identity.example/|sub-123");
  assert.match(calls[0].sql, /ON CONFLICT \(auth_subject\)/);
});

test("rejects non-HTTPS or malformed identity claims", async () => {
  const store = new PostgresUserStore({ pool: { query: async () => ({ rows: [] }) } });
  await assert.rejects(() => store.resolveVerifiedIdentity({ issuer: "http://evil.example", subject: "x" }), /HTTPS/);
  await assert.rejects(() => store.resolveVerifiedIdentity({ issuer: "https://id.example", subject: "" }), /subject/);
});

test("auth context trusts only claims returned by injected verifier", async () => {
  const seen = [];
  const middleware = createVerifiedAuthContext({
    verifySession: async request => request.sessionIsValid ? { issuer: "https://id.example", subject: "user-1" } : null,
    userStore: { async resolveVerifiedIdentity(claims) { seen.push(claims); return "11111111-1111-4111-8111-111111111111"; } }
  });
  const request = { sessionIsValid: true, body: { userId: "attacker" }, headers: { "x-user-id": "attacker" } };
  const auth = await middleware(request);
  assert.equal(auth.userId, "11111111-1111-4111-8111-111111111111");
  assert.equal(request.auth.userId, auth.userId);
  assert.equal(seen[0].subject, "user-1");
  await assert.rejects(() => middleware({ sessionIsValid: false }), /Authentication required/);
});
