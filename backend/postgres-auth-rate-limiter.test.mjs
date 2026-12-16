import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createPostgresAuthRateLimiter } from "./postgres-auth-rate-limiter.mjs";

function poolReturning(attempts) {
  const calls = [];
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values });
      return { rows: [{ attempt_count: attempts }] };
    }
  };
}

test("persistent limiter atomically increments a fixed-window database bucket", async () => {
  const pool = poolReturning(1);
  const limiter = createPostgresAuthRateLimiter({
    pool, keyResolver: async () => "trusted-client-key",
    now: () => 1_700_000_000_000, windowMs: 60_000, maxAttempts: 3
  });
  assert.equal(await limiter({ request: {}, action: "login" }), true);
  assert.equal(pool.calls.length, 1);
  assert.match(pool.calls[0].sql, /INSERT INTO auth_rate_limit_buckets/);
  assert.match(pool.calls[0].sql, /ON CONFLICT \(bucket_hash, action\) DO UPDATE/);
  assert.deepEqual(pool.calls[0].values.slice(1), ["login", 1_700_000_000_000, 1_700_000_120_000, 60_000]);
  const expectedHash = createHash("sha256").update("login|trusted-client-key").digest("hex");
  assert.equal(pool.calls[0].values[0], expectedHash);
});

test("limiter rejects attempts after the configured maximum", async () => {
  const limiter = createPostgresAuthRateLimiter({
    pool: poolReturning(4), keyResolver: async () => "client",
    maxAttempts: 3
  });
  assert.equal(await limiter({ request: {}, action: "login" }), false);
});

test("limiter fails closed for unsupported actions and untrusted keys", async () => {
  const pool = poolReturning(1);
  const limiter = createPostgresAuthRateLimiter({
    pool, keyResolver: async () => "client"
  });
  assert.equal(await limiter({ request: {}, action: "logout" }), false);
  assert.equal(await limiter({ request: {}, action: "callback" }), true);
  const badKeyLimiter = createPostgresAuthRateLimiter({
    pool, keyResolver: async () => "bad\nkey"
  });
  assert.equal(await badKeyLimiter({ request: {}, action: "login" }), false);
  assert.equal(pool.calls.length, 1);
});

test("limiter fails closed when key resolution or PostgreSQL fails", async () => {
  const keyFailure = createPostgresAuthRateLimiter({
    pool: poolReturning(1), keyResolver: async () => { throw new Error("no key"); }
  });
  assert.equal(await keyFailure({ request: {}, action: "login" }), false);
  const dbFailure = createPostgresAuthRateLimiter({
    pool: { query: async () => { throw new Error("db unavailable"); } },
    keyResolver: async () => "client"
  });
  assert.equal(await dbFailure({ request: {}, action: "login" }), false);
});

test("limiter validates configuration bounds", () => {
  assert.throws(() => createPostgresAuthRateLimiter({
    pool: poolReturning(1), keyResolver: async () => "client", maxAttempts: 0
  }), /maxAttempts/);
  assert.throws(() => createPostgresAuthRateLimiter({
    pool: poolReturning(1), keyResolver: async () => "client", windowMs: 10
  }), /windowMs/);
});
