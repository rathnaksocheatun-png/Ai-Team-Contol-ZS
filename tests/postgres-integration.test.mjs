import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createConfiguredPostgresPool, ensurePostgresSchema } from "../backend/storage/postgres.mjs";
import { createPostgresTaskStore } from "../backend/storage/postgres-task-store.mjs";
import { createPostgresPlanningQueue } from "../backend/storage/postgres-planning-queue.mjs";

const connectionString = process.env.AITCC_TEST_DATABASE_URL;

test("real PostgreSQL enforces owner-scoped task lifecycle and audit integrity", {
  skip: !connectionString
}, async () => {
  const pool = await createConfiguredPostgresPool({ connectionString });
  const ownerId = "integration:" + randomUUID();
  const otherOwnerId = "integration:" + randomUUID();
  const taskIdempotencyKey = randomUUID();
  const store = createPostgresTaskStore({ pool });
  const globalOwner = "integration-global:" + randomUUID();
  const concurrentGlobalOwner = "integration-global-race:" + randomUUID();

  try {
    await ensurePostgresSchema(pool);
    const created = await store.create({
      ownerId,
      githubAccountId: "123456",
      githubLogin: "integration-user",
      repository: "integration/example",
      description: "Verify PostgreSQL task lifecycle and owner isolation.",
      idempotencyKey: taskIdempotencyKey
    });
    assert.equal(created.status, "queued");
    assert.equal(await store.get(otherOwnerId, created.id), null);

    const planning = await store.transition({
      ownerId,
      taskId: created.id,
      nextStatus: "planning"
    });
    assert.equal(planning.status, "planning");

    const awaiting = await store.setPlanForApproval({
      ownerId,
      taskId: created.id,
      plan: { summary: "Integration test plan", steps: ["inspect", "verify"] }
    });
    assert.equal(awaiting.status, "awaiting_approval");
    assert.match(awaiting.approvalDigest, /^[a-f0-9]{64}$/);

    const approved = await store.approve({
      ownerId,
      taskId: created.id,
      taskVersion: awaiting.taskVersion,
      suppliedDigest: awaiting.approvalDigest
    });
    assert.equal(approved.status, "approved");

    const cancelled = await store.cancel({ ownerId, taskId: created.id });
    assert.equal(cancelled.status, "cancelled");

    const queue = createPostgresPlanningQueue({ pool, leaseMs: 30_000, maxAttempts: 3 });
    const queuedForPlanning = await store.create({
      ownerId,
      githubAccountId: "123456",
      githubLogin: "integration-user",
      repository: "integration/planner",
      description: "Verify durable planner lease recovery.",
      idempotencyKey: randomUUID()
    });
    const claim = await queue.claimNext({ workerId: randomUUID() });
    assert.equal(claim.id, queuedForPlanning.id);
    assert.equal(claim.status, "planning");
    assert.equal(claim.planningAttempts, 1);
    const planned = await queue.savePlan({
      ownerId,
      taskId: claim.id,
      leaseToken: claim.leaseToken,
      plan: { summary: "Prepared for review", steps: ["analyze", "propose"] }
    });
    assert.equal(planned.status, "awaiting_approval");
    assert.match(planned.approvalDigest, /^[a-f0-9]{64}$/);
    assert.equal(await queue.savePlan({
      ownerId,
      taskId: claim.id,
      leaseToken: claim.leaseToken,
      plan: { summary: "Stale worker", steps: [] }
    }), null);

    const usage = (await import("../backend/storage/postgres-usage-store.mjs")).createPostgresUsageStore({ pool });
    const reservationId = randomUUID();
    const reservation = await usage.reserve({
      ownerId, providerId: "openai", periodStart: "2026-12-01",
      budgetMicros: 1_000_000, amountMicros: 250_000, reservationId
    });
    assert.equal(reservation.status, "reserved");
    assert.equal((await usage.summary({ ownerId, providerId: "openai", periodStart: "2026-12-01" })).reservedMicros, 250_000);
    await assert.rejects(usage.settle({ reservationId, actualMicros: 250_001 }), /cannot exceed the reserved cost ceiling/);
    assert.equal(await usage.reserve({
      ownerId, providerId: "openai", periodStart: "2026-12-01",
      budgetMicros: 1_000_000, amountMicros: 900_000, reservationId: randomUUID()
    }), null);
    assert.equal((await usage.settle({ reservationId, actualMicros: 180_000 })).status, "settled");
    assert.equal((await usage.summary({ ownerId, providerId: "openai", periodStart: "2026-12-01" })).spentMicros, 180_000);

    // Two simultaneous reservations must serialize on the owner/provider budget
    // row so a per-provider concurrency ceiling cannot be exceeded.
    const concurrentReservations = await Promise.all([
      usage.reserve({
        ownerId, providerId: "anthropic", periodStart: "2026-12-01",
        budgetMicros: 1_000_000, amountMicros: 100_000,
        reservationId: randomUUID(), maxConcurrent: 1
      }),
      usage.reserve({
        ownerId, providerId: "anthropic", periodStart: "2026-12-01",
        budgetMicros: 1_000_000, amountMicros: 100_000,
        reservationId: randomUUID(), maxConcurrent: 1
      })
    ]);
    assert.equal(concurrentReservations.filter(Boolean).length, 1);
    assert.equal(concurrentReservations.filter(value => value === null).length, 1);
    assert.equal(
      (await usage.summary({ ownerId, providerId: "anthropic", periodStart: "2026-12-01" })).reservedMicros,
      100_000
    );

    // The monthly cap is shared across providers and cannot be multiplied by fallback.
    const sharedCap = 500_000;
    const firstGlobal = await usage.reserve({
      ownerId: globalOwner, providerId: "openai", periodStart: "2026-12-01",
      budgetMicros: sharedCap, amountMicros: 300_000, reservationId: randomUUID()
    });
    assert.equal(firstGlobal.status, "reserved");
    assert.equal(await usage.reserve({
      ownerId: globalOwner, providerId: "anthropic", periodStart: "2026-12-01",
      budgetMicros: sharedCap, amountMicros: 250_000, reservationId: randomUUID()
    }), null);
    await usage.settle({ reservationId: firstGlobal.reservationId, actualMicros: 200_000 });
    const thirdGlobal = await usage.reserve({
      ownerId: globalOwner, providerId: "google", periodStart: "2026-12-01",
      budgetMicros: sharedCap, amountMicros: 300_000, reservationId: randomUUID()
    });
    assert.equal(thirdGlobal.status, "reserved");
    await usage.release({ reservationId: thirdGlobal.reservationId });
    const aggregate = await pool.query(
      "SELECT budget_micros,reserved_micros,spent_micros FROM aitcc_ai_usage_owner_budgets WHERE owner_id=$1 AND period_start=$2",
      [globalOwner, "2026-12-01"]
    );
    assert.deepEqual(
      Object.fromEntries(Object.entries(aggregate.rows[0]).map(([key,value]) => [key, Number(value)])),
      { budget_micros: sharedCap, reserved_micros: 0, spent_micros: 200_000 }
    );

    // Simultaneous reservations from different providers must serialize on the
    // same owner/month row; neither provider may independently consume the cap.
    const simultaneous = await Promise.all([
      usage.reserve({
        ownerId: concurrentGlobalOwner, providerId: "openai", periodStart: "2026-12-01",
        budgetMicros: sharedCap, amountMicros: 300_000, reservationId: randomUUID()
      }),
      usage.reserve({
        ownerId: concurrentGlobalOwner, providerId: "anthropic", periodStart: "2026-12-01",
        budgetMicros: sharedCap, amountMicros: 300_000, reservationId: randomUUID()
      })
    ]);
    assert.equal(simultaneous.filter(Boolean).length, 1);
    assert.equal(simultaneous.filter(value => value === null).length, 1);
    const concurrentAggregate = await pool.query(
      "SELECT budget_micros,reserved_micros,spent_micros FROM aitcc_ai_usage_owner_budgets WHERE owner_id=$1 AND period_start=$2",
      [concurrentGlobalOwner, "2026-12-01"]
    );
    assert.deepEqual(
      Object.fromEntries(Object.entries(concurrentAggregate.rows[0]).map(([key,value]) => [key, Number(value)])),
      { budget_micros: sharedCap, reserved_micros: 300_000, spent_micros: 0 }
    );

    const auditCount = await pool.query(
      "SELECT count(*)::integer AS count FROM aitcc_task_audit_events WHERE owner_id = $1 AND task_id = $2",
      [ownerId, created.id]
    );
    assert.equal(auditCount.rows[0].count, 5);

    await assert.rejects(
      pool.query(
        "INSERT INTO aitcc_task_audit_events (event_id, owner_id, task_id, event_type) VALUES ($1, $2, $3, $4)",
        [randomUUID(), otherOwnerId, created.id, "integration.invalid_owner"]
      ),
      error => error.code === "23503"
    );
  } finally {
    await pool.query("DELETE FROM aitcc_ai_usage_reservations WHERE owner_id IN ($1,$2,$3)", [ownerId, globalOwner, concurrentGlobalOwner]).catch(() => {});
    await pool.query("DELETE FROM aitcc_ai_usage_owner_budgets WHERE owner_id IN ($1,$2,$3)", [ownerId, globalOwner, concurrentGlobalOwner]).catch(() => {});
    await pool.query("DELETE FROM aitcc_ai_usage_budgets WHERE owner_id IN ($1,$2)", [ownerId, globalOwner]).catch(() => {});
    await pool.query("DELETE FROM aitcc_tasks WHERE owner_id = $1", [ownerId]).catch(() => {});
    await pool.end();
  }
});
