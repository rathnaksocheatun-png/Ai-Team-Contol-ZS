import test from "node:test";
import assert from "node:assert/strict";
import {PostgresOfficeJobQueueRepository} from "./postgres-office-job-queue-repository.mjs";
const owner="11111111-1111-4111-8111-111111111111",jobId="22222222-2222-4222-8222-222222222222",now="2026-12-15T00:00:00.000Z",digest="sha256:"+"a".repeat(64),resultDigest="sha256:"+"b".repeat(64);
function db({onQuery=()=>({rows:[]}),clock=()=>new Date(now)}={}){const calls=[];const client={async query(sql,values){calls.push({sql,values});return onQuery(sql,values,calls);},release(){calls.push({sql:"RELEASE"});}};return{calls,pool:{async connect(){return client;},async query(sql,values){calls.push({sql,values});return onQuery(sql,values,calls);}},clock};}
function repo(options={}){const d=db(options);return{...d,store:new PostgresOfficeJobQueueRepository({pool:d.pool,makeId:()=>jobId,now:d.clock})};}
const input={ownerUserId:owner,sourceId:"source-1",jobType:"office_pptx_inspect",idempotencyKey:"idem-1",requestDigest:digest};
test("enqueue inserts a metadata-only job and audit event atomically",async()=>{
 const {store,calls}=repo({onQuery(sql){if(sql.includes("INSERT INTO office_processing_jobs"))return{rows:[{id:jobId,owner_user_id:owner,source_id:"source-1",job_type:"office_pptx_inspect",idempotency_key:"idem-1",request_digest:digest,status:"queued",attempt_count:0,lease_generation:"0",max_attempts:5,available_at:now,created_at:now,updated_at:now}]};return{rows:[]};}});
 const saved=await store.enqueue(input);assert.equal(saved.disposition,"created");assert.equal(saved.job.status,"queued");assert.equal(calls[0].sql,"BEGIN");assert.ok(calls.some(x=>x.sql.includes("INSERT INTO office_processing_job_events")));assert.equal(calls.at(-2).sql,"COMMIT");
});
test("idempotency returns the existing job for the same request and rejects conflicting reuse",async()=>{
 const row={id:jobId,owner_user_id:owner,source_id:"source-1",job_type:"office_pptx_inspect",idempotency_key:"idem-1",request_digest:digest,status:"queued",attempt_count:0,lease_generation:"0",max_attempts:5,available_at:now,created_at:now,updated_at:now};
 const {store}=repo({onQuery(sql){if(sql.includes("INSERT INTO office_processing_jobs"))return{rows:[]};if(sql.includes("SELECT * FROM office_processing_jobs WHERE owner_user_id"))return{rows:[row]};return{rows:[]};}});
 assert.equal((await store.enqueue(input)).disposition,"reused");
 await assert.rejects(()=>store.enqueue({...input,requestDigest:resultDigest}),e=>e.code==="office_job_idempotency_conflict"&&e.statusCode===409);
});
test("claim uses row locking with SKIP LOCKED and increments the fencing generation",async()=>{
 const row={id:jobId,status:"queued",attempt_count:0,lease_generation:"0"};
 const saved={id:jobId,owner_user_id:owner,source_id:"source-1",job_type:"office_pptx_inspect",idempotency_key:"idem-1",request_digest:digest,status:"leased",attempt_count:1,lease_generation:"1",max_attempts:5,available_at:now,lease_owner:"worker-1",lease_expires_at:"2026-12-15T00:01:00.000Z",created_at:now,updated_at:now};
 const {store,calls}=repo({onQuery(sql){if(sql.startsWith("SELECT * FROM office_processing_jobs WHERE status"))return{rows:[row]};if(sql.startsWith("UPDATE office_processing_jobs SET status='leased'"))return{rows:[saved]};return{rows:[]};}});
 const claimed=await store.claimNext({workerId:"worker-1"});assert.equal(claimed.leaseGeneration,1);assert.match(calls.find(x=>x.sql.startsWith("SELECT * FROM office_processing_jobs WHERE status")).sql,/FOR UPDATE SKIP LOCKED/);assert.equal(calls.at(-2).sql,"COMMIT");
});
test("rolls back and releases connection on transactional errors",async()=>{
 const {store,calls}=repo({onQuery(sql){if(sql.includes("INSERT INTO office_processing_jobs"))throw new Error("db unavailable");return{rows:[]};}});
 await assert.rejects(()=>store.enqueue(input),/db unavailable/);assert.ok(calls.some(x=>x.sql==="ROLLBACK"));assert.ok(calls.some(x=>x.sql==="RELEASE"));
});
test("rejects malformed input before opening a database connection",async()=>{
 let connected=false;const store=new PostgresOfficeJobQueueRepository({pool:{async connect(){connected=true;return{};},async query(){return{rows:[]};}}});
 await assert.rejects(()=>store.enqueue({...input,requestDigest:"bad"}),/SHA-256/);assert.equal(connected,false);
});
test("reads job and audit history only for the authenticated owner",async()=>{
 const {store,calls}=repo({onQuery(){return{rows:[]};}});
 assert.equal(await store.getForOwner({jobId,ownerUserId:owner}),null);
 assert.deepEqual(await store.listEventsForOwner({jobId,ownerUserId:owner}),[]);
 assert.ok(calls.every(x=>x.sql.includes("owner_user_id=$2")||x.sql.includes("j.owner_user_id=$2")));
});
test("requires lease generation on worker mutations and rejects stale lease",async()=>{
 const row={id:jobId,status:"running",lease_owner:"worker-1",lease_generation:"2",lease_expires_at:"2026-12-15T00:02:00.000Z"};
 const {store}=repo({onQuery(sql){if(sql.includes("SELECT * FROM office_processing_jobs WHERE id=$1 FOR UPDATE"))return{rows:[row]};return{rows:[]};}});
 await assert.rejects(()=>store.complete({jobId,workerId:"worker-1",leaseGeneration:1,resultDigest}),e=>e.code==="office_job_lease_invalid");
});
