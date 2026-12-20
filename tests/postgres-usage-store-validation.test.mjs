import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresUsageStore } from "../backend/storage/postgres-usage-store.mjs";

test("usage store rejects invalid calendar dates and malformed owner scopes before database access", async () => {
  let connections = 0;
  let queries = 0;
  const pool = {
    async connect() { connections += 1; throw new Error("database should not be reached"); },
    async query() { queries += 1; throw new Error("database should not be reached"); }
  };
  const store = createPostgresUsageStore({ pool });
  const base = {
    ownerId: "github:123",
    providerId: "openai",
    periodStart: "2026-12-01",
    budgetMicros: 1_000_000,
    amountMicros: 100_000,
    reservationId: "123e4567-e89b-42d3-a456-426614174000"
  };

  await assert.rejects(store.reserve({ ...base, periodStart: "2026-02-31" }), /valid ISO calendar date/);
  await assert.rejects(store.reserve({ ...base, periodStart: "2026-13-01" }), /valid ISO calendar date/);
  await assert.rejects(store.reserve({ ...base, ownerId: " " }), /ownerId is required/);
  await assert.rejects(store.summary({ ownerId: "", providerId: "openai", periodStart: "2026-12-01" }), /ownerId is required/);
  await assert.rejects(store.summary({ ownerId: "github:123", providerId: "unknown", periodStart: "2026-12-01" }), /Unsupported provider/);
  assert.equal(connections, 0);
  assert.equal(queries, 0);
});
