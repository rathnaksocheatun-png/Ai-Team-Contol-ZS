import { randomUUID } from "node:crypto";
import { isTrustedProviderFailureEvidence } from "./provider-failure-evidence.mjs";
import { isTrustedOrchestratorProviderFailureBinding } from "./provider-failure-orchestrator-binding.mjs";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES=new Set(["planner","developer","reviewer","coordinator"]);
const MAX_LEASE_MS=120000;
const ownerId=v=>{if(typeof v!=="string"||!UUID.test(v))throw new TypeError("userId must be a UUID.");return v;};
const uuid=(v,n)=>{if(typeof v!=="string"||!UUID.test(v))throw new TypeError(n+" must be a UUID.");return v;};
const text=(v,n,max=128,min=1)=>{if(typeof v!=="string"||v.trim().length<min||v.length>max)throw new TypeError(n+" is invalid.");return v.trim();};
const digest=v=>{if(typeof v!=="string"||!/^[a-f0-9]{64}$/i.test(v))throw new TypeError("outputDigest must be a SHA-256 hex digest.");return v.toLowerCase();};
const map=r=>Object.freeze({
 id:r.id,executionRunId:r.execution_run_id,userId:r.user_id,stageId:r.stage_id,
 sequenceNo:r.sequence_no,role:r.role,providerProfileId:r.provider_profile_id,
 idempotencyKey:r.idempotency_key,status:r.status,attemptCount:r.attempt_count,
 maxAttempts:r.max_attempts,maxProviderFailovers:r.max_provider_failovers??1,providerFailoverCount:r.provider_failover_count??0,workerId:r.worker_id??null,leaseToken:r.lease_token??null,
 leaseExpiresAt:r.lease_expires_at?new Date(r.lease_expires_at).toISOString():null,
 resultRef:r.result_ref??null,outputDigest:r.output_digest??null,
 checkpointId:r.checkpoint_id??null,createdAt:new Date(r.created_at).toISOString(),
 startedAt:r.started_at?new Date(r.started_at).toISOString():null,
 completedAt:r.completed_at?new Date(r.completed_at).toISOString():null,
 updatedAt:new Date(r.updated_at).toISOString()
});

export class PostgresExecutionStageStore {
 constructor({pool}) {
  if(!pool||typeof pool.query!=="function"||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool with transaction support is required.");
  this.pool=pool;
 }

 async createStages({executionRunId,userId,stages}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId);
  if(!Array.isArray(stages)||stages.length<1||stages.length>32)throw new TypeError("Between 1 and 32 stages are required.");
  const normalized=stages.map((s,i)=>{
   if(!s||!ROLES.has(s.role))throw new TypeError("Stage role is invalid.");
   if(!Number.isSafeInteger(s.sequenceNo)||s.sequenceNo<1)throw new TypeError("sequenceNo is invalid.");
   return {id:randomUUID(),stageId:text(s.stageId,"stageId"),sequenceNo:s.sequenceNo,role:s.role,
    profileId:uuid(s.providerProfileId,"providerProfileId"),
    idempotencyKey:text(s.idempotencyKey,"idempotencyKey",128,16),
    maxAttempts:s.maxAttempts??2,maxProviderFailovers:s.maxProviderFailovers??1};
  });
  if(new Set(normalized.map(s=>s.stageId)).size!==normalized.length||
     new Set(normalized.map(s=>s.sequenceNo)).size!==normalized.length||
     new Set(normalized.map(s=>s.idempotencyKey)).size!==normalized.length||
     normalized.some(s=>!Number.isInteger(s.maxAttempts)||s.maxAttempts<1||s.maxAttempts>5||!Number.isInteger(s.maxProviderFailovers)||s.maxProviderFailovers<0||s.maxProviderFailovers>4))
    throw new TypeError("Stage IDs, sequence numbers and idempotency keys must be unique; maxAttempts must be 1 to 5 and maxProviderFailovers must be 0 to 4.");
  normalized.sort((a,b)=>a.sequenceNo-b.sequenceNo);
  const c=await this.pool.connect();
  try {
   await c.query("BEGIN");
   const runRow=await c.query("SELECT id FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status IN ('queued','running') AND expires_at>now() FOR UPDATE",[run,owner]);
   if(!runRow.rows?.length)throw new Error("Execution run is not owned, active, and unexpired.");
   for(const s of normalized){
    const profile=await c.query("SELECT id FROM provider_profiles WHERE id=$1 AND user_id=$2 AND enabled=true AND status='ready'",[s.profileId,owner]);
    if(!profile.rows?.length)throw new Error("Stage provider profile is not owned, enabled, and ready.");
    await c.query("INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,max_attempts,max_provider_failovers) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
     [s.id,run,owner,s.stageId,s.sequenceNo,s.role,s.profileId,s.idempotencyKey,s.maxAttempts,s.maxProviderFailovers]);
   }
   const saved=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 ORDER BY sequence_no",[run,owner]);
   await c.query("COMMIT");
   return (saved.rows??[]).map(map);
  } catch(e){try{await c.query("ROLLBACK");}catch{}throw e;} finally{c.release();}
 }

 async claimStage() {
  throw new Error("Legacy stage claiming is disabled; use claimStageAttempt so every execution is recorded in the durable attempt ledger.");
 }


 async claimStageAttempt({executionRunId,userId,stageId,workerId,idempotencyKey,leaseMs=MAX_LEASE_MS}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId);
  const stageIdValue=text(stageId,"stageId"),worker=text(workerId,"workerId"),key=text(idempotencyKey,"idempotencyKey",128,16);
  if(!Number.isInteger(leaseMs)||leaseMs<1000||leaseMs>MAX_LEASE_MS)throw new RangeError("leaseMs must be between 1 and 120 seconds.");
  const attemptId=randomUUID(),leaseToken=randomUUID(),c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const runRow=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status='running' AND expires_at>now() FOR UPDATE",[run,owner]);
   if(!runRow.rows?.length)throw new Error("Run is not active or has expired for a stage attempt.");

   const stageResult=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 FOR UPDATE",[run,owner,stageIdValue]);
   const stage=stageResult.rows?.[0];
   if(!stage||!["pending","failed","running"].includes(stage.status))throw new Error("Logical stage is not eligible for an attempt.");
   const earlier=await c.query("SELECT 1 FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND sequence_no<$3 AND status<>'completed' LIMIT 1",[run,owner,stage.sequence_no]);
   if(earlier.rows?.length)throw new Error("Earlier stages must be completed first.");
   const replay=await c.query("SELECT id,execution_run_id,stage_id,attempt_number,role,provider_profile_id,billing_mode,attempt_kind,retry_of_attempt_id,status,worker_id,lease_token,lease_expires_at,(status='running' AND lease_expires_at>now()) AS lease_active FROM task_execution_stage_attempts WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE",[owner,key]);
   if(replay.rows?.length){
    const prior=replay.rows[0];
    if(prior.execution_run_id!==run||prior.stage_id!==stageIdValue||prior.worker_id!==worker||prior.status!=="running"||prior.lease_active!==true)throw new Error("Idempotency key was already used by a different or terminal provider attempt.");
    await c.query("COMMIT");
    return Object.freeze({id:prior.id,executionRunId:run,userId:owner,stageId:stageIdValue,attemptNumber:prior.attempt_number,role:prior.role,providerProfileId:prior.provider_profile_id,billingMode:prior.billing_mode,attemptKind:prior.attempt_kind,retryOfAttemptId:prior.retry_of_attempt_id??null,status:"running",workerId:worker,leaseToken:prior.lease_token,leaseExpiresAt:new Date(prior.lease_expires_at).toISOString()});
   }
   const latestResult=await c.query("SELECT *, (lease_expires_at>now()) AS lease_active FROM task_execution_stage_attempts WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE",[run,owner,stageIdValue]);
   let previous=latestResult.rows?.[0]??null,attemptKind="initial";
   if(previous){
    if(previous.status==="running"){
     if(previous.lease_active===true)throw new Error("A provider attempt is already running with an unexpired lease.");
     const abandoned=await c.query("UPDATE task_execution_stage_attempts SET status='abandoned',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,finished_at=now(),updated_at=now() WHERE id=$1 AND status='running' AND lease_expires_at<=now() RETURNING id",[previous.id]);
     if(!abandoned.rows?.length)throw new Error("Expired provider attempt changed before lease reclaim.");
     attemptKind="lease_reclaim";
    }else if(previous.status==="failed"){
     if(stage.provider_failover_count>=stage.max_provider_failovers)throw new Error("Logical stage has exhausted its separate provider failover budget.");
     const processed=await c.query("SELECT id FROM task_provider_failover_outbox WHERE failed_attempt_id=$1 AND execution_run_id=$2 AND user_id=$3 AND status='processed' LIMIT 1",[previous.id,run,owner]);
     if(!processed.rows?.length)throw new Error("A failed provider attempt can only retry after its failover event is processed.");
     attemptKind="provider_failover";
    }else if(previous.status==="abandoned"){
     attemptKind="lease_reclaim";
    }else{
     throw new Error("Latest provider attempt is terminal and does not permit another retry.");
    }
   }else if(stage.status!=="pending"||stage.attempt_count!==0){
    throw new Error("A logical stage with prior execution state requires a durable attempt record.");
   }
   const attemptNumber=previous?previous.attempt_number+1:1;
   if(attemptNumber>stage.max_attempts||attemptNumber>5)throw new Error("Logical stage has exhausted its bounded provider-attempt budget.");
   const assignmentResult=await c.query("SELECT active_profile_id,billing_mode FROM task_provider_assignments WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 FOR UPDATE",[run,owner,stage.role]);
   const assignment=assignmentResult.rows?.[0];
   if(!assignment)throw new Error("An explicit provider assignment is required before claiming a stage attempt.");
   const profileResult=await c.query("SELECT id,billing_mode FROM provider_profiles WHERE id=$1 AND user_id=$2 AND enabled=true AND status='ready'",[assignment.active_profile_id,owner]);
   const profile=profileResult.rows?.[0];
   if(!profile||profile.billing_mode!==assignment.billing_mode)throw new Error("Active provider profile is not ready in the assignment's explicit billing mode.");
   const inserted=await c.query("INSERT INTO task_execution_stage_attempts(id,execution_run_id,user_id,stage_id,attempt_number,role,provider_profile_id,billing_mode,attempt_kind,retry_of_attempt_id,idempotency_key,status,worker_id,lease_token,lease_expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'running',$12,$13,LEAST(now()+($14::int * interval '1 millisecond'),(SELECT expires_at FROM task_execution_runs WHERE id=$2 AND user_id=$3))) RETURNING *",[attemptId,run,owner,stageIdValue,attemptNumber,stage.role,profile.id,assignment.billing_mode,attemptKind,previous?.id??null,key,worker,leaseToken,leaseMs]);
   if(!inserted.rows?.length)throw new Error("Provider attempt could not be created.");
   const updated=await c.query("UPDATE task_execution_stages SET status='running',provider_profile_id=$4,attempt_count=$5,provider_failover_count=provider_failover_count+CASE WHEN $9='provider_failover' THEN 1 ELSE 0 END,worker_id=$6,lease_token=$7,lease_expires_at=$8,result_ref=NULL,output_digest=NULL,checkpoint_id=NULL,completed_at=NULL,started_at=COALESCE(started_at,now()),updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status IN ('pending','failed','running') RETURNING *",[run,owner,stageIdValue,profile.id,attemptNumber,worker,leaseToken,inserted.rows[0].lease_expires_at,attemptKind]);
   if(!updated.rows?.length)throw new Error("Logical stage changed before provider attempt claim.");
   await c.query("COMMIT");
   return Object.freeze({id:attemptId,executionRunId:run,userId:owner,stageId:stageIdValue,attemptNumber,role:stage.role,providerProfileId:profile.id,billingMode:assignment.billing_mode,attemptKind,retryOfAttemptId:previous?.id??null,status:"running",workerId:worker,leaseToken,leaseExpiresAt:new Date(inserted.rows[0].lease_expires_at).toISOString()});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }

 async renewStageAttemptLease({executionRunId,userId,stageId,attemptId,workerId,leaseToken,leaseMs=MAX_LEASE_MS}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId),stageIdValue=text(stageId,"stageId");
  const attempt=uuid(attemptId,"attemptId"),worker=text(workerId,"workerId"),token=uuid(leaseToken,"leaseToken");
  if(!Number.isInteger(leaseMs)||leaseMs<1000||leaseMs>MAX_LEASE_MS)throw new RangeError("leaseMs must be between 1 and 120 seconds.");
  const c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const runRow=await c.query("SELECT status,expires_at FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status='running' AND expires_at>now() FOR UPDATE",[run,owner]);
   const activeRun=runRow.rows?.[0];
   if(!activeRun)throw new Error("Run is not active or has expired; cancellation prevents lease renewal.");
   const stageResult=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' FOR UPDATE",[run,owner,stageIdValue]);
   const stage=stageResult.rows?.[0];
   if(!stage||stage.worker_id!==worker||stage.lease_token!==token||!stage.lease_expires_at)throw new Error("Logical stage lease is stale, expired, superseded, or mismatched.");
   const attemptResult=await c.query("SELECT * FROM task_execution_stage_attempts WHERE id=$1 AND execution_run_id=$2 AND user_id=$3 AND stage_id=$4 AND status='running' AND worker_id=$5 AND lease_token=$6 AND lease_expires_at>now() FOR UPDATE",[attempt,run,owner,stageIdValue,worker,token]);
   const current=attemptResult.rows?.[0];
   if(!current||current.provider_profile_id!==stage.provider_profile_id)throw new Error("Provider attempt lease is stale, expired, superseded, or mismatched.");
   const assignment=await c.query("SELECT active_profile_id,billing_mode FROM task_provider_assignments WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 FOR UPDATE",[run,owner,stage.role]);
   if(!assignment.rows?.length||assignment.rows[0].active_profile_id!==current.provider_profile_id||assignment.rows[0].billing_mode!==current.billing_mode)throw new Error("Provider assignment changed before this attempt lease could be renewed.");
   const renewed=await c.query("UPDATE task_execution_stage_attempts SET lease_expires_at=LEAST(now()+($7::int * interval '1 millisecond'),$8::timestamptz),updated_at=now() WHERE id=$1 AND execution_run_id=$2 AND user_id=$3 AND stage_id=$4 AND status='running' AND worker_id=$5 AND lease_token=$6 AND lease_expires_at>now() RETURNING lease_expires_at",[attempt,run,owner,stageIdValue,worker,token,leaseMs,activeRun.expires_at]);
   if(!renewed.rows?.length)throw new Error("Provider attempt lease expired or changed before renewal.");
   const leaseExpiresAt=new Date(renewed.rows[0].lease_expires_at).toISOString();
   const savedStage=await c.query("UPDATE task_execution_stages SET lease_expires_at=$7,updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() AND EXISTS (SELECT 1 FROM task_execution_stage_attempts a WHERE a.id=$6 AND a.execution_run_id=$1 AND a.user_id=$2 AND a.stage_id=$3 AND a.status='running' AND a.worker_id=$4 AND a.lease_token=$5) RETURNING id",[run,owner,stageIdValue,worker,token,attempt,leaseExpiresAt]);
   if(!savedStage.rows?.length)throw new Error("Logical stage lease expired or changed before renewal.");
   await c.query("COMMIT");
   return Object.freeze({attemptId:attempt,executionRunId:run,userId:owner,stageId:stageIdValue,workerId:worker,leaseExpiresAt});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }

 async completeStageAttempt({executionRunId,userId,stageId,attemptId,workerId,leaseToken,resultRef,outputDigest}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId),stageIdValue=text(stageId,"stageId");
  const attempt=uuid(attemptId,"attemptId"),worker=text(workerId,"workerId"),token=uuid(leaseToken,"leaseToken");
  const ref=text(resultRef,"resultRef",512),hash=digest(outputDigest),checkpointId=randomUUID(),c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const runRow=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status='running' AND expires_at>now() FOR UPDATE",[run,owner]);
   if(!runRow.rows?.length)throw new Error("Run is not active or has expired; cancellation prevents attempt completion.");
   const stageResult=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' FOR UPDATE",[run,owner,stageIdValue]);
   const stage=stageResult.rows?.[0];
   if(!stage)throw new Error("Logical stage is not running.");
   const attemptResult=await c.query("SELECT * FROM task_execution_stage_attempts WHERE id=$1 AND execution_run_id=$2 AND user_id=$3 AND stage_id=$4 AND status='running' AND worker_id=$5 AND lease_token=$6 AND lease_expires_at>now() FOR UPDATE",[attempt,run,owner,stageIdValue,worker,token]);
   const current=attemptResult.rows?.[0];
   if(!current||current.provider_profile_id!==stage.provider_profile_id)throw new Error("Provider attempt lease is stale, expired, superseded, or mismatched.");
   const assignment=await c.query("SELECT active_profile_id,billing_mode FROM task_provider_assignments WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 FOR UPDATE",[run,owner,stage.role]);
   if(!assignment.rows?.length||assignment.rows[0].active_profile_id!==current.provider_profile_id||assignment.rows[0].billing_mode!==current.billing_mode)throw new Error("Provider assignment changed before this attempt completed.");
   const savedAttempt=await c.query("UPDATE task_execution_stage_attempts SET status='succeeded',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,result_ref=$2,output_digest=$3,checkpoint_id=$4,finished_at=now(),updated_at=now() WHERE id=$1 AND status='running' RETURNING *",[attempt,ref,hash,checkpointId]);
   if(!savedAttempt.rows?.length)throw new Error("Provider attempt changed before completion.");
   const savedStage=await c.query("UPDATE task_execution_stages SET status='completed',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,result_ref=$4,output_digest=$5,checkpoint_id=$6,completed_at=now(),updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$7 AND lease_token=$8 AND lease_expires_at>now() RETURNING *",[run,owner,stageIdValue,ref,hash,checkpointId,worker,token]);
   if(!savedStage.rows?.length)throw new Error("Logical stage lease changed before completion.");
   await c.query("COMMIT");
   return Object.freeze({attempt:Object.freeze({id:attempt,status:"succeeded",attemptNumber:current.attempt_number,providerProfileId:current.provider_profile_id}),stage:map(savedStage.rows[0]),checkpoint:Object.freeze({id:checkpointId,executionRunId:run,userId:owner,stageId:stageIdValue,outputDigest:hash})});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }


 async failStageAttempt({executionRunId,userId,stageId,attemptId,workerId,leaseToken,failureCategory="provider_error"}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId),stageIdValue=text(stageId,"stageId");
  const attempt=uuid(attemptId,"attemptId"),worker=text(workerId,"workerId"),token=uuid(leaseToken,"leaseToken");
  if(!new Set(["provider_error","worker_lease_expired"]).has(failureCategory))throw new TypeError("Only non-failover terminal failure categories are accepted.");
  const c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const runRow=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status='running' AND expires_at>now() FOR UPDATE",[run,owner]);
   if(!runRow.rows?.length)throw new Error("Run is not active or has expired; cancellation prevents attempt failure recording.");
   const stageResult=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() FOR UPDATE",[run,owner,stageIdValue,worker,token]);
   const stage=stageResult.rows?.[0];
   if(!stage)throw new Error("Logical stage lease is stale, expired, cancelled, or owned by another worker.");
   const attemptResult=await c.query("SELECT * FROM task_execution_stage_attempts WHERE id=$1 AND execution_run_id=$2 AND user_id=$3 AND stage_id=$4 AND status='running' AND worker_id=$5 AND lease_token=$6 AND lease_expires_at>now() FOR UPDATE",[attempt,run,owner,stageIdValue,worker,token]);
   const current=attemptResult.rows?.[0];
   if(!current||current.provider_profile_id!==stage.provider_profile_id)throw new Error("Durable provider attempt lease is stale, expired, superseded, or mismatched.");
   const assignment=await c.query("SELECT active_profile_id,billing_mode FROM task_provider_assignments WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 FOR UPDATE",[run,owner,stage.role]);
   if(!assignment.rows?.length||assignment.rows[0].active_profile_id!==current.provider_profile_id||assignment.rows[0].billing_mode!==current.billing_mode)throw new Error("Provider assignment changed before this attempt failure could be recorded.");
   const failedAttempt=await c.query("UPDATE task_execution_stage_attempts SET status='failed',failure_category=$2,worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,finished_at=now(),updated_at=now() WHERE id=$1 AND status='running' RETURNING id,attempt_number",[attempt,failureCategory]);
   if(!failedAttempt.rows?.length)throw new Error("Provider attempt changed before failure could be recorded.");
   const failedStage=await c.query("UPDATE task_execution_stages SET status='failed',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() RETURNING stage_id",[run,owner,stageIdValue,worker,token]);
   if(!failedStage.rows?.length)throw new Error("Logical stage lease changed before failure could be recorded.");
   await c.query("COMMIT");
   return Object.freeze({attempt:Object.freeze({id:attempt,status:"failed",attemptNumber:failedAttempt.rows[0].attempt_number,failureCategory}),stageId:stageIdValue,status:"failed"});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }

 async completeStage() {
  throw new Error("Legacy stage completion is disabled; use completeStageAttempt so attempt result and logical checkpoint commit atomically.");
 }


 async failStageWithProviderEvidence({executionRunId,userId,stageId,workerId,leaseToken,failoverIntent}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId);
  const stage=text(stageId,"stageId"),worker=text(workerId,"workerId"),token=uuid(leaseToken,"leaseToken");
  if(!failoverIntent||!isTrustedProviderFailureEvidence(failoverIntent.evidence))throw new Error("Provider failure requires trusted adapter evidence.");
  const intentBinding=failoverIntent.binding;
  if(!isTrustedOrchestratorProviderFailureBinding(intentBinding))throw new Error("Provider failure requires a trusted orchestrator execution binding.");
  const evidence=failoverIntent.evidence;
  if(!new Set(["rate_limited","quota_exceeded"]).has(evidence.category)||evidence.category!==failoverIntent.reason)throw new Error("Provider failure evidence category does not match the failover reason.");
  if(evidence.userId!==owner||!new Set(["free_tier","paid"]).has(evidence.billingMode)||!Number.isInteger(evidence.httpStatus)||evidence.httpStatus<400||evidence.httpStatus>599)throw new Error("Provider failure evidence owner, billing mode, or HTTP status is invalid.");
  if(!Number.isSafeInteger(failoverIntent.expectedAssignmentVersion)||failoverIntent.expectedAssignmentVersion<1)throw new TypeError("Failover intent expectedAssignmentVersion is invalid.");
  const nextProfileId=uuid(failoverIntent.nextProfileId,"failoverIntent.nextProfileId");
  const correlationId=text(failoverIntent.correlationId,"failoverIntent.correlationId",128);
  if(intentBinding.userId!==owner||intentBinding.executionRunId!==run||intentBinding.stageId!==stage||intentBinding.evidenceId!==evidence.evidenceId||intentBinding.reason!==failoverIntent.reason||intentBinding.assignmentVersion!==failoverIntent.expectedAssignmentVersion||intentBinding.nextProfileId!==nextProfileId||intentBinding.correlationId!==correlationId||intentBinding.providerProfileId!==evidence.profileId||intentBinding.providerId!==evidence.providerId||intentBinding.role!==evidence.role||intentBinding.billingMode!==evidence.billingMode)throw new Error("Orchestrator failure binding does not match the provider evidence and requested execution.");
  const c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const runRow=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status='running' AND expires_at>now() FOR UPDATE",[run,owner]);
   if(!runRow.rows?.length)throw new Error("Run is not active or has expired; cancellation prevents provider failover.");
   const approval=await c.query("SELECT r.task_id,r.plan_sha256,r.github_account_id,r.repository_id,t.plan_sha256 AS task_plan_sha256,t.status AS task_status,a.id AS approval_id,a.plan_sha256 AS approved_plan_sha256 FROM task_execution_runs r JOIN tasks t ON t.id=r.task_id AND t.user_id=r.user_id JOIN task_approvals a ON a.task_id=t.id AND a.user_id=t.user_id WHERE r.id=$1 AND r.user_id=$2 AND a.invalidated_at IS NULL AND a.expires_at>now() AND a.github_account_id=r.github_account_id AND a.repository_id=r.repository_id AND a.plan_sha256=r.plan_sha256 AND t.plan_sha256=r.plan_sha256 AND t.status IN ('approved','queued','running') FOR UPDATE OF r,t,a",[run,owner]);
   const binding=approval.rows?.[0];
   if(!binding)throw new Error("An active approval matching the exact task, owner, GitHub account, repository, and plan digest is required for failover.");
   if(intentBinding.taskId!==binding.task_id||intentBinding.planDigest!==binding.approved_plan_sha256)throw new Error("Orchestrator failure binding does not match the active approved task plan.");
   const claimed=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() FOR UPDATE",[run,owner,stage,worker,token]);
   const failed=claimed.rows?.[0];
   if(!failed)throw new Error("Provider failure stage lease is stale, expired, cancelled, or owned by another worker.");
   const attemptResult=await c.query("SELECT id,attempt_number,provider_profile_id,billing_mode FROM task_execution_stage_attempts WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() FOR UPDATE",[run,owner,stage,worker,token]);
   const attempt=attemptResult.rows?.[0];
   if(!attempt)throw new Error("A current durable provider attempt with the matching worker lease is required.");
   if(intentBinding.attemptId!==attempt.id)throw new Error("Orchestrator failure binding does not match the current durable attempt.");
   if(attempt.provider_profile_id!==failed.provider_profile_id||attempt.role&&attempt.role!==failed.role)throw new Error("Durable attempt does not match the claimed logical stage.");
   if(failed.role!==evidence.role||failed.provider_profile_id!==evidence.profileId)throw new Error("Provider failure evidence does not match the claimed stage role and profile.");
   if(intentBinding.providerProfileId!==failed.provider_profile_id||intentBinding.role!==failed.role)throw new Error("Orchestrator failure binding does not match the claimed stage.");
   const sourceProfile=await c.query("SELECT provider_id,billing_mode FROM provider_profiles WHERE id=$1 AND user_id=$2 AND enabled=true AND status='ready'",[failed.provider_profile_id,owner]);
   const source=sourceProfile.rows?.[0];
   if(!source||source.provider_id!==evidence.providerId||source.billing_mode!==evidence.billingMode)throw new Error("Provider failure evidence does not match the owned source profile and billing mode.");
   if(intentBinding.providerId!==source.provider_id||intentBinding.billingMode!==source.billing_mode)throw new Error("Orchestrator failure binding does not match the source provider and billing mode.");
   const assignment=await c.query("SELECT version,active_profile_id,billing_mode FROM task_provider_assignments WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 FOR UPDATE",[run,owner,failed.role]);
   const assigned=assignment.rows?.[0];
   if(!assigned||assigned.version!==failoverIntent.expectedAssignmentVersion||assigned.active_profile_id!==failed.provider_profile_id||assigned.billing_mode!==evidence.billingMode)throw new Error("Provider failure does not match the current active assignment version and billing mode.");
   if(intentBinding.assignmentVersion!==assigned.version)throw new Error("Orchestrator failure binding has a stale provider assignment version.");
   const checkpoint=await c.query("SELECT stage_id,checkpoint_id FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 AND provider_profile_id=$4 AND status='completed' AND checkpoint_id IS NOT NULL AND sequence_no<$5 ORDER BY sequence_no DESC LIMIT 1 FOR SHARE",[run,owner,failed.role,failed.provider_profile_id,failed.sequence_no]);
   const safe=checkpoint.rows?.[0];
   if(!safe)throw new Error("No prior completed checkpoint exists for this role and source provider; failover is not safe.");
   if(intentBinding.checkpointId!==safe.checkpoint_id)throw new Error("Orchestrator failure binding does not match the prior safe checkpoint.");
   const marked=await c.query("UPDATE task_execution_stages SET status='failed',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() RETURNING stage_id",[run,owner,stage,worker,token]);
   if(!marked.rows?.length)throw new Error("Provider failure stage lease changed before it could be recorded.");
   const attemptMarked=await c.query("UPDATE task_execution_stage_attempts SET status='failed',failure_category=$2,failure_evidence_id=$3,worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,finished_at=now(),updated_at=now() WHERE id=$1 AND status='running' RETURNING id",[attempt.id,failoverIntent.reason,evidence.evidenceId]);
   if(!attemptMarked.rows?.length)throw new Error("Durable provider attempt changed before failure could be committed.");
   const eventId=randomUUID();
   await c.query("INSERT INTO task_provider_failover_outbox(id,execution_run_id,user_id,role,stage_id,checkpoint_id,expected_assignment_version,next_profile_id,reason_code,correlation_id,evidence_id,evidence_provider_id,evidence_profile_id,evidence_billing_mode,evidence_category,evidence_http_status,evidence_observed_at,approval_id,approved_plan_sha256,failed_stage_id,failed_attempt_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)",[eventId,run,owner,failed.role,safe.stage_id,safe.checkpoint_id,failoverIntent.expectedAssignmentVersion,nextProfileId,failoverIntent.reason,correlationId,evidence.evidenceId,evidence.providerId,evidence.profileId,evidence.billingMode,evidence.category,evidence.httpStatus,evidence.observedAt,binding.approval_id,binding.approved_plan_sha256,stage,attempt.id]);
   await c.query("COMMIT");
   return Object.freeze({failedStageId:stage,checkpoint:Object.freeze({stageId:safe.stage_id,id:safe.checkpoint_id}),outboxEvent:Object.freeze({id:eventId,status:"pending",correlationId})});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }

 async verifyCheckpoint({executionRunId,userId,stageId,checkpointId,outputDigest}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId),stage=text(stageId,"stageId"),checkpoint=uuid(checkpointId,"checkpointId"),hash=digest(outputDigest);
  const r=await this.pool.query("SELECT 1 FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND checkpoint_id=$4 AND output_digest=$5 AND status='completed' LIMIT 1",[run,owner,stage,checkpoint,hash]);
  return Boolean(r.rows?.length);
 }

 async cancelIncompleteStages({executionRunId,userId}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId),c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const state=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 FOR UPDATE",[run,owner]);
   if(!state.rows?.length||!["cancelling","cancelled"].includes(state.rows[0].status))throw new Error("Run cancellation must be recorded before cancelling stages.");
   await c.query("UPDATE task_execution_stage_attempts a SET status='cancelled',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,finished_at=now(),updated_at=now() FROM task_execution_stages s WHERE a.execution_run_id=$1 AND a.user_id=$2 AND a.stage_id=s.stage_id AND s.execution_run_id=$1 AND s.user_id=$2 AND s.status='running' AND a.status='running'",[run,owner]);
   const r=await c.query("UPDATE task_execution_stages SET status='cancelled',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND status IN ('pending','running') RETURNING stage_id",[run,owner]);
   await c.query("COMMIT");
   return Object.freeze({cancelledCount:r.rows?.length??0});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }

 async getProviderFailureBindingContext({executionRunId,userId,stageId,attemptId,workerId,leaseToken}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId),stage=text(stageId,"stageId");
  const attempt=uuid(attemptId,"attemptId"),worker=text(workerId,"workerId"),token=uuid(leaseToken,"leaseToken");
  const result=await this.pool.query(`
   SELECT r.task_id,r.plan_sha256,
    a.id AS approval_id,a.plan_sha256 AS approved_plan_sha256,
    s.stage_id,s.role,s.sequence_no,s.provider_profile_id,
    sa.id AS attempt_id,sa.billing_mode,
    pp.provider_id,pa.version AS assignment_version,
    cp.stage_id AS checkpoint_stage_id,cp.checkpoint_id
   FROM task_execution_runs r
   JOIN tasks t ON t.id=r.task_id AND t.user_id=r.user_id
   JOIN task_approvals a ON a.task_id=t.id AND a.user_id=t.user_id
   JOIN task_execution_stages s ON s.execution_run_id=r.id AND s.user_id=r.user_id AND s.stage_id=$3
   JOIN task_execution_stage_attempts sa ON sa.execution_run_id=r.id AND sa.user_id=r.user_id AND sa.stage_id=s.stage_id
   JOIN provider_profiles pp ON pp.id=sa.provider_profile_id AND pp.user_id=r.user_id
   JOIN task_provider_assignments pa ON pa.execution_run_id=r.id AND pa.user_id=r.user_id AND pa.role=s.role
   LEFT JOIN LATERAL (
    SELECT prior.stage_id,prior.checkpoint_id
    FROM task_execution_stages prior
    WHERE prior.execution_run_id=r.id AND prior.user_id=r.user_id
     AND prior.role=s.role AND prior.provider_profile_id=s.provider_profile_id
     AND prior.status='completed' AND prior.checkpoint_id IS NOT NULL
     AND prior.sequence_no<s.sequence_no
    ORDER BY prior.sequence_no DESC LIMIT 1
   ) cp ON TRUE
   WHERE r.id=$1 AND r.user_id=$2 AND r.status='running' AND r.expires_at>now()
    AND a.invalidated_at IS NULL AND a.expires_at>now()
    AND a.github_account_id=r.github_account_id AND a.repository_id=r.repository_id
    AND a.plan_sha256=r.plan_sha256 AND t.plan_sha256=r.plan_sha256
    AND t.status IN ('approved','queued','running')
    AND s.status='running' AND s.worker_id=$5 AND s.lease_token=$6 AND s.lease_expires_at>now()
    AND sa.id=$4 AND sa.status='running' AND sa.worker_id=$5 AND sa.lease_token=$6 AND sa.lease_expires_at>now()
    AND sa.provider_profile_id=s.provider_profile_id
    AND pp.enabled=true AND pp.status='ready'
    AND pa.active_profile_id=sa.provider_profile_id AND pa.billing_mode=sa.billing_mode
   LIMIT 1
  `,[run,owner,stage,attempt,worker,token]);
  const row=result.rows?.[0];
  if(!row)throw new Error("No active owner-scoped approved stage attempt and provider assignment match the failure context.");
  return Object.freeze({
   userId:owner,executionRunId:run,taskId:row.task_id,planDigest:row.approved_plan_sha256,
   approvalId:row.approval_id,stageId:row.stage_id,role:row.role,sequenceNo:row.sequence_no,
   attemptId:row.attempt_id,providerProfileId:row.provider_profile_id,providerId:row.provider_id,
   billingMode:row.billing_mode,assignmentVersion:row.assignment_version,
   checkpoint:row.checkpoint_id?Object.freeze({stageId:row.checkpoint_stage_id,id:row.checkpoint_id}):null
  });
 }

 async listForRun({executionRunId,userId}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId);
  const r=await this.pool.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 ORDER BY sequence_no LIMIT 32",[run,owner]);
  return (r.rows??[]).map(map);
 }
}
