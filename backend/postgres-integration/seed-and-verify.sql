\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration fixture for migrations 001-024.
-- All identifiers and values below are synthetic; never connect this test to a persistent database.
INSERT INTO app_users(id,auth_subject) VALUES
 ('10000000-0000-4000-8000-000000000001','ci-owner-a'),
 ('10000000-0000-4000-8000-000000000002','ci-owner-b');

INSERT INTO github_accounts(id,user_id,provider_account_id,login) VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','ci-gh-a','ci-owner-a');

INSERT INTO tasks(id,user_id,github_account_id,repository_id,repository_full_name,plan_text,plan_sha256,status,approved_at)
VALUES ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
 '20000000-0000-4000-8000-000000000001','repo-ci-1','ci-owner-a/example',
 'Disposable CI plan','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','running',now());

INSERT INTO task_approvals(id,task_id,user_id,github_account_id,repository_id,plan_sha256,expires_at)
VALUES ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','repo-ci-1',
 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',now()+interval '1 hour');

INSERT INTO encrypted_provider_secrets(secret_ref,user_id,provider_id,version,algorithm,iv,auth_tag,ciphertext)
VALUES
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','openai',1,'aes-256-gcm','ci-iv-a','ci-tag-a','ci-ciphertext-a'),
 ('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','anthropic',1,'aes-256-gcm','ci-iv-b','ci-tag-b','ci-ciphertext-b');

INSERT INTO provider_profiles(id,user_id,provider_id,model_id,secret_ref,status,enabled,billing_mode)
VALUES
 ('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','openai','ci-model-a','50000000-0000-4000-8000-000000000001','ready',true,'free_tier'),
 ('60000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','anthropic','ci-model-b','50000000-0000-4000-8000-000000000002','ready',true,'free_tier');

INSERT INTO task_execution_runs(id,task_id,user_id,github_account_id,repository_id,repository_full_name,plan_sha256,assignments,status,expires_at,started_at)
VALUES ('70000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','repo-ci-1','ci-owner-a/example',
 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
 '{"planner":"openai"}'::jsonb,'running',now()+interval '1 hour',now());

INSERT INTO task_provider_assignments(execution_run_id,user_id,role,preferred_profile_id,active_profile_id,billing_mode,version)
VALUES ('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','planner',
 '60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','free_tier',1);

INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,status,result_ref,output_digest,checkpoint_id,completed_at)
VALUES ('80000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000001','plan',1,'planner','60000000-0000-4000-8000-000000000001',
 'ci-stage-idempotency-0001','completed','ci://result/plan',
 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
 '90000000-0000-4000-8000-000000000001',now());

INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,status,attempt_count,max_attempts,updated_at)
VALUES ('80000000-0000-4000-8000-000000000003','70000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000001','plan-failed-attempt',2,'planner',
 '60000000-0000-4000-8000-000000000001','ci-stage-failed-attempt-0003','failed',1,2,now());

INSERT INTO task_execution_stage_attempts(id,execution_run_id,user_id,stage_id,attempt_number,role,provider_profile_id,billing_mode,attempt_kind,idempotency_key,status,failure_category,failure_evidence_id,finished_at)
VALUES ('80000000-0000-4000-8000-000000000006','70000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000001','plan-failed-attempt',1,'planner',
 '60000000-0000-4000-8000-000000000001','free_tier','initial','ci-attempt-failed-0006',
 'failed','rate_limited','b0000000-0000-4000-8000-000000000001',now());

INSERT INTO task_provider_failover_outbox(id,execution_run_id,user_id,role,stage_id,checkpoint_id,expected_assignment_version,next_profile_id,reason_code,correlation_id,status,evidence_id,evidence_provider_id,evidence_profile_id,evidence_billing_mode,evidence_category,evidence_http_status,evidence_observed_at,approval_id,approved_plan_sha256,failed_stage_id,failed_attempt_id)
VALUES ('a0000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000001','planner','plan','90000000-0000-4000-8000-000000000001',1,
 '60000000-0000-4000-8000-000000000002','rate_limited','ci-outbox-correlation-0001','pending',
 'b0000000-0000-4000-8000-000000000001','openai','60000000-0000-4000-8000-000000000001',
 'free_tier','rate_limited',429,now(),'40000000-0000-4000-8000-000000000001',
 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','plan-failed-attempt','80000000-0000-4000-8000-000000000006');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='task_execution_runs_id_user_id_unique') THEN
    RAISE EXCEPTION 'missing owner-scoped execution run unique constraint';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM task_provider_failover_outbox WHERE id='a0000000-0000-4000-8000-000000000001' AND approval_id='40000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'approved-plan failover outbox fixture was not persisted';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM task_provider_failover_outbox WHERE id='a0000000-0000-4000-8000-000000000001' AND failed_attempt_id='80000000-0000-4000-8000-000000000006') THEN
    RAISE EXCEPTION 'failed attempt binding was not persisted';
  END IF;
  BEGIN
    UPDATE task_execution_stage_attempts SET status='running',finished_at=NULL
      WHERE id='80000000-0000-4000-8000-000000000006';
    RAISE EXCEPTION 'terminal attempt mutation unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'terminal attempt mutation unexpectedly succeeded' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM task_execution_stages WHERE status='completed' AND checkpoint_id IS NOT NULL) <> 1 THEN
    RAISE EXCEPTION 'stage checkpoint invariant failed';
  END IF;
  BEGIN
    INSERT INTO task_provider_failover_outbox(id,execution_run_id,user_id,role,stage_id,checkpoint_id,expected_assignment_version,next_profile_id,reason_code,correlation_id,approval_id,approved_plan_sha256)
    VALUES ('a0000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000001','planner','plan','90000000-0000-4000-8000-000000000001',1,
      '60000000-0000-4000-8000-000000000002','rate_limited','ci-invalid-approval-0002',
      '40000000-0000-4000-8000-000000000099','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    RAISE EXCEPTION 'invalid approval foreign key unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
  BEGIN
    INSERT INTO task_provider_assignments(execution_run_id,user_id,role,preferred_profile_id,active_profile_id,billing_mode)
    VALUES ('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','reviewer',
      '60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','free_tier');
    RAISE EXCEPTION 'cross-owner assignment unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END $$;

\echo 'PostgreSQL migration and owner/approval/checkpoint constraints verified.'


-- A second active run and pending stage are reserved for the actual stage/cancellation race.
INSERT INTO task_execution_runs(id,task_id,user_id,github_account_id,repository_id,repository_full_name,plan_sha256,assignments,status,expires_at,started_at)
SELECT '70000000-0000-4000-8000-000000000002',task_id,user_id,github_account_id,repository_id,repository_full_name,plan_sha256,assignments,'running',now()+interval '1 hour',now()
FROM task_execution_runs WHERE id='70000000-0000-4000-8000-000000000001';

INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,max_attempts)
VALUES ('80000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000002',
 '10000000-0000-4000-8000-000000000001','cancel-race',1,'planner',
 '60000000-0000-4000-8000-000000000001','ci-stage-cancel-race-0002',2);

-- Fourth run is isolated for idempotency, concurrent claim, and lease-reclaim tests.
INSERT INTO task_execution_runs(id,task_id,user_id,github_account_id,repository_id,repository_full_name,plan_sha256,assignments,status,expires_at,started_at)
SELECT '70000000-0000-4000-8000-000000000004',task_id,user_id,github_account_id,repository_id,repository_full_name,plan_sha256,assignments,'running',now()+interval '1 hour',now()
FROM task_execution_runs WHERE id='70000000-0000-4000-8000-000000000001';

-- The run-completion barrier test uses the real worker queue store, which now
-- requires a durable authorization even though the run is already running.
INSERT INTO task_execution_authorizations
  (id,execution_run_id,user_id,plan_sha256,assignment_sha256,challenge_sha256,
   policy_version,acknowledged_no_provider_calls,acknowledged_no_github_writes,
   entitlement_checked_at,created_at,expires_at,status)
VALUES
  ('a0000000-0000-4000-8000-000000000004',
   '70000000-0000-4000-8000-000000000004',
   '10000000-0000-4000-8000-000000000001',
   'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
   'f5fa680e932587350e77e422ae740624f05e6f8d6526703485dda5eab0ed56fa',
   'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
   'phase173.ci',true,true,now(),now(),now()+interval '1 hour','admitted');

INSERT INTO task_provider_assignments(execution_run_id,user_id,role,preferred_profile_id,active_profile_id,billing_mode,version)
VALUES ('70000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','planner',
 '60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','free_tier',1);

INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,max_attempts)
VALUES ('80000000-0000-4000-8000-000000000008','70000000-0000-4000-8000-000000000004',
 '10000000-0000-4000-8000-000000000001','attempt-race',1,'planner',
 '60000000-0000-4000-8000-000000000001','ci-stage-attempt-race-0008',3);

INSERT INTO task_provider_assignments(execution_run_id,user_id,role,preferred_profile_id,active_profile_id,billing_mode,version)
VALUES ('70000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','planner',
 '60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','free_tier',1);


-- Third run exercises the correct failure boundary: prior completed checkpoint
-- plus a distinct currently leased provider-attempt stage.
INSERT INTO task_execution_runs(id,task_id,user_id,github_account_id,repository_id,repository_full_name,plan_sha256,assignments,status,expires_at,started_at)
SELECT '70000000-0000-4000-8000-000000000003',task_id,user_id,github_account_id,repository_id,repository_full_name,plan_sha256,assignments,'running',now()+interval '1 hour',now()
FROM task_execution_runs WHERE id='70000000-0000-4000-8000-000000000001';

INSERT INTO task_provider_assignments(execution_run_id,user_id,role,preferred_profile_id,active_profile_id,billing_mode,version)
VALUES ('70000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','planner',
 '60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','free_tier',1);

INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,status,attempt_count,max_attempts,result_ref,output_digest,checkpoint_id,completed_at,updated_at)
VALUES ('80000000-0000-4000-8000-000000000004','70000000-0000-4000-8000-000000000003',
 '10000000-0000-4000-8000-000000000001','prior-safe-checkpoint',1,'planner',
 '60000000-0000-4000-8000-000000000001','ci-prior-safe-checkpoint-0004','completed',1,2,
 'ci://prior-safe/result','dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
 '90000000-0000-4000-8000-000000000004',now(),now());

INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,status,attempt_count,max_attempts,worker_id,lease_token,lease_expires_at,started_at,updated_at)
VALUES ('80000000-0000-4000-8000-000000000005','70000000-0000-4000-8000-000000000003',
 '10000000-0000-4000-8000-000000000001','provider-failure-attempt',2,'planner',
 '60000000-0000-4000-8000-000000000001','ci-provider-failure-attempt-0005','running',1,2,
 'ci-provider-failure-worker','90000000-0000-4000-8000-000000000005',now()+interval '1 minute',now(),now());

INSERT INTO task_execution_stage_attempts(id,execution_run_id,user_id,stage_id,attempt_number,role,provider_profile_id,billing_mode,attempt_kind,idempotency_key,status,worker_id,lease_token,lease_expires_at)
VALUES ('80000000-0000-4000-8000-000000000007','70000000-0000-4000-8000-000000000003',
 '10000000-0000-4000-8000-000000000001','provider-failure-attempt',1,'planner',
 '60000000-0000-4000-8000-000000000001','free_tier','initial','ci-attempt-running-0007',
 'running','ci-provider-failure-worker','90000000-0000-4000-8000-000000000005',now()+interval '1 minute');
