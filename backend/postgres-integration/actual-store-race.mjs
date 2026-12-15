import assert from "node:assert/strict";
import pg from "pg";
import { PostgresProviderFailoverStore } from "../postgres-provider-failover-store.mjs";

const { Pool } = pg;
const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 4,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 5000
});

try {
  const store = new PostgresProviderFailoverStore({ pool });
  const eventId = "a0000000-0000-4000-8000-000000000001";
  const results = await Promise.all([
    store.processOutboxEvent({ eventId }),
    store.processOutboxEvent({ eventId })
  ]);
  const statuses = results.map(result => result.status).sort();
  assert.deepEqual(statuses, ["already_processed", "processed"]);

  const state = await pool.query(
    "SELECT a.version,a.active_profile_id,o.status,(SELECT count(*)::int FROM provider_failover_events e WHERE e.execution_run_id=a.execution_run_id AND e.role=a.role AND e.correlation_id='ci-outbox-correlation-0001') AS audit_count FROM task_provider_assignments a JOIN task_provider_failover_outbox o ON o.execution_run_id=a.execution_run_id AND o.user_id=a.user_id AND o.role=a.role WHERE a.execution_run_id=$1 AND a.user_id=$2 AND a.role='planner' AND o.id=$3",
    [
      "70000000-0000-4000-8000-000000000001",
      "10000000-0000-4000-8000-000000000001",
      eventId
    ]
  );
  assert.equal(state.rows.length, 1);
  assert.equal(state.rows[0].version, 2);
  assert.equal(state.rows[0].active_profile_id, "60000000-0000-4000-8000-000000000002");
  assert.equal(state.rows[0].status, "processed");
  assert.equal(state.rows[0].audit_count, 1);
  process.stdout.write("Actual PostgresProviderFailoverStore concurrent delivery: one transition, one audit event, one processed outbox.\n");
} finally {
  await pool.end();
}
