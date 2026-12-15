import test from "node:test";
import assert from "node:assert/strict";
import {PostgresExecutionQueueStore} from "./postgres-execution-queue-store.mjs";
function poolFixture(rows=[{id:"run-1",status:"queued"}]){const calls=[];return{calls,pool:{async query(sql,params){calls.push({sql,params});return{rows};},async connect(){throw Error("not used");}}};}
test("requires trusted confirmation verifier and verifies before enqueue",async()=>{assert.throws(()=>new PostgresExecutionQueueStore({pool:{query(){},connect(){}}}),/verifier/);const f=poolFixture();let checked=false;const store=new PostgresExecutionQueueStore({pool:f.pool,async verifyExecutionConfirmation(){checked=true;return true;}});await store.enqueueConfirmed({userId:"u",runId:"r",confirmation:"opaque"});assert.equal(checked,true);assert.match(f.calls[0].sql,/status='awaiting_execution_confirmation'/);});
test("rejects unconfirmed enqueue without touching database",async()=>{const f=poolFixture();const store=new PostgresExecutionQueueStore({pool:f.pool,async verifyExecutionConfirmation(){return false;}});await assert.rejects(store.enqueueConfirmed({userId:"u",runId:"r",confirmation:null}),/confirmation/);assert.equal(f.calls.length,0);});
test("claims atomically using SKIP LOCKED and bounded attempts/lease",async()=>{const f=poolFixture();const store=new PostgresExecutionQueueStore({pool:f.pool,async verifyExecutionConfirmation(){return true;}});await store.claimNext({workerId:"worker-1",leaseMs:120000});assert.match(f.calls[0].sql,/FOR UPDATE SKIP LOCKED/);assert.match(f.calls[0].sql,/attempt_count<\$2/);assert.match(f.calls[0].sql,/LEAST\(now\(\)\+/);assert.equal(f.calls[0].params[0],"worker-1");});
test("heartbeat requires the current live worker lease",async()=>{const f=poolFixture();const store=new PostgresExecutionQueueStore({pool:f.pool,async verifyExecutionConfirmation(){return true;}});await store.heartbeat({runId:"r",workerId:"w"});assert.match(f.calls[0].sql,/worker_id=\$2 AND status='running' AND lease_expires_at>now\(\)/);});
test("owner cancellation distinguishes queued and running states",async()=>{const f=poolFixture();const store=new PostgresExecutionQueueStore({pool:f.pool,async verifyExecutionConfirmation(){return true;}});await store.cancelForUser({userId:"u",runId:"r"});assert.match(f.calls[0].sql,/user_id=\$1/);assert.match(f.calls[0].sql,/THEN 'cancelled' ELSE 'cancelling'/);});
test("finish applies retry cap and backoff, and honors cancellation",async()=>{const f=poolFixture();const store=new PostgresExecutionQueueStore({pool:f.pool,async verifyExecutionConfirmation(){return true;}});await store.finish({runId:"r",workerId:"w",success:false,failureCode:"worker_failed"});assert.match(f.calls[0].sql,/attempt_count<\$4/);assert.match(f.calls[0].sql,/interval '10 seconds'/);assert.match(f.calls[0].sql,/status='cancelling' THEN 'cancelled'/);});

test("finish is fenced by the live queue lease and cannot accept stale worker completion",async()=>{const f=poolFixture();const store=new PostgresExecutionQueueStore({pool:f.pool,async verifyExecutionConfirmation(){return true;}});await store.finish({runId:"r",workerId:"old-worker",success:true});assert.ok(f.calls[0].sql.includes("AND lease_expires_at>now()"));});
 
test("successful run completion requires at least one durable stage and every stage completed",async()=>{
 const f=poolFixture();
 const store=new PostgresExecutionQueueStore({pool:f.pool,async verifyExecutionConfirmation(){return true;}});
 await store.finish({runId:"r",workerId:"w",success:true});
 const sql=f.calls[0].sql;
 assert.ok(sql.includes("NOT $3 OR (EXISTS (SELECT 1 FROM task_execution_stages"));
 assert.ok(sql.includes("AND NOT EXISTS (SELECT 1 FROM task_execution_stages"));
 assert.ok(sql.includes("s.status<>'completed'"));
 assert.ok(sql.includes("s.user_id=task_execution_runs.user_id"));
});
