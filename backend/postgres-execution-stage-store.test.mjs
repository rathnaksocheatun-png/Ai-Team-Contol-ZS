import test from "node:test";
import assert from "node:assert/strict";
import {PostgresExecutionStageStore} from "./postgres-execution-stage-store.mjs";
import {AIProviderAdapter} from "./ai-provider-adapters.mjs";
import {createProviderFailureEvidence} from "./provider-failure-evidence.mjs";
import {createOrchestratorBoundProviderFailureIntent} from "./provider-failure-orchestrator-binding.mjs";

const user="11111111-1111-4111-8111-111111111111";
const run="22222222-2222-4222-8222-222222222222";
const profile="33333333-3333-4333-8333-333333333333";
const backupProfile="88888888-8888-4888-8888-888888888888";
const token="44444444-4444-4444-8444-444444444444";
const digest="a".repeat(64);
const approvalId="99999999-9999-4999-8999-999999999999";
const approvalBinding={task_id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",plan_sha256:digest,github_account_id:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",repository_id:"repo-123",task_plan_sha256:digest,task_status:"running",approval_id:approvalId,approved_plan_sha256:digest};
const base={id:"55555555-5555-4555-8555-555555555555",execution_run_id:run,user_id:user,stage_id:"plan",sequence_no:1,role:"planner",provider_profile_id:profile,idempotency_key:"stage-idempotency-001",status:"running",attempt_count:1,max_attempts:2,worker_id:"worker-a",lease_token:token,lease_expires_at:"2026-12-15T12:00:00Z",result_ref:null,output_digest:null,checkpoint_id:null,created_at:"2026-12-15T11:00:00Z",started_at:"2026-12-15T11:01:00Z",completed_at:null,updated_at:"2026-12-15T11:01:00Z"};

async function trustedEvidence(){
 const adapter=new AIProviderAdapter({providerId:"openai",fetchImpl:async()=>({ok:false,status:429,headers:{get(){return null;}},async json(){return{error:{type:"rate_limit_error"}};}})});
 let failure;
 try{await adapter.generate({providerId:"openai",model:"test"},{prompt:"test",maxOutputTokens:10},"credential-secret-123456");}catch(error){failure=error;}
 return createProviderFailureEvidence(failure,{userId:user,profileId:profile,providerId:"openai",role:"planner",billingMode:"free_tier"});
}
function trustedFailoverIntent(evidence,{checkpointId="77777777-7777-4777-8777-777777777777",correlationId="failed-attempt-0001"}={}){
 return createOrchestratorBoundProviderFailureIntent({evidence,userId:user,taskId:approvalBinding.task_id,executionRunId:run,planDigest:digest,stageId:"plan",attemptId:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",checkpointId,role:"planner",providerProfileId:profile,providerId:"openai",billingMode:"free_tier",assignmentVersion:1,nextProfileId:backupProfile,correlationId});
}
function poolFor(handler){
 const calls=[];
 const client={async query(sql,params=[]){calls.push({sql,params});return handler(sql,params,calls);},release(){}};
 return {calls,pool:{async connect(){return client;},async query(sql,params=[]){calls.push({sql,params});return handler(sql,params,calls);}}};
}

test("stage creation requires an owned active run and ready owner-scoped profiles",async()=>{
 const {pool,calls}=poolFor(sql=>{
  if(sql.includes("SELECT id FROM task_execution_runs"))return{rows:[{id:run}]};
  if(sql.includes("SELECT id FROM provider_profiles"))return{rows:[{id:profile}]};
  if(sql.includes("SELECT * FROM task_execution_stages"))return{rows:[base]};
  return{rows:[]};
 });
 const store=new PostgresExecutionStageStore({pool});
 const saved=await store.createStages({executionRunId:run,userId:user,stages:[{stageId:"plan",sequenceNo:1,role:"planner",providerProfileId:profile,idempotencyKey:"stage-idempotency-001"}]});
 assert.equal(saved.length,1);
 assert.ok(calls.some(c=>c.sql.includes("user_id=$2")&&c.sql.includes("FOR UPDATE")));
 const insert=calls.find(c=>c.sql.includes("INSERT INTO task_execution_stages"));
 assert.equal(insert.params[9],1,"default provider failover budget is explicit and separate");
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("legacy stage claim and completion paths are permanently disabled",async()=>{
 let connected=false;
 const store=new PostgresExecutionStageStore({pool:{async connect(){connected=true;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.claimStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a"}),/Legacy stage claiming is disabled/);
 await assert.rejects(()=>store.completeStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,resultRef:"results/legacy",outputDigest:digest}),/Legacy stage completion is disabled/);
 assert.equal(connected,false);
});

test("checkpoint verification is owner-, run-, stage- and digest-scoped",async()=>{
 let params;
 const {pool}=poolFor((sql,p)=>{params=p;return{rows:[{ok:1}]};});
 const ok=await new PostgresExecutionStageStore({pool}).verifyCheckpoint({executionRunId:run,userId:user,stageId:"plan",checkpointId:"66666666-6666-4666-8666-666666666666",outputDigest:digest});
 assert.equal(ok,true);
 assert.deepEqual(params,[run,user,"plan","66666666-6666-4666-8666-666666666666",digest]);
});

test("invalid stage definitions and billing-unrelated malformed inputs fail before database access",async()=>{
 let connected=false;
 const store=new PostgresExecutionStageStore({pool:{async connect(){connected=true;},async query(){}}});
 await assert.rejects(()=>store.createStages({executionRunId:run,userId:user,stages:[{stageId:"plan",sequenceNo:1,role:"root",providerProfileId:profile,idempotencyKey:"stage-idempotency-001"}]}),/role/);
 await assert.rejects(()=>store.createStages({executionRunId:run,userId:user,stages:[{stageId:"plan",sequenceNo:1,role:"planner",providerProfileId:profile,idempotencyKey:"stage-idempotency-001",maxProviderFailovers:5}]}),/maxProviderFailovers/);
 assert.equal(connected,false);
});

test("legacy completeStage cannot be used to bypass the durable attempt ledger",async()=>{
 let connected=false;
 const store=new PostgresExecutionStageStore({pool:{async connect(){connected=true;},async query(){}}});
 await assert.rejects(()=>store.completeStage({
  executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,
  resultRef:"results/opaque/failed",outputDigest:digest
 }),/Legacy stage completion is disabled/);
 assert.equal(connected,false);
});

test("trusted provider failure marks attempt failed and references a prior checkpoint without minting one",async()=>{
 const evidence=await trustedEvidence();
 const failoverIntent=trustedFailoverIntent(evidence);
 const claimed={...base,status:"running",sequence_no:2,role:"planner",provider_profile_id:profile,worker_id:"worker-a",lease_token:token};
 const calls=[];
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT r.task_id,r.plan_sha256"))return{rows:[approvalBinding]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("status='running'"))return{rows:[claimed]};
  if(sql.includes("FROM task_execution_stage_attempts")&&sql.includes("status='running'"))return{rows:[{id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",attempt_number:1,provider_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT provider_id,billing_mode FROM provider_profiles"))return{rows:[{provider_id:"openai",billing_mode:"free_tier"}]};
  if(sql.includes("SELECT version,active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{version:1,active_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT stage_id,checkpoint_id FROM task_execution_stages"))return{rows:[{stage_id:"plan-safe-checkpoint",checkpoint_id:"77777777-7777-4777-8777-777777777777"}]};
  if(sql.includes("UPDATE task_execution_stages SET status='failed'"))return{rows:[{stage_id:"plan-failed-attempt"}]};
  if(sql.includes("UPDATE task_execution_stage_attempts SET status='failed'"))return{rows:[{id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd"}]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.failStageWithProviderEvidence({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,failoverIntent});
 assert.equal(result.failedStageId,"plan");
 assert.equal(result.checkpoint.stageId,"plan-safe-checkpoint");
 assert.equal(result.checkpoint.id,"77777777-7777-4777-8777-777777777777");
 const outbox=calls.find(x=>x.sql.includes("INSERT INTO task_provider_failover_outbox"));
 assert.ok(outbox);
 assert.equal(outbox.params[4],"plan-safe-checkpoint");
 assert.equal(outbox.params[5],result.checkpoint.id);
 assert.equal(outbox.params[19],"plan");
 assert.equal(outbox.params[20],"dddddddd-dddd-4ddd-8ddd-dddddddddddd");
 assert.ok(calls.some(x=>x.sql.includes("UPDATE task_execution_stage_attempts SET status='failed'")));
 assert.ok(outbox.sql.includes("failed_stage_id"));
 assert.ok(calls.some(x=>x.sql.includes("UPDATE task_execution_stages SET status='failed'")));
 assert.ok(!calls.some(x=>x.sql.includes("UPDATE task_execution_stages SET status='completed'")));
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("trusted provider failure without a prior safe checkpoint rolls back and creates no outbox",async()=>{
 const evidence=await trustedEvidence();
 const failoverIntent=trustedFailoverIntent(evidence,{correlationId:"no-checkpoint-0001"});
 const calls=[];
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT r.task_id,r.plan_sha256"))return{rows:[approvalBinding]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("status='running'"))return{rows:[{...base,sequence_no:1}]};
  if(sql.includes("FROM task_execution_stage_attempts")&&sql.includes("status='running'"))return{rows:[{id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",attempt_number:1,provider_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT provider_id,billing_mode FROM provider_profiles"))return{rows:[{provider_id:"openai",billing_mode:"free_tier"}]};
  if(sql.includes("SELECT version,active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{version:1,active_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT stage_id,checkpoint_id FROM task_execution_stages"))return{rows:[]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.failStageWithProviderEvidence({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,failoverIntent}),/No prior completed checkpoint/);
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_execution_stages SET status='failed'")),false);
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_provider_failover_outbox")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});


test("claimStageAttempt creates a bounded initial provider attempt from the explicit assignment",async()=>{
 const attemptId="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
 const leaseUntil="2026-12-15T12:01:00Z";
 const calls=[];
 const stage={...base,status:"pending",attempt_count:0,max_attempts:2,worker_id:null,lease_token:null,lease_expires_at:null,provider_profile_id:profile};
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[stage]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE execution_run_id"))return{rows:[]};
  if(sql.includes("SELECT active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{active_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT id,billing_mode FROM provider_profiles"))return{rows:[{id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("INSERT INTO task_execution_stage_attempts"))return{rows:[{id:attemptId,lease_expires_at:leaseUntil}]};
  if(sql.includes("UPDATE task_execution_stages SET status='running'"))return{rows:[{...stage,status:"running",attempt_count:1,worker_id:"worker-a",lease_token:token,lease_expires_at:leaseUntil}]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",idempotencyKey:"attempt-initial-idempotency-01"});
 assert.match(result.id,/^[0-9a-f-]{36}$/i);
 assert.equal(result.attemptNumber,1);
 assert.equal(result.attemptKind,"initial");
 assert.equal(result.providerProfileId,profile);
 assert.equal(result.billingMode,"free_tier");
 assert.equal(result.retryOfAttemptId,null);
 assert.ok(calls.some(x=>x.sql.includes("INSERT INTO task_execution_stage_attempts")));
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("provider failover budget is enforced independently of the total attempt limit",async()=>{
 const calls=[];
 const stage={...base,status:"failed",attempt_count:1,max_attempts:5,max_provider_failovers:1,provider_failover_count:1,worker_id:null,lease_token:null,lease_expires_at:null};
 const previous={id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",attempt_number:1,status:"failed",provider_profile_id:profile};
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[stage]};
  if(sql.includes("SELECT 1 FROM task_execution_stages"))return{rows:[]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE user_id=$1 AND idempotency_key=$2"))return{rows:[]};
  if(sql.includes("ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE"))return{rows:[previous]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-b",idempotencyKey:"attempt-failover-budget-0001"}),/separate provider failover budget/);
 assert.equal(calls.some(x=>x.sql.includes("SELECT id FROM task_provider_failover_outbox")),false);
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_execution_stage_attempts")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});

test("lease reclaim does not consume the separate provider failover budget",async()=>{
 const attemptId="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
 const leaseUntil="2026-12-15T12:01:00Z";
 const calls=[];
 const stage={...base,status:"running",attempt_count:1,max_attempts:5,max_provider_failovers:1,provider_failover_count:0};
 const previous={id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",attempt_number:1,status:"abandoned",provider_profile_id:profile};
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[stage]};
  if(sql.includes("SELECT 1 FROM task_execution_stages"))return{rows:[]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE user_id=$1 AND idempotency_key=$2"))return{rows:[]};
  if(sql.includes("ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE"))return{rows:[previous]};
  if(sql.includes("SELECT active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{active_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT id,billing_mode FROM provider_profiles"))return{rows:[{id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("INSERT INTO task_execution_stage_attempts"))return{rows:[{id:attemptId,lease_expires_at:leaseUntil}]};
  if(sql.includes("UPDATE task_execution_stages SET status='running'"))return{rows:[{...stage,attempt_count:2,provider_failover_count:0}]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-b",idempotencyKey:"attempt-lease-reclaim-budget-01"});
 assert.equal(result.attemptKind,"lease_reclaim");
 assert.equal(result.attemptNumber,2);
 const update=calls.find(x=>x.sql.includes("UPDATE task_execution_stages SET status='running'"));
 assert.ok(update.sql.includes("CASE WHEN $9='provider_failover' THEN 1 ELSE 0 END"));
 assert.equal(update.params[8],"lease_reclaim");
});

test("claimStageAttempt only retries a failed attempt after its failover outbox is processed",async()=>{
 const attemptId="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
 const previousId="dddddddd-dddd-4ddd-8ddd-dddddddddddd";
 const leaseUntil="2026-12-15T12:01:00Z";
 const calls=[];
 const stage={...base,status:"failed",attempt_count:1,max_attempts:2,worker_id:null,lease_token:null,lease_expires_at:null};
 const previous={id:previousId,attempt_number:1,status:"failed",provider_profile_id:profile};
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[stage]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE execution_run_id"))return{rows:[previous]};
  if(sql.includes("SELECT id FROM task_provider_failover_outbox"))return{rows:[{id:"ffffffff-ffff-4fff-8fff-ffffffffffff"}]};
  if(sql.includes("SELECT active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{active_profile_id:backupProfile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT id,billing_mode FROM provider_profiles"))return{rows:[{id:backupProfile,billing_mode:"free_tier"}]};
  if(sql.includes("INSERT INTO task_execution_stage_attempts"))return{rows:[{id:attemptId,lease_expires_at:leaseUntil}]};
  if(sql.includes("UPDATE task_execution_stages SET status='running'"))return{rows:[{...stage,status:"running",provider_profile_id:backupProfile,attempt_count:2}]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-b",idempotencyKey:"attempt-failover-idempotency-02"});
 assert.equal(result.attemptNumber,2);
 assert.equal(result.attemptKind,"provider_failover");
 assert.equal(result.retryOfAttemptId,previousId);
 assert.equal(result.providerProfileId,backupProfile);
 const insert=calls.find(x=>x.sql.includes("INSERT INTO task_execution_stage_attempts"));
 assert.equal(insert.params[9],previousId);
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("claimStageAttempt refuses failed-stage retry until outbox processing is durable",async()=>{
 const calls=[];
 const stage={...base,status:"failed",attempt_count:1,max_attempts:2};
 const previous={id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",attempt_number:1,status:"failed",provider_profile_id:profile};
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[stage]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE execution_run_id"))return{rows:[previous]};
  if(sql.includes("SELECT id FROM task_provider_failover_outbox"))return{rows:[]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-b",idempotencyKey:"attempt-failover-idempotency-03"}),/only retry after its failover event is processed/);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_execution_stage_attempts")),false);
});

test("renewStageAttemptLease atomically extends the attempt and stage using database time",async()=>{
 const attemptId="dddddddd-dddd-4ddd-8ddd-dddddddddddd";
 const nextExpiry="2099-01-01T00:02:00.000Z";
 const calls=[];
 const stage={...base,status:"running",worker_id:"worker-a",lease_token:token,lease_expires_at:"2099-01-01T00:01:00.000Z"};
 const attempt={id:attemptId,provider_profile_id:profile,billing_mode:"free_tier",status:"running",worker_id:"worker-a",lease_token:token};
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status,expires_at FROM task_execution_runs"))return{rows:[{status:"running",expires_at:"2099-01-01T01:00:00.000Z"}]};
  if(sql.includes("SELECT * FROM task_execution_stages"))return{rows:[stage]};
  if(sql.includes("SELECT * FROM task_execution_stage_attempts"))return{rows:[attempt]};
  if(sql.includes("SELECT active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{active_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("UPDATE task_execution_stage_attempts SET lease_expires_at"))return{rows:[{lease_expires_at:nextExpiry}]};
  if(sql.includes("UPDATE task_execution_stages SET lease_expires_at"))return{rows:[{id:base.id}]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.renewStageAttemptLease({executionRunId:run,userId:user,stageId:"plan",attemptId,workerId:"worker-a",leaseToken:token,leaseMs:30000});
 assert.equal(result.attemptId,attemptId);
 assert.equal(result.leaseExpiresAt,new Date(nextExpiry).toISOString());
 const attemptUpdate=calls.find(x=>x.sql.includes("UPDATE task_execution_stage_attempts SET lease_expires_at"));
 const stageUpdate=calls.find(x=>x.sql.includes("UPDATE task_execution_stages SET lease_expires_at"));
 assert.ok(attemptUpdate.sql.includes("LEAST(now()+"));
 assert.ok(attemptUpdate.sql.includes("lease_expires_at>now()"));
 assert.ok(stageUpdate.sql.includes("lease_expires_at>now()"));
 assert.ok(stageUpdate.sql.includes("EXISTS (SELECT 1 FROM task_execution_stage_attempts"));
 assert.equal(stageUpdate.params[5],attemptId);
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("renewStageAttemptLease rejects cancellation before touching stage or attempt",async()=>{
 const calls=[];
 const c={async query(sql,params=[]){calls.push({sql,params});if(sql.includes("SELECT status,expires_at FROM task_execution_runs"))return{rows:[]};return{rows:[]};},release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.renewStageAttemptLease({executionRunId:run,userId:user,stageId:"plan",attemptId:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",workerId:"worker-a",leaseToken:token}),/cancellation prevents lease renewal/);
 assert.equal(calls.some(x=>x.sql.includes("task_execution_stages")),false);
 assert.equal(calls.some(x=>x.sql.includes("task_execution_stage_attempts")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});

test("renewStageAttemptLease rejects expired or mismatched attempts without extending either lease",async()=>{
 const calls=[];
 const stage={...base,status:"running",worker_id:"worker-a",lease_token:token,lease_expires_at:"2099-01-01T00:01:00.000Z"};
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status,expires_at FROM task_execution_runs"))return{rows:[{status:"running",expires_at:"2099-01-01T01:00:00.000Z"}]};
  if(sql.includes("SELECT * FROM task_execution_stages"))return{rows:[stage]};
  if(sql.includes("SELECT * FROM task_execution_stage_attempts"))return{rows:[]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.renewStageAttemptLease({executionRunId:run,userId:user,stageId:"plan",attemptId:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",workerId:"worker-a",leaseToken:token}),/Provider attempt lease is stale/);
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_execution_stage_attempts")),false);
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_execution_stages")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});

test("completeStageAttempt commits attempt result and logical-stage checkpoint together",async()=>{
 const attemptId="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
 const checkpointId="ffffffff-ffff-4fff-8fff-ffffffffffff";
 const leaseUntil="2026-12-15T12:01:00Z";
 const runningStage={...base,status:"running",provider_profile_id:backupProfile,worker_id:"worker-b",lease_token:token,lease_expires_at:leaseUntil};
 const runningAttempt={id:attemptId,attempt_number:2,provider_profile_id:backupProfile,billing_mode:"free_tier",status:"running",worker_id:"worker-b",lease_token:token,lease_expires_at:leaseUntil};
 const completedStage={...runningStage,status:"completed",worker_id:null,lease_token:null,lease_expires_at:null,result_ref:"results/retry",output_digest:digest,checkpoint_id:checkpointId,completed_at:"2026-12-15T12:00:30Z"};
 const calls=[];
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("status='running'"))return{rows:[runningStage]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE id=$1"))return{rows:[runningAttempt]};
  if(sql.includes("SELECT active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{active_profile_id:backupProfile,billing_mode:"free_tier"}]};
  if(sql.includes("UPDATE task_execution_stage_attempts SET status='succeeded'"))return{rows:[{...runningAttempt,status:"succeeded"}]};
  if(sql.includes("UPDATE task_execution_stages SET status='completed'"))return{rows:[completedStage]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.completeStageAttempt({executionRunId:run,userId:user,stageId:"plan",attemptId,workerId:"worker-b",leaseToken:token,resultRef:"results/retry",outputDigest:digest});
 assert.equal(result.attempt.status,"succeeded");
 assert.equal(result.stage.status,"completed");
 assert.match(result.checkpoint.id,/^[0-9a-f-]{36}$/i);
 assert.equal(calls.at(-1).sql,"COMMIT");
});


test("claimStageAttempt idempotently replays the same live claim without inserting another attempt",async()=>{
 const prior={id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",execution_run_id:run,stage_id:"plan",attempt_number:1,role:"planner",provider_profile_id:profile,billing_mode:"free_tier",attempt_kind:"initial",retry_of_attempt_id:null,status:"running",worker_id:"worker-a",lease_token:token,lease_expires_at:"2099-01-01T00:00:00Z",lease_active:true};
 const calls=[];
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[{...base,status:"running"}]};
  if(sql.includes("SELECT 1 FROM task_execution_stages"))return{rows:[]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE user_id=$1 AND idempotency_key=$2"))return{rows:[prior]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const replay=await store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",idempotencyKey:"attempt-initial-idempotency-01"});
 assert.equal(replay.id,prior.id);
 assert.equal(replay.leaseToken,token);
 assert.equal(replay.attemptNumber,1);
 assert.equal(calls.at(-1).sql,"COMMIT");
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_execution_stage_attempts")),false);
});

test("claimStageAttempt rejects an idempotency key replayed by another worker",async()=>{
 const prior={id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",execution_run_id:run,stage_id:"plan",attempt_number:1,role:"planner",provider_profile_id:profile,billing_mode:"free_tier",attempt_kind:"initial",retry_of_attempt_id:null,status:"running",worker_id:"worker-a",lease_token:token,lease_expires_at:"2099-01-01T00:00:00Z",lease_active:true};
 const calls=[];
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[{...base,status:"running"}]};
  if(sql.includes("SELECT 1 FROM task_execution_stages"))return{rows:[]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE user_id=$1 AND idempotency_key=$2"))return{rows:[prior]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-b",idempotencyKey:"attempt-initial-idempotency-01"}),/already used by a different or terminal provider attempt/);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_execution_stage_attempts")),false);
});

test("claimStageAttempt uses database lease state and refuses a live concurrent attempt",async()=>{
 const calls=[];
 const previous={id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",attempt_number:1,status:"running",lease_active:true,provider_profile_id:profile};
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("FROM task_execution_stage_attempts WHERE user_id=$1 AND idempotency_key=$2"))return{rows:[]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[{...base,status:"running"}]};
  if(sql.includes("ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE"))return{rows:[previous]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-b",idempotencyKey:"attempt-new-idempotency-04"}),/unexpired lease/);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_execution_stage_attempts")),false);
});


test("claimStageAttempt cannot bypass an earlier incomplete logical stage",async()=>{
 const calls=[];
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("FOR UPDATE"))return{rows:[{...base,status:"pending",sequence_no:2,attempt_count:0,max_attempts:2}]};
  if(sql.includes("SELECT 1 FROM task_execution_stages")&&sql.includes("sequence_no<$3"))return{rows:[{ "?column?":1 }]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.claimStageAttempt({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",idempotencyKey:"attempt-order-gate-00001"}),/Earlier stages must be completed first/);
 assert.ok(calls.some(x=>x.sql.includes("sequence_no<$3")));
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_execution_stage_attempts")),false);
});


test("stage store rejects adapter evidence without a trusted orchestrator binding",async()=>{
 const evidence=await trustedEvidence();
 let connected=false;
 const store=new PostgresExecutionStageStore({pool:{async connect(){connected=true;return{async query(){return{rows:[]};},release(){}};},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.failStageWithProviderEvidence({
  executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,
  failoverIntent:{evidence,nextProfileId:backupProfile,reason:"rate_limited",correlationId:"unbound-failure-0001",expectedAssignmentVersion:1}
 }),/trusted orchestrator execution binding/);
 assert.equal(connected,false);
});

 
test("terminal non-failover stage failure atomically fails the exact durable attempt and logical stage",async()=>{
 const calls=[];
 const claimed={...base,stage_id:"plan",worker_id:"worker-a",lease_token:token,provider_profile_id:profile,role:"planner"};
 const attempt={id:"55555555-5555-4555-8555-555555555555",attempt_number:1,provider_profile_id:profile,billing_mode:"free_tier"};
 const client={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages"))return{rows:[claimed]};
  if(sql.includes("SELECT * FROM task_execution_stage_attempts"))return{rows:[attempt]};
  if(sql.includes("SELECT active_profile_id,billing_mode"))return{rows:[{active_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("UPDATE task_execution_stage_attempts SET status='failed'"))return{rows:[{id:attempt.id,attempt_number:1}]};
  if(sql.includes("UPDATE task_execution_stages SET status='failed'"))return{rows:[{stage_id:"plan"}]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return client;},async query(){return{rows:[]};}}});
 const result=await store.failStageAttempt({executionRunId:run,userId:user,stageId:"plan",attemptId:attempt.id,workerId:"worker-a",leaseToken:token,failureCategory:"provider_error"});
 assert.equal(result.status,"failed");
 assert.equal(result.attempt.failureCategory,"provider_error");
 assert.ok(calls.some(x=>x.sql.includes("UPDATE task_execution_stage_attempts SET status='failed'")));
 assert.ok(calls.some(x=>x.sql.includes("UPDATE task_execution_stages SET status='failed'")));
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("terminal failure recorder rejects failover categories before database access",async()=>{
 let connected=false;
 const store=new PostgresExecutionStageStore({pool:{async connect(){connected=true;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.failStageAttempt({executionRunId:run,userId:user,stageId:"plan",attemptId:"55555555-5555-4555-8555-555555555555",workerId:"worker-a",leaseToken:token,failureCategory:"rate_limited"}),/non-failover terminal/);
 assert.equal(connected,false);
});

 
test("provider failure binding context is read only and bound to exact approved attempt and checkpoint",async()=>{
 const calls=[];
 const contextRow={task_id:approvalBinding.task_id,plan_sha256:digest,approval_id:approvalId,approved_plan_sha256:digest,stage_id:"plan-next",role:"planner",sequence_no:2,provider_profile_id:profile,attempt_id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",billing_mode:"free_tier",provider_id:"openai",assignment_version:7,checkpoint_stage_id:"plan-first",checkpoint_id:"77777777-7777-4777-8777-777777777777"};
 const {pool}=poolFor((sql,params)=>{calls.push({sql,params});return{rows:[contextRow]};});
 const store=new PostgresExecutionStageStore({pool});
 const context=await store.getProviderFailureBindingContext({executionRunId:run,userId:user,stageId:"plan-next",attemptId:contextRow.attempt_id,workerId:"worker-a",leaseToken:token});
 assert.equal(context.userId,user);
 assert.equal(context.taskId,approvalBinding.task_id);
 assert.equal(context.planDigest,digest);
 assert.equal(context.assignmentVersion,7);
 assert.deepEqual(context.checkpoint,{stageId:"plan-first",id:"77777777-7777-4777-8777-777777777777"});
 assert.deepEqual(calls[0].params,[run,user,"plan-next",contextRow.attempt_id,"worker-a",token]);
 assert.ok(calls[0].sql.includes("a.invalidated_at IS NULL"));
 assert.ok(calls[0].sql.includes("pa.active_profile_id=sa.provider_profile_id"));
 assert.ok(calls[0].sql.includes("prior.status='completed'"));
});

test("provider failure binding context fails closed when no active exact attempt is found",async()=>{
 const {pool}=poolFor(()=>({rows:[]}));
 const store=new PostgresExecutionStageStore({pool});
 await assert.rejects(()=>store.getProviderFailureBindingContext({executionRunId:run,userId:user,stageId:"plan",attemptId:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",workerId:"worker-a",leaseToken:token}),/No active owner-scoped/);
});
