import test from "node:test";
import assert from "node:assert/strict";
import { createVerifiedAuthContext } from "./verified-auth-context.mjs";

const claims = { issuer: "https://identity.example.test/", subject: "member-one" };

function setup({ allowed = true } = {}) {
  const calls = [];
  const userStore = {
    async resolveVerifiedIdentity(identity) {
      calls.push(identity);
      return "user-123";
    }
  };
  const identityPolicy = {
    isAllowed(identity) {
      return allowed && identity.issuer === claims.issuer && identity.subject === claims.subject;
    }
  };
  const authenticate = createVerifiedAuthContext({
    verifySession: async () => claims,
    userStore,
    identityPolicy
  });
  return { authenticate, calls };
}

test("allows an allowlisted verified identity and attaches only the resolved user ID", async () => {
  const { authenticate, calls } = setup();
  const request = {};
  assert.deepEqual(await authenticate(request), { userId: "user-123" });
  assert.deepEqual(calls, [claims]);
  assert.deepEqual(request.auth, { userId: "user-123" });
  assert.equal(Object.isFrozen(request.auth), true);
});

test("rejects an unlisted identity before the user store can create or resolve an account", async () => {
  const { authenticate, calls } = setup({ allowed: false });
  await assert.rejects(() => authenticate({}), { code: "unauthorized" });
  assert.equal(calls.length, 0);
});

test("fails closed when the private identity policy throws", async () => {
  const userStoreCalls = [];
  const authenticate = createVerifiedAuthContext({
    verifySession: async () => claims,
    userStore: { async resolveVerifiedIdentity(identity) { userStoreCalls.push(identity); return "user-123"; } },
    identityPolicy: { isAllowed() { throw new Error("policy unavailable"); } }
  });
  await assert.rejects(() => authenticate({}), { code: "unauthorized" });
  assert.equal(userStoreCalls.length, 0);
});
