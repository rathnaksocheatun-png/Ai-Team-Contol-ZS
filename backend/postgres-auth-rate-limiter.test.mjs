import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresAuthRateLimiter } from "./postgres-auth-rate-limiter.mjs";

const keyMaterial = "dedicated-staging-rate-limit-key-material";
function setup({ limit = 2, now = 1800000000123, resolveClientKey, query } = {}) {
  const rows = new Map();
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (query) return query(sql, params, rows);
      const [hash, action, windowStart, windowMs] = params;
      const id = [hash, action, windowStart].join("|");
      const count = (rows.get(id) ?? 0) + 1;
      rows.set(id, count);
      return { rows: [{ request_count: count }] };
    }
  };
  const allow = createPostgresAuthRateLimiter({
    pool,
    resolveClientKey: resolveClientKey ?? (async () => "trusted-peer-192.0.2.10"),
    keyMaterial,
    limits: { login: { limit, windowMs: 60_000 } },
    now: () => now
  });
  return { allow, rows, calls };
}

test("enforces a shared fixed-window limit using an atomic PostgreSQL upsert", async () => {
  const { allow, calls } = setup({ limit: 2 });
  assert.equal(await allow({ request: {}, action: "login" }), true);
  assert.equal(await allow({ request: {}, action: "login" }), true);
  assert.equal(await allow({ request: {}, action: "login" }), false);
  assert.equal(calls.length, 3);
  assert.match(calls[0].sql, /ON CONFLICT \(client_key_sha256, action, window_started_at\)/);
  assert.match(calls[0].sql, /request_count = auth_rate_limit_windows\.request_count \+ 1/);
  assert.match(calls[0].sql, /LIMIT 100/);
});

test("isolates rate-limit buckets by action and trusted client identity", async () => {
  const { allow } = setup({ limit: 1 });
  assert.equal(await allow({ request: {}, action: "login" }), true);
  assert.equal(await allow({ request: {}, action: "login" }), false);
  assert.equal(await allow({ request: {}, action: "callback" }), true);
});

test("persists only a keyed digest and never stores the supplied client identifier", async () => {
  const { allow, calls } = setup();
  const identity = "trusted-peer-198.51.100.44";
  const result = await allow({ request: {}, action: "login" });
  assert.equal(result, true);
  const [digest, action] = calls[0].params;
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(action, "login");
  assert.equal(calls[0].params.includes(identity), false);
  assert.equal(calls[0].params.includes("192.0.2.10"), false);
});

test("fails closed when trusted identity resolution is unavailable or invalid", async () => {
  const cases = [
    async () => { throw new Error("proxy identity unavailable"); },
    async () => null,
    async () => "",
    async () => "x".repeat(513)
  ];
  for (const resolveClientKey of cases) {
    const { allow, calls } = setup({ resolveClientKey });
    assert.equal(await allow({ request: {}, action: "login" }), false);
    assert.equal(calls.length, 0);
  }
});

test("fails closed on PostgreSQL errors and malformed database results", async () => {
  const failed = setup({ query: async () => { throw new Error("database unavailable"); } });
  assert.equal(await failed.allow({ request: {}, action: "login" }), false);
  const malformed = setup({ query: async () => ({ rows: [{ request_count: "not-a-number" }] }) });
  assert.equal(await malformed.allow({ request: {}, action: "login" }), false);
});

test("rejects malformed policies and invalid action names", async () => {
  assert.throws(() => createPostgresAuthRateLimiter({
    pool: { query: async () => ({ rows: [] }) },
    resolveClientKey: async () => "peer",
    keyMaterial,
    limits: { login: { limit: 0, windowMs: 60_000 } }
  }), /rate-limit policy is invalid/);
  const { allow, calls } = setup();
  assert.equal(await allow({ request: {}, action: "../login" }), false);
  assert.equal(calls.length, 0);
});

test("fails closed when the clock is invalid", async () => {
  const { allow, calls } = setup({ now: Number.NaN });
  assert.equal(await allow({ request: {}, action: "login" }), false);
  assert.equal(calls.length, 0);
});

test("supports a configurable default policy for non-specialized actions", async () => {
  const rows = new Map();
  const limiter = createPostgresAuthRateLimiter({
    pool: {
      async query(_sql, params) {
        const id = params.slice(0, 3).join("|");
        const count = (rows.get(id) ?? 0) + 1;
        rows.set(id, count);
        return { rows: [{ request_count: count }] };
      }
    },
    resolveClientKey: async () => "trusted-peer",
    keyMaterial,
    limits: { default: { limit: 1, windowMs: 60_000 } },
    now: () => 1800000000123
  });
  assert.equal(await limiter({ request: {}, action: "custom-action" }), true);
  assert.equal(await limiter({ request: {}, action: "custom-action" }), false);
});
