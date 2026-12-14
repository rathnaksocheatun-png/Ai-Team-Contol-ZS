import { randomUUID } from "node:crypto";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID=/^[A-Za-z0-9_-]{1,128}$/;
const SHA256=/^sha256:[a-f0-9]{64}$/;
const TYPES=new Set(["office_docx_inspect","office_pptx_inspect","office_pdf_inspect"]);
const MAX_LEASE_MS=300_000;
const MAX_ATTEMPTS=5;
const MAX_BACKOFF_MS=3_600_000;

function invalid(message){throw new TypeError(message);}
function uuid(value,name){if(typeof value!=="string"||!UUID.test(value))invalid(name+" must be a UUID.");return value;}
function safeId(value,name){if(typeof value!=="string"||!ID.test(value))invalid(name+" is invalid.");return value;}
function digest(value,name){if(typeof value!=="string"||!SHA256.test(value))invalid(name+" must be a SHA-256 digest.");return value;}
function time(value,name){const d=new Date(value);if(!Number.isFinite(d.getTime()))invalid(name+" is invalid.");return d.toISOString();}
function mapJob(r){return Object.freeze({jobId:r.id,ownerUserId:r.owner_user_id,sourceId:r.source_id,jobType:r.job_type,idempotencyKey:r.idempotency_key,requestDigest:r.request_digest,status:r.status,attemptCount:r.attempt_count,leaseGeneration:Number(r.lease_generation),maxAttempts:r.max_attempts,availableAt:new Date(r.available_at).toISOString(),leaseOwner:r.lease_owner,leaseExpiresAt:r.lease_expires_at?new Date(r.lease_expires_at).toISOString():null,cancelRequestedAt:r.cancel_requested_at?new Date(r.cancel_requested_at).toISOString():null,resultDigest:r.result_digest,safeErrorCode:r.safe_error_code,createdAt:new Date(r.created_at).toISOString(),updatedAt:new Date(r.updated_at).toISOString()});}

export class PostgresOfficeJobQueueRepository{
 constructor({pool,makeId=randomUUID,now=()=>new Date()}={}){
  if(!pool||typeof pool.connect!=="function"||typeof pool.query!=="function")invalid("A PostgreSQL pool is required.");
  if(typeof makeId!=="function"||typeof now!=="function")invalid("makeId and now must be functions.");
  this.pool=pool;this.makeId=makeId;this.now=now;
 }
 #now(){return time(this.now(),"now");}
 async #transaction(work){
  const client=await this.pool.connect();
  try{await client.query("BEGIN");const value=await work(client);await client.query("COMMIT");return value;}
  catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}
  finally{client.release();}
 }
 async #event(client,{jobId,actorUserId=null,eventType,fromStatus,toStatus,attemptNumber,leaseGeneration,metadata={}}){
  const safe=JSON.stringify(metadata);
  if(Buffer.byteLength(safe,"utf8")>4096)invalid("Audit metadata exceeds 4096 bytes.");
  await client.query("INSERT INTO office_processing_job_events(job_id,actor_user_id,event_type,from_status,to_status,attempt_number,lease_generation,safe_metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)",[jobId,actorUserId,eventType,fromStatus,toStatus,attemptNumber,leaseGeneration,safe]);
 }
 async enqueue(input){
  if(!input||typeof input!=="object")invalid("Job input is required.");
  const owner=uuid(input.ownerUserId,"ownerUserId"),source=safeId(input.sourceId,"sourceId"),key=safeId(input.idempotencyKey,"idempotencyKey");
  if(!TYPES.has(input.jobType))invalid("jobType is unsupported.");
  const requestDigest=digest(input.requestDigest,"requestDigest");
  const maxAttempts=input.maxAttempts??MAX_ATTEMPTS;
  if(!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>MAX_ATTEMPTS)invalid("maxAttempts is invalid.");
  const id=uuid(input.jobId??this.makeId(),"jobId"),now=this.#now(),availableAt=time(input.availableAt??now,"availableAt");
  return this.#transaction(async client=>{
   const inserted=await client.query("INSERT INTO office_processing_jobs(id,owner_user_id,source_id,job_type,idempotency_key,request_digest,max_attempts,available_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(owner_user_id,idempotency_key) DO NOTHING RETURNING *",[id,owner,source,input.jobType,key,requestDigest,maxAttempts,availableAt]);
   if(inserted.rows?.[0]){
    const row=inserted.rows[0];
    await this.#event(client,{jobId:id,actorUserId:owner,eventType:"queued",fromStatus:null,toStatus:"queued",attemptNumber:0,leaseGeneration:0});
    return Object.freeze({job:mapJob(row),disposition:"created"});
   }
   const existing=await client.query("SELECT * FROM office_processing_jobs WHERE owner_user_id=$1 AND idempotency_key=$2 FOR UPDATE",[owner,key]);
   const row=existing.rows?.[0];
   if(!row)throw new Error("Idempotency conflict could not be resolved.");
   if(row.source_id!==source||row.job_type!==input.jobType||row.request_digest!==requestDigest) {
    const error=new Error("Idempotency key was already used for a different request.");error.code="office_job_idempotency_conflict";error.statusCode=409;throw error;
   }
   return Object.freeze({job:mapJob(row),disposition:"reused"});
  });
 }
 async claimNext({workerId,leaseMilliseconds=60_000}={}){
  safeId(workerId,"workerId");
  if(!Number.isInteger(leaseMilliseconds)||leaseMilliseconds<1000||leaseMilliseconds>MAX_LEASE_MS)invalid("leaseMilliseconds is invalid.");
  const now=this.#now(),expires=new Date(Date.parse(now)+leaseMilliseconds).toISOString();
  return this.#transaction(async client=>{
   const selected=await client.query("SELECT * FROM office_processing_jobs WHERE status IN ('queued','retry_wait') AND available_at <= $1 AND attempt_count < max_attempts ORDER BY available_at,created_at FOR UPDATE SKIP LOCKED LIMIT 1",[now]);
   const row=selected.rows?.[0];if(!row)return null;
   const updated=await client.query("UPDATE office_processing_jobs SET status='leased',lease_owner=$2,lease_expires_at=$3,attempt_count=attempt_count+1,lease_generation=lease_generation+1,safe_error_code=NULL,updated_at=$4 WHERE id=$1 AND status IN ('queued','retry_wait') RETURNING *",[row.id,workerId,expires,now]);
   if(!updated.rows?.[0])throw new Error("Locked queue row changed unexpectedly.");
   const saved=updated.rows[0];
   await this.#event(client,{jobId:saved.id,eventType:"claimed",fromStatus:row.status,toStatus:"leased",attemptNumber:saved.attempt_count,leaseGeneration:Number(saved.lease_generation),metadata:{workerId}});
   return mapJob(saved);
  });
 }
 async #lockedLease(client,{jobId,workerId,leaseGeneration,now,allowed}){
  const id=uuid(jobId,"jobId");safeId(workerId,"workerId");
  if(!Number.isSafeInteger(leaseGeneration)||leaseGeneration<1)invalid("leaseGeneration is invalid.");
  const selected=await client.query("SELECT * FROM office_processing_jobs WHERE id=$1 FOR UPDATE",[id]),row=selected.rows?.[0];
  if(!row){const e=new Error("Job not found.");e.statusCode=404;throw e;}
  if(!allowed.includes(row.status)||row.lease_owner!==workerId||Number(row.lease_generation)!==leaseGeneration||!row.lease_expires_at||Date.parse(row.lease_expires_at)<=Date.parse(now)){
   const e=new Error("Worker lease is stale or invalid.");e.code="office_job_lease_invalid";e.statusCode=409;throw e;
  }
  return row;
 }
 async start({jobId,workerId,leaseGeneration}={}){
  const now=this.#now();return this.#transaction(async client=>{
   const row=await this.#lockedLease(client,{jobId,workerId,leaseGeneration,now,allowed:["leased"]});
   const status=row.cancel_requested_at?"cancelled":"running";
   const saved=await client.query("UPDATE office_processing_jobs SET status=$2,lease_owner=CASE WHEN $2='cancelled' THEN NULL ELSE lease_owner END,lease_expires_at=CASE WHEN $2='cancelled' THEN NULL ELSE lease_expires_at END,updated_at=$3 WHERE id=$1 RETURNING *",[row.id,status,now]);
   await this.#event(client,{jobId:row.id,eventType:status==="cancelled"?"cancelled":"started",fromStatus:"leased",toStatus:status,attemptNumber:row.attempt_count,leaseGeneration});
   return mapJob(saved.rows[0]);
  });
 }
 async heartbeat({jobId,workerId,leaseGeneration,leaseMilliseconds=60_000}={}){
  if(!Number.isInteger(leaseMilliseconds)||leaseMilliseconds<1000||leaseMilliseconds>MAX_LEASE_MS)invalid("leaseMilliseconds is invalid.");
  const now=this.#now(),expires=new Date(Date.parse(now)+leaseMilliseconds).toISOString();
  return this.#transaction(async client=>{
   const row=await this.#lockedLease(client,{jobId,workerId,leaseGeneration,now,allowed:["leased","running"]});
   const saved=await client.query("UPDATE office_processing_jobs SET lease_expires_at=$2,updated_at=$3 WHERE id=$1 RETURNING *",[row.id,expires,now]);
   await this.#event(client,{jobId:row.id,eventType:"heartbeat",fromStatus:row.status,toStatus:row.status,attemptNumber:row.attempt_count,leaseGeneration});
   return mapJob(saved.rows[0]);
  });
 }
 async requestCancel({jobId,actorUserId,actorRole="owner"}={}){
  const id=uuid(jobId,"jobId"),actor=uuid(actorUserId,"actorUserId"),now=this.#now();
  return this.#transaction(async client=>{
   const selected=await client.query("SELECT * FROM office_processing_jobs WHERE id=$1 FOR UPDATE",[id]),row=selected.rows?.[0];
   if(!row){const e=new Error("Job not found.");e.statusCode=404;throw e;}
   if(actorRole!=="admin"&&(actorRole!=="owner"||row.owner_user_id!==actor)){const e=new Error("Job cancellation is forbidden.");e.statusCode=403;throw e;}
   if(["succeeded","failed","cancelled"].includes(row.status)){const e=new Error("Job is already terminal.");e.statusCode=409;throw e;}
   const immediate=["queued","retry_wait"].includes(row.status),status=immediate?"cancelled":row.status;
   const saved=await client.query("UPDATE office_processing_jobs SET status=$2,cancel_requested_at=$3,lease_owner=CASE WHEN $4 THEN NULL ELSE lease_owner END,lease_expires_at=CASE WHEN $4 THEN NULL ELSE lease_expires_at END,updated_at=$3 WHERE id=$1 RETURNING *",[id,status,now,immediate]);
   await this.#event(client,{jobId:id,actorUserId:actor,eventType:immediate?"cancelled":"cancel_requested",fromStatus:row.status,toStatus:status,attemptNumber:row.attempt_count,leaseGeneration:Number(row.lease_generation)});
   return mapJob(saved.rows[0]);
  });
 }
 async complete({jobId,workerId,leaseGeneration,resultDigest}={}){
  digest(resultDigest,"resultDigest");const now=this.#now();
  return this.#transaction(async client=>{
   const row=await this.#lockedLease(client,{jobId,workerId,leaseGeneration,now,allowed:["running"]});
   const status=row.cancel_requested_at?"cancelled":"succeeded";
   const saved=await client.query("UPDATE office_processing_jobs SET status=$2,result_digest=CASE WHEN $2='succeeded' THEN $3 ELSE NULL END,lease_owner=NULL,lease_expires_at=NULL,updated_at=$4 WHERE id=$1 RETURNING *",[row.id,status,resultDigest,now]);
   await this.#event(client,{jobId:row.id,eventType:status==="cancelled"?"cancelled":"completed",fromStatus:"running",toStatus:status,attemptNumber:row.attempt_count,leaseGeneration});
   return mapJob(saved.rows[0]);
  });
 }
 async fail({jobId,workerId,leaseGeneration,safeErrorCode,retryable=false,retryDelayMs=1000}={}){
  safeId(safeErrorCode,"safeErrorCode");if(typeof retryable!=="boolean")invalid("retryable must be boolean.");
  const now=this.#now();
  return this.#transaction(async client=>{
   const row=await this.#lockedLease(client,{jobId,workerId,leaseGeneration,now,allowed:["leased","running"]});
   const retry=retryable&&row.attempt_count<row.max_attempts&&!row.cancel_requested_at;
   const delay=Math.min(MAX_BACKOFF_MS,Math.max(1000,Number(retryDelayMs)||1000));
   const available= new Date(Date.parse(now)+delay).toISOString();
   const status=row.cancel_requested_at?"cancelled":retry?"retry_wait":"failed";
   const saved=await client.query("UPDATE office_processing_jobs SET status=$2,available_at=CASE WHEN $2='retry_wait' THEN $3 ELSE available_at END,lease_owner=NULL,lease_expires_at=NULL,safe_error_code=$4,updated_at=$5 WHERE id=$1 RETURNING *",[row.id,status,available,safeErrorCode,now]);
   await this.#event(client,{jobId:row.id,eventType:status==="retry_wait"?"retry_scheduled":status==="cancelled"?"cancelled":"failed",fromStatus:row.status,toStatus:status,attemptNumber:row.attempt_count,leaseGeneration,metadata:{safeErrorCode}});
   return mapJob(saved.rows[0]);
  });
 }
 async expireLeases({limit=50}={}){
  if(!Number.isInteger(limit)||limit<1||limit>100)invalid("limit must be between 1 and 100.");
  const now=this.#now();
  return this.#transaction(async client=>{
   const selected=await client.query("SELECT * FROM office_processing_jobs WHERE status IN ('leased','running') AND lease_expires_at <= $1 ORDER BY lease_expires_at FOR UPDATE SKIP LOCKED LIMIT $2",[now,limit]);
   const results=[];
   for(const row of selected.rows??[]){
    const retry=!row.cancel_requested_at&&row.attempt_count<row.max_attempts;
    const status=row.cancel_requested_at?"cancelled":retry?"retry_wait":"failed";
    const available=new Date(Date.parse(now)+Math.min(MAX_BACKOFF_MS,5000*row.attempt_count)).toISOString();
    const saved=await client.query("UPDATE office_processing_jobs SET status=$2,available_at=CASE WHEN $2='retry_wait' THEN $3 ELSE available_at END,lease_owner=NULL,lease_expires_at=NULL,safe_error_code='worker_lease_expired',updated_at=$4 WHERE id=$1 RETURNING *",[row.id,status,available,now]);
    await this.#event(client,{jobId:row.id,eventType:"lease_expired",fromStatus:row.status,toStatus:status,attemptNumber:row.attempt_count,leaseGeneration:Number(row.lease_generation),metadata:{recovered:true}});
    results.push(mapJob(saved.rows[0]));
   }
   return results;
  });
 }
 async getForOwner({jobId,ownerUserId}={}){
  const id=uuid(jobId,"jobId"),owner=uuid(ownerUserId,"ownerUserId");
  const result=await this.pool.query("SELECT * FROM office_processing_jobs WHERE id=$1 AND owner_user_id=$2 LIMIT 1",[id,owner]);
  return result.rows?.[0]?mapJob(result.rows[0]):null;
 }
 async listEventsForOwner({jobId,ownerUserId,limit=50}={}){
  const id=uuid(jobId,"jobId"),owner=uuid(ownerUserId,"ownerUserId");
  if(!Number.isInteger(limit)||limit<1||limit>100)invalid("limit must be between 1 and 100.");
  const result=await this.pool.query("SELECT e.id,e.event_type,e.from_status,e.to_status,e.attempt_number,e.lease_generation,e.safe_metadata,e.created_at FROM office_processing_job_events e JOIN office_processing_jobs j ON j.id=e.job_id WHERE e.job_id=$1 AND j.owner_user_id=$2 ORDER BY e.created_at DESC,e.id DESC LIMIT $3",[id,owner,limit]);
  return Object.freeze((result.rows??[]).map(r=>Object.freeze({eventType:r.event_type,fromStatus:r.from_status,toStatus:r.to_status,attemptNumber:r.attempt_number,leaseGeneration:Number(r.lease_generation),safeMetadata:Object.freeze({...r.safe_metadata}),createdAt:new Date(r.created_at).toISOString()})));
 }
}
