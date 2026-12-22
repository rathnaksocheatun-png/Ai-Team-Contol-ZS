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

test("usage reservations enforce a per-owner provider concurrency ceiling under the budget-row lock", async () => {
  const statements = [];
  const pool = {
    async connect() {
      return {
        async query(sql, values = []) {
          statements.push({ sql, values });
          if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
          if (sql.startsWith("SELECT * FROM aitcc_ai_usage_owner_budgets")) {
            return { rows: [{ budget_micros: "1000000", reserved_micros: "100000", spent_micros: "0" }] };
          }
          if (sql.startsWith("SELECT * FROM aitcc_ai_usage_budgets")) {
            return { rows: [{ budget_micros: "1000000", reserved_micros: "100000", spent_micros: "0" }] };
          }
          if (sql.startsWith("SELECT * FROM aitcc_ai_usage_reservations")) return { rows: [] };
          if (sql.startsWith("SELECT COUNT(*)::int AS active_count")) {
            assert.deepEqual(values, ["github:owner-a", "openai", "2026-12-01"]);
            return { rows: [{ active_count: 1 }] };
          }
          return { rows: [], rowCount: 1 };
        },
        release() {}
      };
    }
  };
  const store = createPostgresUsageStore({ pool });
  const result = await store.reserve({
    ownerId: "github:owner-a", providerId: "openai", periodStart: "2026-12-01",
    budgetMicros: 1_000_000, amountMicros: 100_000,
    reservationId: "123e4567-e89b-42d3-a456-426614174000", maxConcurrent: 1
  });
  assert.equal(result, null);
  const activeQuery = statements.find(item => item.sql.startsWith("SELECT COUNT(*)::int AS active_count"));
  assert.deepEqual(activeQuery.values, ["github:owner-a", "openai", "2026-12-01"]);
  assert.equal(statements.some(item => item.sql.startsWith("INSERT INTO aitcc_ai_usage_reservations")), false);
});

test("usage reservation concurrency ceiling is validated before database access", async () => {
  let connections = 0;
  const store = createPostgresUsageStore({ pool: { async connect() { connections++; throw new Error("unexpected"); } } });
  await assert.rejects(store.reserve({
    ownerId: "github:owner-a", providerId: "openai", periodStart: "2026-12-01",
    budgetMicros: 1_000_000, amountMicros: 100_000, maxConcurrent: 0
  }), /maxConcurrent must be an integer/);
  assert.equal(connections, 0);
});
