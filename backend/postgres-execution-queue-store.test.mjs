import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {PostgresExecutionQueueStore} from "./postgres-execution-queue-store.mjs";

const assignments={planner:"ci-profile",reviewer:"ci-reviewer"};
const assignmentDigest=createHash("sha256").update(JSON.stringify(assignments)).digest("hex");
const planDigest="e".repeat(64);
function fixture({authorizationStatus="admitted",authorizationPlan=planDigest,authorizationAssignment=assignmentDigest,hasAuthorization=true,authorizationUnexpired=true}={}){
 const calls=[];let candidateAvailable=true;
 const run={id:"run-1",task_id:"task-1",user_id:"user-1",plan_sha256:planDigest,assignments,status:"queued",expires_at:new Date(Date.now()+60000),attempt_count:0};
 const auth={id:"auth-1",status:authorizationStatus,plan_sha256:authorizationPlan,assignment_sha256:authorizationAssignment,expires_at:new Date(Date.now()+60000),unexpired:authorizationUnexpired};
 const client={async query(sql,params){
  calls.push({sql,params});
  if(sql==="BEGIN"||sql==="COMMIT"||sql==="ROLLBACK")return{rows:[],rowCount:0};
  if(sql.includes("SELECT r.*")&&sql.includes("FOR UPDATE OF r")){
   if(!candidateAvailable)return{rows:[]};
   return{rows:[run]};
  }
  if(sql.includes("SELECT id,status,plan_sha256,assignment_sha256,expires_at")&&sql.includes("FOR UPDATE")){
   return{rows:hasAuthorization?[auth]:[]};
  }
  if(sql.includes("SET status='failed'")){
   candidateAvailable=false;return{rows:[],rowCount:1};
  }
  if(sql.includes("SET status='running'")&&sql.includes("RETURNING id,task_id")){
   candidateAvailable=false;return{rows:[{...run,status:"running",worker_id:params[0],lease_expires_at:new Date(Date.now()+30000)}],rowCount:1};
  }
  if(sql.includes("WHERE id=$1 AND worker_id=$2")&&sql.includes("FOR UPDATE")){
   return{rows:[{...run,status:params[2]?.includes?.("cancelling")?"cancelling":"running",worker_id:params[1],lease_expires_at:new Date(Date.now()+30000)}]};
  }
  if(sql.includes("RETURNING id,lease_expires_at"))return{rows:[{id:"run-1",lease_expires_at:new Date(Date.now()+30000)}],rowCount:1};
  if(sql.includes("RETURNING id,status,attempt_count,failure_code,next_attempt_at"))return{rows:[{id:"run-1",status:"completed",attempt_count:1}],rowCount:1};
  if(sql.includes("SET status='cancelled'"))return{rows:[{id:"run-1",status:"cancelled",attempt_count:1}],rowCount:1};
  return{rows:[],rowCount:0};
 },release(){calls.push({sql:"RELEASE"});}};
 return{calls,pool:{async query(sql,params){calls.push({sql,params});return{rows:[]};},async connect(){return client;}}};
}

test("legacy queue admission is disabled and performs no database write",async()=>{
 const f=fixture();const store=new PostgresExecutionQueueStore({pool:f.pool});
 await assert.rejects(()=>store.enqueueConfirmed({userId:"u",runId:"r",confirmation:"opaque"}),/Legacy queue admission is disabled/);
 assert.equal(f.calls.length,0);
});
test("constructor requires a PostgreSQL pool",()=>assert.throws(()=>new PostgresExecutionQueueStore({pool:{query(){}}}),/pool/));
test("claim locks queued run then authorization and requires matching unexpired durable approval",async()=>{
 const f=fixture();const store=new PostgresExecutionQueueStore({pool:f.pool});
 const result=await store.claimNext({workerId:"worker-1",leaseMs:120000});
 assert.equal(result.status,"running");
 const sql=f.calls.map(x=>x.sql).join("\n");
 assert.match(sql,/FOR UPDATE OF r SKIP LOCKED/);
 assert.match(sql,/task_execution_authorizations[\s\S]*FOR UPDATE/);
 assert.match(sql,/SET status='running'/);
 assert.ok(f.calls.findIndex(x=>x.sql.includes("FOR UPDATE OF r"))<f.calls.findIndex(x=>x.sql.includes("task_execution_authorizations")));
});
test("claim rejects revoked, missing, expired, or digest-mismatched authorization",async()=>{
 for(const options of [
  {authorizationStatus:"revoked"},
  {hasAuthorization:false},
  {authorizationPlan:"f".repeat(64)},
  {authorizationAssignment:"a".repeat(64)},\n  {authorizationUnexpired:false}
 ]){
  const f=fixture(options);const store=new PostgresExecutionQueueStore({pool:f.pool});
  assert.equal(await store.claimNext({workerId:"worker-1"}),null);
  assert.ok(f.calls.some(x=>x.sql.includes("SET status='failed'")&&x.params.includes("run-1")));
  assert.ok(!f.calls.some(x=>x.sql.includes("SET status='running'")));
 }
});
test("heartbeat locks and revalidates durable authorization before lease renewal",async()=>{
 const f=fixture();const store=new PostgresExecutionQueueStore({pool:f.pool});
 await store.heartbeat({runId:"run-1",workerId:"worker-1"});
 assert.ok(f.calls.some(x=>x.sql.includes("task_execution_authorizations")&&x.sql.includes("FOR UPDATE")));
 assert.ok(f.calls.some(x=>x.sql.includes("RETURNING id,lease_expires_at")));
});
test("revoked authorization fences heartbeat and cancels the active run",async()=>{
 const f=fixture({authorizationStatus:"revoked"});const store=new PostgresExecutionQueueStore({pool:f.pool});
 assert.equal(await store.heartbeat({runId:"run-1",workerId:"worker-1"}),null);
 assert.ok(f.calls.some(x=>x.sql.includes("SET status='cancelled'")));
 assert.ok(!f.calls.some(x=>x.sql.includes("RETURNING id,lease_expires_at")));
});
test("cancellation poll treats missing or invalid authorization as cancellation",async()=>{
 const f=fixture();const store=new PostgresExecutionQueueStore({pool:f.pool});
 await store.cancellationRequested({runId:"run-1",workerId:"worker-1"});
 assert.match(f.calls[0].sql,/LEFT JOIN task_execution_authorizations/);
 assert.match(f.calls[0].sql,/authorization_assignment_sha256/);
});
test("finish revalidates authorization and retains lease and whole-run completion fences",async()=>{
 const f=fixture();const store=new PostgresExecutionQueueStore({pool:f.pool});
 await store.finish({runId:"run-1",workerId:"worker-1",success:true});
 const sql=f.calls.map(x=>x.sql).join("\n");
 assert.match(sql,/task_execution_authorizations[\s\S]*FOR UPDATE/);
 assert.match(sql,/lease_expires_at>now\(\)/);
 assert.match(sql,/NOT EXISTS \(SELECT 1 FROM task_execution_stages/);
});
test("revoked authorization prevents worker finish and transitions run to cancelled",async()=>{
 const f=fixture({authorizationStatus:"revoked"});const store=new PostgresExecutionQueueStore({pool:f.pool});
 const result=await store.finish({runId:"run-1",workerId:"worker-1",success:true});
 assert.equal(result.status,"cancelled");
 assert.ok(f.calls.some(x=>x.sql.includes("SET status='cancelled'")));
 assert.ok(!f.calls.some(x=>x.sql.includes("NOT $3 OR")));
});
test("worker leases remain bounded",async()=>{
 const f=fixture();const store=new PostgresExecutionQueueStore({pool:f.pool});
 await assert.rejects(()=>store.claimNext({workerId:"worker-1",leaseMs:120001}),/Lease/);
 assert.equal(f.calls.length,0);
});
