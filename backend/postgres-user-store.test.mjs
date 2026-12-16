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

test("private allowlist rejects unknown subjects before creating or resolving a user", async () => {
  let lookups = 0;
  const middleware = createVerifiedAuthContext({
    verifySession: async () => ({ issuer: "https://id.example", subject: "outsider" }),
    identityPolicy: { isAllowed: ({ issuer, subject }) => issuer === "https://id.example" && ["admin", "member-one", "member-two"].includes(subject) },
    userStore: { async resolveVerifiedIdentity() { lookups++; return "user"; } }
  });
  await assert.rejects(() => middleware({}), error => error.code === "unauthorized");
  assert.equal(lookups, 0);
});

test("private allowlist permits only configured admin and two member identities", async () => {
  const seen = [];
  const middleware = createVerifiedAuthContext({
    verifySession: async request => ({ issuer: "https://id.example", subject: request.subject }),
    identityPolicy: { isAllowed: ({ issuer, subject }) => issuer === "https://id.example" && ["admin", "member-one", "member-two"].includes(subject) },
    userStore: { async resolveVerifiedIdentity({ subject }) { seen.push(subject); return "user-" + subject; } }
  });
  for (const subject of ["admin", "member-one", "member-two"]) assert.equal((await middleware({ subject })).userId, "user-" + subject);
  assert.deepEqual(seen, ["admin", "member-one", "member-two"]);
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

test("rejects missing or malformed verified identity claims before user lookup", async () => {
  let lookups = 0;
  const middleware = createVerifiedAuthContext({
    verifySession: async request => request.claims,
    userStore: { async resolveVerifiedIdentity() { lookups++; return "user"; } }
  });
  for (const claims of [null, {}, { issuer: "https://id.example" },
    { issuer: "https://id.example", subject: " " },
    { issuer: "x".repeat(513), subject: "sub" },
    { issuer: "https://id.example", subject: "s".repeat(256) }]) {
    await assert.rejects(() => middleware({ claims }), error => error.code === "unauthorized");
  }
  assert.equal(lookups, 0);
});

test("rejects invalid user-store identity results and never trusts caller-supplied identity", async () => {
  const middleware = createVerifiedAuthContext({
    verifySession: async () => ({ issuer: "https://id.example", subject: "verified-subject" }),
    userStore: { async resolveVerifiedIdentity() { return ""; } }
  });
  const request = { auth: { userId: "attacker" }, body: { userId: "attacker" } };
  await assert.rejects(() => middleware(request), error => error.code === "unauthorized");
  assert.equal(request.auth.userId, "attacker");
});

test("rejects missing or malformed PostgreSQL user UUID results", async () => {
  for (const id of [undefined, null, "", " ", "user-123", "11111111-1111-4111-8111-11111111111", "g1111111-1111-4111-8111-111111111111"]) {
    const store = new PostgresUserStore({
      pool: { async query() { return { rows: [{ id }] }; } }
    });
    await assert.rejects(
      () => store.resolveVerifiedIdentity({ issuer: "https://identity.example/", subject: "sub-123" }),
      /Unable to resolve authenticated user/
    );
  }
});

test("accepts canonical PostgreSQL UUID identity results", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const store = new PostgresUserStore({
    pool: { async query() { return { rows: [{ id }] }; } }
  });
  assert.equal(await store.resolveVerifiedIdentity({
    issuer: "https://identity.example/", subject: "sub-123"
  }), id);
});
