import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../backend/server.mjs";
import { decryptProviderSecret } from "../backend/security/provider-secret-envelope.mjs";

const SESSION_ID = "B".repeat(43);
const COOKIE = "__Host-aitcc_session=" + SESSION_ID;
const CSRF = "C".repeat(43);
const KEY = Buffer.alloc(32, 9);

async function withServer(t, ownerId = "github:12345", sharedRecords = new Map()) {
  const records = sharedRecords;
  const calls = { providerCalls: 0 };
  const sessionService = {
    async get({ sessionId }) {
      return sessionId === SESSION_ID ? { ownerId, csrfToken: CSRF } : null;
    },
    async verifyCsrf({ sessionId, suppliedToken }) {
      return sessionId === SESSION_ID && suppliedToken === CSRF;
    }
  };
  const credentialStore = {
    async upsert(record) { records.set(record.ownerId + ":" + record.providerId, record.envelope); },
    async get(ownerId, providerId) { return records.get(ownerId + ":" + providerId) ?? null; },
    async list(ownerId) {
      return [...records.keys()].filter(key => key.startsWith(ownerId + ":"))
        .map(key => ({ provider_id: key.slice(ownerId.length + 1), credential_id: "default" }));
    },
    async remove(ownerId, providerId) { return records.delete(ownerId + ":" + providerId); }
  };
  const server = createServer({
    sessionService,
    credentialStore,
    encryptionKey: KEY,
    providerCall: async () => { calls.providerCalls += 1; throw new Error("must not execute"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { base: "http://127.0.0.1:" + server.address().port, records, calls };
}

test("stores provider API keys encrypted and never returns the secret", async t => {
  const { base, records } = await withServer(t);
  const secret = "provider-test-secret-value-123";
  const response = await fetch(base + "/api/providers/openai/credential", {
    method: "POST",
    headers: {
      cookie: COOKIE,
      "x-csrf-token": CSRF,
      "content-type": "application/json"
    },
    body: JSON.stringify({ apiKey: secret })
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.saved, true);
  assert.equal(body.providerId, "openai");
  assert.equal(JSON.stringify(body).includes(secret), false);
  assert.equal(records.size, 1);
  const envelope = records.get("github:12345:openai");
  assert.notEqual(envelope.ciphertext, Buffer.from(secret).toString("base64url"));
  assert.equal(decryptProviderSecret({
    envelope,
    key: KEY,
    ownerId: "github:12345",
    providerId: "openai",
    credentialId: "default"
  }), secret);
});

test("provider status reports saved keys but keeps chat disabled", async t => {
  const { base } = await withServer(t);
  const save = await fetch(base + "/api/providers/google/credential", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "google-test-key-123" })
  });
  assert.equal(save.status, 200);
  const response = await fetch(base + "/api/providers", { headers: { cookie: COOKIE } });
  const body = await response.json();
  const google = body.providers.find(provider => provider.id === "google");
  assert.equal(google.connected, true);
  assert.equal(google.chatEnabled, false);
  assert.match(body.message, /cost.*audit controls/);
});

test("rejects provider credential writes from anonymous sessions", async t => {
  const { base, records } = await withServer(t, "anonymous:browser");
  const response = await fetch(base + "/api/providers/openai/credential", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "test-key-123456" })
  });
  assert.equal(response.status, 403);
  assert.equal(records.size, 0);
});

test("requires CSRF and allows an owner to delete their stored credential", async t => {
  const { base, records } = await withServer(t);
  const save = await fetch(base + "/api/providers/anthropic/credential", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "anthropic-test-key-123" })
  });
  assert.equal(save.status, 200);
  const denied = await fetch(base + "/api/providers/anthropic/credential", {
    method: "DELETE",
    headers: { cookie: COOKIE, "x-csrf-token": "wrong" }
  });
  assert.equal(denied.status, 403);
  const removed = await fetch(base + "/api/providers/anthropic/credential", {
    method: "DELETE",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF }
  });
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).removed, true);
  assert.equal(records.size, 0);
});

test("provider chat remains disabled and never invokes the provider adapter", async t => {
  const { base, calls } = await withServer(t);
  const response = await fetch(base + "/api/providers/openai/chat", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ model: "gpt-test", prompt: "Review this task" })
  });
  assert.equal(response.status, 503);
  assert.equal(calls.providerCalls, 0);
});

test("provider credentials are isolated between signed-in owners", async t => {
  const sharedRecords = new Map();
  const ownerA = await withServer(t, "github:owner-a", sharedRecords);
  const ownerB = await withServer(t, "github:owner-b", sharedRecords);

  const saved = await fetch(ownerA.base + "/api/providers/openai/credential", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "owner-a-private-test-key" })
  });
  assert.equal(saved.status, 200);

  const ownerBStatus = await fetch(ownerB.base + "/api/providers", { headers: { cookie: COOKIE } });
  const ownerBBody = await ownerBStatus.json();
  const openaiForB = ownerBBody.providers.find(provider => provider.id === "openai");
  assert.equal(openaiForB.connected, false);

  const ownerBDelete = await fetch(ownerB.base + "/api/providers/openai/credential", {
    method: "DELETE",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF }
  });
  assert.equal(ownerBDelete.status, 200);
  assert.equal((await ownerBDelete.json()).removed, false);

  const ownerAStatus = await fetch(ownerA.base + "/api/providers", { headers: { cookie: COOKIE } });
  const ownerABody = await ownerAStatus.json();
  assert.equal(ownerABody.providers.find(provider => provider.id === "openai").connected, true);
  assert.equal(sharedRecords.size, 1);
});

test("rejects malformed provider API keys without echoing them", async t => {
  const { base, records } = await withServer(t);
  for (const badKey of ["short", "has space secret value", "has\nnewline-secret"]) {
    const response = await fetch(base + "/api/providers/openai/credential", {
      method: "POST",
      headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
      body: JSON.stringify({ apiKey: badKey })
    });
    assert.equal(response.status, 400);
    const text = await response.text();
    assert.equal(text.includes(badKey), false);
  }
  assert.equal(records.size, 0);
});
