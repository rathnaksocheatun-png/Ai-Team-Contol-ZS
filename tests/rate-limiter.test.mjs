import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "../backend/security/rate-limiter.mjs";

test("hashes owner/action scope before passing it to shared storage", async () => {
  let received;
  const limiter = createRateLimiter({
    storage: { async consume(...args) { received = args; return { allowed: true, remaining: 3 }; } }
  });
  const result = await limiter.consume({ key: "task-create:owner-123", limit: 5, windowMs: 60_000 });
  assert.equal(result.allowed, true);
  assert.equal(result.remaining, 3);
  assert.match(received[0], /^[a-f0-9]{64}$/);
  assert.notEqual(received[0], "task-create:owner-123");
  assert.equal(received[1], 5);
  assert.equal(received[2], 60_000);
});

test("rejects invalid policy and storage results", async () => {
  const limiter = createRateLimiter({ storage: { async consume() { return {}; } } });
  await assert.rejects(limiter.consume({ key: "x", limit: 0, windowMs: 60_000 }), /positive integer/);
  await assert.rejects(limiter.consume({ key: "x", limit: 1, windowMs: 500 }), /window/);
  await assert.rejects(limiter.consume({ key: "x", limit: 1, windowMs: 60_000 }), /invalid result/);
});

test("returns a bounded retry delay when the shared store denies a request", async () => {
  const limiter = createRateLimiter({
    storage: { async consume() { return { allowed: false, remaining: 0, retryAfterMs: -20 }; } }
  });
  const result = await limiter.consume({ key: "owner", limit: 1, windowMs: 60_000 });
  assert.equal(result.allowed, false);
  assert.equal(result.remaining, 0);
  assert.equal(result.retryAfterMs, 0);
});
