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

    // Releasing a reservation returns the reserved amount without recording spend.
    const releaseReservationId = randomUUID();
    const releaseReservation = await usage.reserve({
      ownerId, providerId: "openai", periodStart: "2026-12-01",
      budgetMicros: 1_000_000, amountMicros: 100_000,
      reservationId: releaseReservationId
    });
    assert.equal(releaseReservation.status, "reserved");
    assert.equal(await usage.release({ reservationId: releaseReservationId }), true);
    assert.equal(await usage.release({ reservationId: releaseReservationId }), true);
    assert.equal((await usage.summary({
      ownerId, providerId: "openai", periodStart: "2026-12-01"
    })).reservedMicros, 0);
    assert.equal((await usage.summary({
      ownerId, providerId: "openai", periodStart: "2026-12-01"
    })).spentMicros, 180_000);
    await assert.rejects(
      usage.settle({ reservationId: releaseReservationId, actualMicros: 1 }),
      /Only a reserved usage record can be settled/
    );

    // The $1 ceiling is shared across providers, not reset per provider.
    const crossProviderOwner = "integration:cross-provider:" + randomUUID();
    const firstProvider = await usage.reserve({
      ownerId: crossProviderOwner, providerId: "openai", periodStart: "2026-12-01",
      budgetMicros: 1_000_000, amountMicros: 600_000, reservationId: randomUUID(), maxConcurrent: 3
    });
    assert.equal(firstProvider.status, "reserved");
    assert.equal(await usage.reserve({
      ownerId: crossProviderOwner, providerId: "anthropic", periodStart: "2026-12-01",
      budgetMicros: 1_000_000, amountMicros: 400_001, reservationId: randomUUID(), maxConcurrent: 3
    }), null);
    assert.equal((await usage.reserve({
      ownerId: crossProviderOwner, providerId: "anthropic", periodStart: "2026-12-01",
      budgetMicros: 1_000_000, amountMicros: 400_000, reservationId: randomUUID(), maxConcurrent: 3
    })).status, "reserved");

    // Concurrent reservations across providers must never exceed the aggregate ceiling.
    const concurrentOwner = "integration:concurrent-budget:" + randomUUID();
    const attempts = await Promise.all(Array.from({ length: 10 }, (_, index) => usage.reserve({
      ownerId: concurrentOwner,
      providerId: ["openai", "anthropic", "google", "deepseek", "xai"][index % 5],
      periodStart: "2026-12-01",
      budgetMicros: 1_000_000,
      amountMicros: 150_000,
      reservationId: randomUUID(),
      maxConcurrent: 20
    })));
    assert.equal(attempts.filter(Boolean).length, 6);
    const aggregate = await pool.query(
      "SELECT reserved_micros,spent_micros FROM aitcc_ai_usage_owner_budgets WHERE owner_id=$1 AND period_start=$2",
      [concurrentOwner, "2026-12-01"]
    );
    assert.equal(Number(aggregate.rows[0].reserved_micros) + Number(aggregate.rows[0].spent_micros), 900_000);
    await pool.query("DELETE FROM aitcc_ai_usage_reservations WHERE owner_id IN ($1,$2)", [crossProviderOwner, concurrentOwner]);
    await pool.query("DELETE FROM aitcc_ai_usage_budgets WHERE owner_id IN ($1,$2)", [crossProviderOwner, concurrentOwner]);
    await pool.query("DELETE FROM aitcc_ai_usage_owner_budgets WHERE owner_id IN ($1,$2)", [crossProviderOwner, concurrentOwner]);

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
    await pool.query("DELETE FROM aitcc_tasks WHERE owner_id = $1", [ownerId]).catch(() => {});
    await pool.query("DELETE FROM aitcc_ai_usage_reservations WHERE owner_id = $1", [ownerId]).catch(() => {});
    await pool.query("DELETE FROM aitcc_ai_usage_budgets WHERE owner_id = $1", [ownerId]).catch(() => {});
    await pool.query("DELETE FROM aitcc_ai_usage_owner_budgets WHERE owner_id = $1", [ownerId]).catch(() => {});
    await pool.end();
  }
});
