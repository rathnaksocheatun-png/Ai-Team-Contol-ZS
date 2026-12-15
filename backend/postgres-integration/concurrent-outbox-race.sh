#!/usr/bin/env bash
set -euo pipefail

# Two independent PostgreSQL sessions race the same outbox event.
# Both follow the production lock order: execution run, then outbox row.
# The fixture is synthetic and exists only in the disposable CI service database.

query=$(cat <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '8s';
SELECT id FROM task_execution_runs
 WHERE id='70000000-0000-4000-8000-000000000001'
   AND user_id='10000000-0000-4000-8000-000000000001'
 FOR UPDATE;
SELECT pg_sleep(0.25);
DO $$
DECLARE
  e task_provider_failover_outbox%ROWTYPE;
  changed integer;
BEGIN
  SELECT * INTO e
    FROM task_provider_failover_outbox
   WHERE id='a0000000-0000-4000-8000-000000000001'
     AND execution_run_id='70000000-0000-4000-8000-000000000001'
     AND user_id='10000000-0000-4000-8000-000000000001'
   FOR UPDATE;
  IF FOUND AND e.status='pending' THEN
    UPDATE task_provider_assignments
       SET active_profile_id=e.next_profile_id,
           checkpoint_id=e.checkpoint_id::text,
           version=version+1,
           updated_at=now()
     WHERE execution_run_id=e.execution_run_id
       AND user_id=e.user_id
       AND role=e.role
       AND version=e.expected_assignment_version;
    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed=1 THEN
      INSERT INTO provider_failover_events(
        execution_run_id,user_id,role,preferred_profile_id,previous_profile_id,
        active_profile_id,billing_mode,reason_code,correlation_id,assignment_version
      )
      SELECT a.execution_run_id,a.user_id,a.role,a.preferred_profile_id,
             '60000000-0000-4000-8000-000000000001'::uuid,
             a.active_profile_id,a.billing_mode,e.reason_code,e.correlation_id,a.version
        FROM task_provider_assignments a
       WHERE a.execution_run_id=e.execution_run_id AND a.user_id=e.user_id AND a.role=e.role;
      UPDATE task_provider_failover_outbox
         SET status='processed',processed_at=now()
       WHERE id=e.id AND status='pending';
    END IF;
  END IF;
END $$;
COMMIT;
SQL
)

psql -X -v ON_ERROR_STOP=1 -qAt -c "$query" >/tmp/pg-failover-race-a.log &
pid_a=$!
psql -X -v ON_ERROR_STOP=1 -qAt -c "$query" >/tmp/pg-failover-race-b.log &
pid_b=$!
wait "$pid_a"
wait "$pid_b"

psql -X -v ON_ERROR_STOP=1 -qAt <<'SQL'
DO $$
BEGIN
  IF (SELECT version FROM task_provider_assignments
      WHERE execution_run_id='70000000-0000-4000-8000-000000000001'
        AND user_id='10000000-0000-4000-8000-000000000001'
        AND role='planner') <> 2 THEN
    RAISE EXCEPTION 'concurrent outbox race did not apply exactly one assignment version';
  END IF;
  IF (SELECT count(*) FROM provider_failover_events
      WHERE execution_run_id='70000000-0000-4000-8000-000000000001'
        AND role='planner' AND correlation_id='ci-outbox-correlation-0001') <> 1 THEN
    RAISE EXCEPTION 'duplicate outbox delivery created other than one audit event';
  END IF;
  IF (SELECT status FROM task_provider_failover_outbox
      WHERE id='a0000000-0000-4000-8000-000000000001') <> 'processed' THEN
    RAISE EXCEPTION 'outbox event did not reach processed state';
  END IF;
END $$;
\echo 'Concurrent outbox delivery: one assignment update and one audit event.'
SQL
