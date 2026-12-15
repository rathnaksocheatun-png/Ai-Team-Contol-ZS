import test from "node:test";
import assert from "node:assert/strict";
import {PostgresProviderFailoverStore} from "./postgres-provider-failover-store.mjs";
const user="11111111-1111-4111-8111-111111111111",run="22222222-2222-4222-8222-222222222222",profile="33333333-3333-4333-8333-333333333333",backup="44444444-4444-4444-8444-444444444444";
const row={execution_run_id:run,user_id:user,role:"planner",preferred_profile_id:profile,active_profile_id:backup,billing_mode:"free_tier",checkpoint_id:"66666666-6666-4666-8666-666666666666",version:2,updated_at:"2026-12-15T00:00:00Z"};
const approvalId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",planDigest="b".repeat(64);
test("initial assignment requires owned active run and ready same-mode profile",async()=>{const calls=[];const c={async query(sql,params){calls.push({sql,params});if(sql.includes("SELECT id FROM task_execution_runs"))return{rows:[{id:run}]};if(sql.includes("SELECT id FROM provider_profiles"))return{rows:[{id:profile}]};if(sql.includes("INSERT INTO task_provider_assignments"))return{rows:[{...row,active_profile_id:profile,version:1}]};return{rows:[]};},release(){}};const s=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});const saved=await s.saveInitialAssignment({executionRunId:run,userId:user,role:"planner",preferredProfileId:profile,billingMode:"free_tier"});assert.equal(saved.activeProfileId,profile);assert.equal(calls[0].sql,"BEGIN");assert.match(calls[1].sql,/user_id=\$2.*FOR UPDATE/);assert.equal(calls.at(-1).sql,"COMMIT");});
test("switch is transactional, same-mode, versioned and audit logged",async()=>{const calls=[];const c={async query(sql,params){calls.push({sql,params});if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};if(sql.includes("SELECT stage_id FROM task_execution_stages"))return{rows:[{stage_id:"plan"}]};if(sql.includes("SELECT a.*"))return{rows:[{...row,active_profile_id:profile,version:1,active_provider_id:"openai",preferred_provider_id:"openai"}]};if(sql.includes("SELECT id,provider_id FROM provider_profiles"))return{rows:[{id:backup,provider_id:"anthropic"}]};if(sql.includes("UPDATE task_provider_assignments"))return{rows:[{...row,version:2}]};return{rows:[]};},release(){}};const s=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});const saved=await s.switchAtCheckpoint({executionRunId:run,userId:user,role:"planner",nextProfileId:backup,reason:"rate_limited",correlationId:"request-1",expectedVersion:1,checkpointId:"66666666-6666-4666-8666-666666666666"});assert.equal(saved.version,2);assert.ok(calls.some(x=>x.sql.includes("SELECT status FROM task_execution_runs")));assert.ok(calls.some(x=>x.sql.includes("INSERT INTO provider_failover_events")));assert.equal(calls.at(-1).sql,"COMMIT");});
test("rejects billing/authentication failures before connecting",async()=>{let connected=false;const s=new PostgresProviderFailoverStore({pool:{async connect(){connected=true;},async query(){}}});await assert.rejects(()=>s.switchAtCheckpoint({executionRunId:run,userId:user,role:"planner",nextProfileId:backup,reason:"billing_error",correlationId:"x",expectedVersion:1,checkpointId:"s"}),/temporary provider limit/);assert.equal(connected,false);});
test("owner-scoped reads and event history are bounded",async()=>{const calls=[];const s=new PostgresProviderFailoverStore({pool:{async connect(){throw Error("unused");},async query(sql,params){calls.push({sql,params});return{rows:[]};}}});assert.deepEqual(await s.getForRun(user,run),[]);assert.deepEqual(await s.listEventsForRun(user,run,999),[]);assert.ok(calls.every(x=>x.sql.includes("WHERE user_id=$1 AND execution_run_id=$2")));assert.equal(calls[1].params[2],100);});

test("failover rejects a caller-supplied checkpoint that is not a durable completed stage",async()=>{
 const calls=[];
 const c={async query(sql,params){calls.push({sql,params});if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};if(sql.includes("SELECT a.*"))return{rows:[{...row,active_profile_id:profile,version:1,active_provider_id:"openai",preferred_provider_id:"openai"}]};if(sql.includes("SELECT stage_id FROM task_execution_stages"))return{rows:[]};return{rows:[]};},release(){}};
 const s=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>s.switchAtCheckpoint({executionRunId:run,userId:user,role:"planner",nextProfileId:backup,reason:"rate_limited",correlationId:"request-unverified",expectedVersion:1,checkpointId:"66666666-6666-4666-8666-666666666666"}),/not backed by a completed/);
 assert.ok(calls.some(x=>x.sql.includes("checkpoint_id=$3")&&x.sql.includes("status='completed'")));
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_provider_assignments")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});
test("checkpoint identifiers must be UUIDs before opening a transaction",async()=>{
 let connected=false;
 const s=new PostgresProviderFailoverStore({pool:{async connect(){connected=true;},async query(){}}});
 await assert.rejects(()=>s.switchAtCheckpoint({executionRunId:run,userId:user,role:"planner",nextProfileId:backup,reason:"rate_limited",correlationId:"request-invalid",expectedVersion:1,checkpointId:"caller-string"}),/checkpointId must be a UUID/);
 assert.equal(connected,false);
});

test("outbox consumer applies assignment and audit exactly once in one transaction",async()=>{
 const calls=[];
 const event={id:"99999999-9999-4999-8999-999999999999",execution_run_id:run,user_id:user,role:"planner",stage_id:"plan",failed_stage_id:"plan-failed-attempt",failed_attempt_id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",checkpoint_id:"66666666-6666-4666-8666-666666666666",expected_assignment_version:1,next_profile_id:backup,reason_code:"rate_limited",correlation_id:"outbox-event-0001",status:"pending",approval_id:approvalId,approved_plan_sha256:planDigest,evidence_id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",evidence_provider_id:"openai",evidence_profile_id:profile,evidence_billing_mode:"free_tier",evidence_category:"rate_limited",evidence_http_status:429,evidence_observed_at:"2026-12-15T00:00:00Z"};
 const c={async query(sql,params){
  calls.push({sql,params});
  if(sql.includes("FROM task_provider_failover_outbox"))return{rows:[event]};
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT a.id FROM task_execution_runs"))return{rows:[{id:approvalId}]};
  if(sql.includes("SELECT a.*"))return{rows:[{...row,active_profile_id:profile,version:1,active_provider_id:"openai",preferred_provider_id:"openai"}]};
  if(sql.includes("SELECT provider_profile_id FROM task_execution_stages")&&sql.includes("status='completed'"))return{rows:[{provider_profile_id:profile}]};
  if(sql.includes("SELECT provider_profile_id FROM task_execution_stages")&&sql.includes("status='failed'"))return{rows:[{provider_profile_id:profile}]};
  if(sql.includes("FROM task_execution_stage_attempts"))return{rows:[{id:event.failed_attempt_id,provider_profile_id:profile,billing_mode:"free_tier",failure_category:"rate_limited",failure_evidence_id:event.evidence_id}]};
  if(sql.includes("SELECT id,provider_id FROM provider_profiles"))return{rows:[{id:backup,provider_id:"anthropic"}]};
  if(sql.includes("UPDATE task_provider_assignments"))return{rows:[{...row,active_profile_id:backup,version:2}]};
  if(sql.includes("UPDATE task_provider_failover_outbox"))return{rows:[{id:event.id}]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.processOutboxEvent({eventId:event.id});
 assert.equal(result.status,"processed");
 assert.equal(result.assignment.version,2);
 const approvalCheck=calls.find(x=>x.sql.includes("SELECT a.id FROM task_execution_runs"));
 assert.ok(approvalCheck);
 assert.deepEqual(approvalCheck.params,[run,user,approvalId,planDigest]);
 assert.ok(calls.some(x=>x.sql.includes("INSERT INTO provider_failover_events")));
 assert.ok(calls.some(x=>x.sql.includes("status='processed'")));
 assert.equal(calls.at(-1).sql,"COMMIT");
});
test("replaying a processed outbox event is idempotent and performs no provider mutation",async()=>{
 const calls=[];
 const event={id:"99999999-9999-4999-8999-999999999999",execution_run_id:run,user_id:user,status:"processed"};
 const c={async query(sql,params){calls.push({sql,params});if(sql.includes("FROM task_provider_failover_outbox"))return{rows:[event]};if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};return{rows:[]};},release(){}};
 const store=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.processOutboxEvent({eventId:event.id});
 assert.equal(result.status,"already_processed");
 assert.equal(calls.at(-1).sql,"COMMIT");
 assert.ok(calls.findIndex(x=>x.sql.includes("SELECT status FROM task_execution_runs"))<calls.findIndex(x=>x.sql.includes("FOR UPDATE")&&x.sql.includes("task_provider_failover_outbox")));
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_provider_assignments")),false);
});
test("outbox event with stale assignment version rolls back without marking processed",async()=>{
 const calls=[];
 const event={id:"99999999-9999-4999-8999-999999999999",execution_run_id:run,user_id:user,role:"planner",stage_id:"plan",checkpoint_id:"66666666-6666-4666-8666-666666666666",expected_assignment_version:7,next_profile_id:backup,reason_code:"rate_limited",correlation_id:"outbox-stale-0001",status:"pending",approval_id:approvalId,approved_plan_sha256:planDigest,evidence_id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",evidence_provider_id:"openai",evidence_profile_id:profile,evidence_billing_mode:"free_tier",evidence_category:"rate_limited",evidence_http_status:429,evidence_observed_at:"2026-12-15T00:00:00Z"};
 const c={async query(sql,params){calls.push({sql,params});if(sql.includes("FROM task_provider_failover_outbox"))return{rows:[event]};if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};if(sql.includes("SELECT a.id FROM task_execution_runs"))return{rows:[{id:approvalId}]};if(sql.includes("SELECT a.*"))return{rows:[{...row,active_profile_id:profile,version:1,active_provider_id:"openai",preferred_provider_id:"openai"}]};return{rows:[]};},release(){}};
 const store=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.processOutboxEvent({eventId:event.id}),/version conflict/);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_provider_failover_outbox SET status='processed'")),false);
});

test("pending outbox event is cancelled instead of switching provider after run cancellation",async()=>{
 const calls=[];
 const event={id:"99999999-9999-4999-8999-999999999999",execution_run_id:run,user_id:user,role:"planner",status:"pending"};
 const c={async query(sql,params){calls.push({sql,params});if(sql.includes("FROM task_provider_failover_outbox"))return{rows:[event]};if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"cancelling"}]};if(sql.includes("UPDATE task_provider_failover_outbox SET status='cancelled'"))return{rows:[{id:event.id}]};return{rows:[]};},release(){}};
 const store=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.processOutboxEvent({eventId:event.id});
 assert.equal(result.status,"cancelled");
 assert.ok(calls.some(x=>x.sql.includes("status='cancelled'")));
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_provider_assignments")),false);
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("replaying a cancelled outbox event remains cancelled",async()=>{
 const calls=[];
 const event={id:"99999999-9999-4999-8999-999999999999",execution_run_id:run,user_id:user,status:"cancelled"};
 const c={async query(sql,params){calls.push({sql,params});if(sql.includes("FROM task_provider_failover_outbox"))return{rows:[event]};if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};return{rows:[]};},release(){}};
 const store=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.processOutboxEvent({eventId:event.id});
 assert.equal(result.status,"already_cancelled");
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_provider_assignments")),false);
 assert.ok(calls.findIndex(x=>x.sql.includes("SELECT status FROM task_execution_runs"))<calls.findIndex(x=>x.sql.includes("FOR UPDATE")&&x.sql.includes("task_provider_failover_outbox")));
});

test("checkpoint verification is restricted to the assignment role",async()=>{
 const calls=[];
 const c={async query(sql,params){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT a.*"))return{rows:[{...row,active_profile_id:profile,version:1,active_provider_id:"openai",preferred_provider_id:"openai"}]};
  if(sql.includes("SELECT stage_id FROM task_execution_stages"))return{rows:[]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.switchAtCheckpoint({executionRunId:run,userId:user,role:"planner",nextProfileId:backup,reason:"rate_limited",correlationId:"wrong-role-checkpoint",expectedVersion:1,checkpointId:"66666666-6666-4666-8666-666666666666"}),/not backed by a completed/);
 const verification=calls.find(x=>x.sql.includes("SELECT stage_id FROM task_execution_stages"));
 assert.ok(verification.sql.includes("role=$4"));
 assert.equal(verification.params[3],"planner");
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_provider_assignments")),false);
});


test("outbox consumer rejects expired or changed approval binding before assignment mutation",async()=>{
 const calls=[];
 const event={id:"99999999-9999-4999-8999-999999999999",execution_run_id:run,user_id:user,role:"planner",stage_id:"plan",checkpoint_id:"66666666-6666-4666-8666-666666666666",expected_assignment_version:1,next_profile_id:backup,reason_code:"rate_limited",correlation_id:"outbox-unapproved-0001",status:"pending",approval_id:approvalId,approved_plan_sha256:planDigest,evidence_id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",evidence_provider_id:"openai",evidence_profile_id:profile,evidence_billing_mode:"free_tier",evidence_category:"rate_limited",evidence_http_status:429,evidence_observed_at:"2026-12-15T00:00:00Z"};
 const c={async query(sql,params){calls.push({sql,params});if(sql.includes("FROM task_provider_failover_outbox"))return{rows:[event]};if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};if(sql.includes("SELECT a.id FROM task_execution_runs"))return{rows:[]};return{rows:[]};},release(){}};
 const store=new PostgresProviderFailoverStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.processOutboxEvent({eventId:event.id}),/Approved task plan binding is expired/);
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_provider_assignments")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});
 
test("pending outbox recovery lists only owner-scoped events in creation order with a hard cap",async()=>{
 const calls=[];
 const pool={async query(sql,params){calls.push({sql,params});return{rows:[{id:"99999999-9999-4999-8999-999999999999",role:"planner",stage_id:"build",created_at:"2026-12-15T00:00:00Z"}]};},async connect(){throw new Error("not used");}};
 const store=new PostgresProviderFailoverStore({pool});
 const events=await store.listPendingOutboxForRun(user,run,500);
 assert.equal(events.length,1);
 assert.equal(events[0].eventId,"99999999-9999-4999-8999-999999999999");
 assert.ok(calls[0].sql.includes("status='pending'"));
 assert.ok(calls[0].sql.includes("ORDER BY created_at,id"));
 assert.deepEqual(calls[0].params,[user,run,128]);
});
