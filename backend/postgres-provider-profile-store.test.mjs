import test from "node:test";
import assert from "node:assert/strict";
import { PostgresProviderProfileStore } from "./postgres-provider-profile-store.mjs";

const user = "11111111-1111-4111-8111-111111111111";
const other = "33333333-3333-4333-8333-333333333333";
const id = "22222222-2222-4222-8222-222222222222";
const secretRef = "44444444-4444-4444-8444-444444444444";
const row = { id, provider_id: "openai", model_id: "model-x", secret_ref: secretRef, billing_mode: "unknown",
  status: "configured_unverified", enabled: true,
  created_at: new Date("2026-01-01T00:00:00Z"), updated_at: new Date("2026-01-02T00:00:00Z") };

test("queries are owner-scoped and return profile metadata", async () => {
  const calls = [];
  const pool = { async query(sql, values) {
    calls.push({ sql, values });
    if (sql.includes("SELECT")) return { rows: [row] };
    return { rows: [{ id }] };
  }};
  const store = new PostgresProviderProfileStore({ pool });
  const found = await store.get(user, id);
  assert.equal(found.providerId, "openai");
  assert.equal(found.secretRef, secretRef);
  assert.deepEqual(calls[0].values, [user, id]);
  assert.match(calls[0].sql, /WHERE user_id=\$1 AND id=\$2/);
  await store.delete(user, id);
  assert.deepEqual(calls[1].values, [user, id]);
});

test("rejects invalid owner ids before database access", async () => {
  let called = false;
  const store = new PostgresProviderProfileStore({ pool: { async query() { called = true; return { rows: [] }; } } });
  await assert.rejects(() => store.list("not-a-uuid"), /UUID/);
  assert.equal(called, false);
});

test("does not allow an existing profile id to be reassigned to another owner", async () => {
  const pool = { async query(sql, values) {
    assert.match(sql, /WHERE provider_profiles.user_id=EXCLUDED.user_id/);
    assert.equal(values[1], other);
    return { rows: [] };
  }};
  const store = new PostgresProviderProfileStore({ pool });
  await assert.rejects(() => store.save(other, {
    id, providerId: "openai", model: "model-x", secretRef, billingMode: "unknown",
    status: "configured_unverified", enabled: true,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  }), /ownership conflict/);
});

test("persists Grok profiles and billing mode metadata", async () => {
  let call;
  const store = new PostgresProviderProfileStore({ pool: { async query(sql, values) { call = { sql, values }; return { rows: [{ id }] }; } } });
  await store.save(user, { id, providerId: "xai", model: "grok-test", secretRef: "vault-ref", billingMode: "free_tier", status: "configured_unverified", enabled: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  assert.match(call.sql, /billing_mode/);
  assert.equal(call.values[2], "xai");
  assert.equal(call.values[5], "free_tier");
});

test("lists profiles only for the requested owner and includes the stored billing mode", async () => {
  let call;
  const store = new PostgresProviderProfileStore({ pool: { async query(sql, values) {
    call = { sql, values };
    return { rows: [{ ...row, billing_mode: "free_tier" }] };
  } } });
  const profiles = await store.list(user);
  assert.deepEqual(call.values, [user]);
  assert.match(call.sql, /WHERE user_id=\$1/);
  assert.match(call.sql, /billing_mode/);
  assert.equal(profiles[0].billingMode, "free_tier");
  assert.equal(profiles[0].secretRef, secretRef);
});

test("rejects non-UUID secret references before database access", async () => {
  let called = false;
  const store = new PostgresProviderProfileStore({ pool: { async query() { called = true; return { rows: [] }; } } });
  await assert.rejects(() => store.save(user, {
    id, providerId: "openai", model: "model-x", secretRef: "not-a-uuid",
    billingMode: "unknown", status: "configured_unverified", enabled: true,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  }), /secretRef must be a UUID/);
  assert.equal(called, false);
});
