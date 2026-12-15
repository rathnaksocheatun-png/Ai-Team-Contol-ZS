import test from "node:test";
import assert from "node:assert/strict";
import {PostgresExecutionStageStore} from "./postgres-execution-stage-store.mjs";
import {AIProviderAdapter} from "./ai-provider-adapters.mjs";
import {createProviderFailureEvidence} from "./provider-failure-evidence.mjs";

const user="11111111-1111-4111-8111-111111111111";
const run="22222222-2222-4222-8222-222222222222";
const profile="33333333-3333-4333-8333-333333333333";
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
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("stage claim uses a fresh lease token and blocks out-of-order work",async()=>{
 const {pool,calls}=poolFor(sql=>{
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT * FROM task_execution_stages"))return{rows:[{...base,status:"pending",attempt_count:0,lease_expires_at:null}]};
  if(sql.includes("SELECT 1 FROM task_execution_stages"))return{rows:[]};
  if(sql.includes("UPDATE task_execution_stages SET status='running'"))return{rows:[{...base}]};
  return{rows:[]};
 });
 const saved=await new PostgresExecutionStageStore({pool}).claimStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a"});
 assert.equal(saved.status,"running");
 assert.match(saved.leaseToken, /^[0-9a-f-]{36}$/i);
 assert.ok(calls.some(c=>c.sql.includes("sequence_no<$3")));
});

test("checkpoint is minted only by a successful current-lease completion",async()=>{
 const completed={...base,status:"completed",worker_id:null,lease_token:null,lease_expires_at:null,result_ref:"results/opaque/1",output_digest:digest,checkpoint_id:"66666666-6666-4666-8666-666666666666",completed_at:"2026-12-15T11:05:00Z"};
 const {pool,calls}=poolFor(sql=>{
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("UPDATE task_execution_stages SET status='completed'"))return{rows:[completed]};
  return{rows:[]};
 });
 const result=await new PostgresExecutionStageStore({pool}).completeStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,resultRef:"results/opaque/1",outputDigest:digest});
 assert.equal(result.stage.status,"completed");
 assert.match(result.checkpoint.id, /^[0-9a-f-]{36}$/i);
 assert.notEqual(result.checkpoint.id, null);
 assert.equal(result.checkpoint.executionRunId,run);
 assert.equal(result.checkpoint.userId,user);
 assert.equal(result.checkpoint.stageId,"plan");
 assert.equal(result.checkpoint.outputDigest,digest);
 assert.ok(calls.some(c=>c.sql.includes("lease_expires_at>now()")));
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("expired or stale lease cannot issue a checkpoint",async()=>{
 const {pool}=poolFor(sql=>{
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("UPDATE task_execution_stages SET status='completed'"))return{rows:[]};
  return{rows:[]};
 });
 await assert.rejects(()=>new PostgresExecutionStageStore({pool}).completeStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,resultRef:"results/opaque/1",outputDigest:digest}),/stale, expired, cancelled/);
});

test("cancellation prevents completion and clears incomplete leases",async()=>{
 let stageUpdate=false;
 const {pool,calls}=poolFor(sql=>{
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"cancelling"}]};
  if(sql.includes("UPDATE task_execution_stages SET status='completed'"))return{rows:[]};
  if(sql.includes("SELECT status FROM task_execution_runs")&&sql.includes("FOR UPDATE"))return{rows:[{status:"cancelling"}]};
  if(sql.includes("UPDATE task_execution_stages SET status='cancelled'")){stageUpdate=true;return{rows:[{stage_id:"plan"}]};}
  return{rows:[]};
 });
 const store=new PostgresExecutionStageStore({pool});
 await assert.rejects(()=>store.completeStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,resultRef:"results/opaque/1",outputDigest:digest}),/Run is not active/);
 const cancelled=await store.cancelIncompleteStages({executionRunId:run,userId:user});
 assert.equal(cancelled.cancelledCount,1);
 assert.equal(stageUpdate,true);
 assert.ok(calls.some(c=>c.sql.includes("lease_token=NULL")));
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
 assert.equal(connected,false);
});

test("stage completion and trusted evidence outbox intent commit atomically",async()=>{
 const evidence=await trustedEvidence();
 const completed={...base,status:"completed",role:"planner",worker_id:null,lease_token:null,lease_expires_at:null,result_ref:"results/opaque/2",output_digest:digest,checkpoint_id:"77777777-7777-4777-8777-777777777777",completed_at:"2026-12-15T11:05:00Z"};
 const {pool,calls}=poolFor(sql=>{
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT r.task_id,r.plan_sha256"))return{rows:[approvalBinding]};
  if(sql.includes("UPDATE task_execution_stages SET status='completed'"))return{rows:[completed]};
  if(sql.includes("SELECT provider_id,billing_mode FROM provider_profiles"))return{rows:[{provider_id:"openai",billing_mode:"free_tier"}]};
  if(sql.includes("INSERT INTO task_provider_failover_outbox"))return{rows:[]};
  return{rows:[]};
 });
 const result=await new PostgresExecutionStageStore({pool}).completeStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,resultRef:"results/opaque/2",outputDigest:digest,failoverIntent:{evidence,nextProfileId:"88888888-8888-4888-8888-888888888888",reason:"rate_limited",correlationId:"failover-intent-0001",expectedAssignmentVersion:1}});
 const outbox=calls.find(x=>x.sql.includes("INSERT INTO task_provider_failover_outbox"));
 assert.ok(outbox);
 assert.equal(outbox.params[3],"planner");
 assert.equal(outbox.params[5],result.checkpoint.id);
 assert.equal(outbox.params[10],evidence.evidenceId);
 assert.equal(outbox.params[13],"free_tier");
 assert.equal(outbox.params[17],approvalId);
 assert.equal(outbox.params[18],digest);
 assert.ok(outbox.sql.includes("approval_id,approved_plan_sha256"));
 assert.equal(result.outboxEvent.status,"pending");
 assert.ok(calls.indexOf(outbox)>calls.findIndex(x=>x.sql.includes("UPDATE task_execution_stages SET status='completed'")));
 assert.equal(calls.at(-1).sql,"COMMIT");
});
test("failover intent without adapter-issued evidence is rejected before database access",async()=>{
 let connected=false;
 const store=new PostgresExecutionStageStore({pool:{async connect(){connected=true;},async query(){}}});
 await assert.rejects(()=>store.completeStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,resultRef:"results/opaque/3",outputDigest:digest,failoverIntent:{nextProfileId:"not-a-uuid",reason:"rate_limited",correlationId:"bad-intent-000001",expectedAssignmentVersion:1}}),/trusted provider-adapter evidence/);
 assert.equal(connected,false);
});

test("evidence profile and billing mismatch rolls back stage completion without an outbox event",async()=>{
 const evidence=await trustedEvidence();
 const completed={...base,status:"completed",role:"planner",worker_id:null,lease_token:null,lease_expires_at:null,result_ref:"results/opaque/mismatch",output_digest:digest,checkpoint_id:"77777777-7777-4777-8777-777777777777",completed_at:"2026-12-15T11:05:00Z"};
 const {pool,calls}=poolFor(sql=>{
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT r.task_id,r.plan_sha256"))return{rows:[approvalBinding]};
  if(sql.includes("UPDATE task_execution_stages SET status='completed'"))return{rows:[completed]};
  if(sql.includes("SELECT provider_id,billing_mode FROM provider_profiles"))return{rows:[{provider_id:"openai",billing_mode:"paid"}]};
  return{rows:[]};
 });
 await assert.rejects(()=>new PostgresExecutionStageStore({pool}).completeStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,resultRef:"results/opaque/mismatch",outputDigest:digest,failoverIntent:{evidence,nextProfileId:"88888888-8888-4888-8888-888888888888",reason:"rate_limited",correlationId:"failover-mismatch-0001",expectedAssignmentVersion:1}}),/does not match the owned source profile and billing mode/);
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_provider_failover_outbox")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});

test("failover completion is rejected when no active exact-plan approval exists",async()=>{
 const evidence=await trustedEvidence();
 const completed={...base,status:"completed",role:"planner",worker_id:null,lease_token:null,lease_expires_at:null,result_ref:"results/opaque/unapproved",output_digest:digest,checkpoint_id:"77777777-7777-4777-8777-777777777777",completed_at:"2026-12-15T11:05:00Z"};
 const {pool,calls}=poolFor(sql=>{
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT r.task_id,r.plan_sha256"))return{rows:[]};
  if(sql.includes("UPDATE task_execution_stages SET status='completed'"))return{rows:[completed]};
  return{rows:[]};
 });
 await assert.rejects(()=>new PostgresExecutionStageStore({pool}).completeStage({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,resultRef:"results/opaque/unapproved",outputDigest:digest,failoverIntent:{evidence,nextProfileId:"88888888-8888-4888-8888-888888888888",reason:"rate_limited",correlationId:"failover-unapproved-0001",expectedAssignmentVersion:1}}),/active approval matching the exact task/);
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_provider_failover_outbox")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});

test("trusted provider failure marks attempt failed and references a prior checkpoint without minting one",async()=>{
 const evidence=await trustedEvidence();
 const claimed={...base,status:"running",sequence_no:2,role:"planner",provider_profile_id:profile,worker_id:"worker-a",lease_token:token};
 const calls=[];
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT r.task_id,r.plan_sha256"))return{rows:[approvalBinding]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("status='running'"))return{rows:[claimed]};
  if(sql.includes("SELECT provider_id,billing_mode FROM provider_profiles"))return{rows:[{provider_id:"openai",billing_mode:"free_tier"}]};
  if(sql.includes("SELECT version,active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{version:1,active_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT stage_id,checkpoint_id FROM task_execution_stages"))return{rows:[{stage_id:"plan-safe-checkpoint",checkpoint_id:"77777777-7777-4777-8777-777777777777"}]};
  if(sql.includes("UPDATE task_execution_stages SET status='failed'"))return{rows:[{stage_id:"plan-failed-attempt"}]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 const result=await store.failStageWithProviderEvidence({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,failoverIntent:{evidence,nextProfileId:"88888888-8888-4888-8888-888888888888",reason:"rate_limited",correlationId:"failed-attempt-0001",expectedAssignmentVersion:1}});
 assert.equal(result.failedStageId,"plan");
 assert.equal(result.checkpoint.stageId,"plan-safe-checkpoint");
 assert.equal(result.checkpoint.id,"77777777-7777-4777-8777-777777777777");
 const outbox=calls.find(x=>x.sql.includes("INSERT INTO task_provider_failover_outbox"));
 assert.ok(outbox);
 assert.equal(outbox.params[4],"plan-safe-checkpoint");
 assert.equal(outbox.params[5],result.checkpoint.id);
 assert.equal(outbox.params[19],"plan");
 assert.ok(outbox.sql.includes("failed_stage_id"));
 assert.ok(calls.some(x=>x.sql.includes("UPDATE task_execution_stages SET status='failed'")));
 assert.ok(!calls.some(x=>x.sql.includes("UPDATE task_execution_stages SET status='completed'")));
 assert.equal(calls.at(-1).sql,"COMMIT");
});

test("trusted provider failure without a prior safe checkpoint rolls back and creates no outbox",async()=>{
 const evidence=await trustedEvidence();
 const calls=[];
 const c={async query(sql,params=[]){
  calls.push({sql,params});
  if(sql.includes("SELECT status FROM task_execution_runs"))return{rows:[{status:"running"}]};
  if(sql.includes("SELECT r.task_id,r.plan_sha256"))return{rows:[approvalBinding]};
  if(sql.includes("SELECT * FROM task_execution_stages")&&sql.includes("status='running'"))return{rows:[{...base,sequence_no:1}]};
  if(sql.includes("SELECT provider_id,billing_mode FROM provider_profiles"))return{rows:[{provider_id:"openai",billing_mode:"free_tier"}]};
  if(sql.includes("SELECT version,active_profile_id,billing_mode FROM task_provider_assignments"))return{rows:[{version:1,active_profile_id:profile,billing_mode:"free_tier"}]};
  if(sql.includes("SELECT stage_id,checkpoint_id FROM task_execution_stages"))return{rows:[]};
  return{rows:[]};
 },release(){}};
 const store=new PostgresExecutionStageStore({pool:{async connect(){return c;},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.failStageWithProviderEvidence({executionRunId:run,userId:user,stageId:"plan",workerId:"worker-a",leaseToken:token,failoverIntent:{evidence,nextProfileId:"88888888-8888-4888-8888-888888888888",reason:"rate_limited",correlationId:"no-checkpoint-0001",expectedAssignmentVersion:1}}),/No prior completed checkpoint/);
 assert.equal(calls.some(x=>x.sql.includes("UPDATE task_execution_stages SET status='failed'")),false);
 assert.equal(calls.some(x=>x.sql.includes("INSERT INTO task_provider_failover_outbox")),false);
 assert.equal(calls.at(-1).sql,"ROLLBACK");
});
