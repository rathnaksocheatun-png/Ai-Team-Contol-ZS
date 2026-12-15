import { randomUUID } from "node:crypto";
import { isTrustedProviderFailureEvidence } from "./provider-failure-evidence.mjs";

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
 maxAttempts:r.max_attempts,workerId:r.worker_id??null,leaseToken:r.lease_token??null,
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
    maxAttempts:s.maxAttempts??2};
  });
  if(new Set(normalized.map(s=>s.stageId)).size!==normalized.length||
     new Set(normalized.map(s=>s.sequenceNo)).size!==normalized.length||
     new Set(normalized.map(s=>s.idempotencyKey)).size!==normalized.length||
     normalized.some(s=>!Number.isInteger(s.maxAttempts)||s.maxAttempts<1||s.maxAttempts>5))
    throw new TypeError("Stage IDs, sequence numbers and idempotency keys must be unique; maxAttempts must be 1 to 5.");
  normalized.sort((a,b)=>a.sequenceNo-b.sequenceNo);
  const c=await this.pool.connect();
  try {
   await c.query("BEGIN");
   const runRow=await c.query("SELECT id FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status IN ('queued','running') AND expires_at>now() FOR UPDATE",[run,owner]);
   if(!runRow.rows?.length)throw new Error("Execution run is not owned, active, and unexpired.");
   for(const s of normalized){
    const profile=await c.query("SELECT id FROM provider_profiles WHERE id=$1 AND user_id=$2 AND enabled=true AND status='ready'",[s.profileId,owner]);
    if(!profile.rows?.length)throw new Error("Stage provider profile is not owned, enabled, and ready.");
    await c.query("INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,max_attempts) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
     [s.id,run,owner,s.stageId,s.sequenceNo,s.role,s.profileId,s.idempotencyKey,s.maxAttempts]);
   }
   const saved=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 ORDER BY sequence_no",[run,owner]);
   await c.query("COMMIT");
   return (saved.rows??[]).map(map);
  } catch(e){try{await c.query("ROLLBACK");}catch{}throw e;} finally{c.release();}
 }

 async claimStage({executionRunId,userId,stageId,workerId,leaseMs=MAX_LEASE_MS}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId);
  const stage=text(stageId,"stageId"),worker=text(workerId,"workerId");
  if(!Number.isInteger(leaseMs)||leaseMs<1000||leaseMs>MAX_LEASE_MS)throw new RangeError("leaseMs must be between 1 and 120 seconds.");
  const token=randomUUID(),c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const r=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status='running' AND expires_at>now() FOR UPDATE",[run,owner]);
   if(!r.rows?.length)throw new Error("Execution run is not active or has been cancelled.");
   const current=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND (status='pending' OR (status='running' AND lease_expires_at<=now())) FOR UPDATE",[run,owner,stage]);
   const s=current.rows?.[0];
   if(!s)throw new Error("Stage is not found or not claimable.");
   if(s.attempt_count>=s.max_attempts)throw new Error("Stage has exhausted its attempt budget.");
   const prior=await c.query("SELECT 1 FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND sequence_no<$3 AND status<>'completed' LIMIT 1",[run,owner,s.sequence_no]);
   if(prior.rows?.length)throw new Error("Earlier stages must be completed first.");
   const updated=await c.query("UPDATE task_execution_stages SET status='running',attempt_count=attempt_count+1,worker_id=$4,lease_token=$5,lease_expires_at=LEAST(now()+($6::int * interval '1 millisecond'),(SELECT expires_at FROM task_execution_runs WHERE id=$1 AND user_id=$2)),started_at=COALESCE(started_at,now()),updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 RETURNING *",[run,owner,stage,worker,token,leaseMs]);
   if(!updated.rows?.length)throw new Error("Stage claim was lost.");
   await c.query("COMMIT");
   return map(updated.rows[0]);
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }

 async completeStage({executionRunId,userId,stageId,workerId,leaseToken,resultRef,outputDigest,failoverIntent=null}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId);
  const stage=text(stageId,"stageId"),worker=text(workerId,"workerId"),token=uuid(leaseToken,"leaseToken");
  const ref=text(resultRef,"resultRef",512),hash=digest(outputDigest),checkpointId=randomUUID();
  let intent=null;
  if(failoverIntent!==null){
   if(!failoverIntent||!isTrustedProviderFailureEvidence(failoverIntent.evidence))throw new Error("Failover requires trusted provider-adapter evidence.");
   const evidence=failoverIntent.evidence;
   if(!new Set(["rate_limited","quota_exceeded"]).has(evidence.category)||evidence.category!==failoverIntent.reason)throw new Error("Failover evidence category does not match the requested reason.");
   if(evidence.userId!==owner||!new Set(["free_tier","paid"]).has(evidence.billingMode)||!Number.isInteger(evidence.httpStatus)||evidence.httpStatus<400||evidence.httpStatus>599)throw new Error("Failover evidence owner, billing mode, or HTTP status is invalid.");
   if(!Number.isSafeInteger(failoverIntent.expectedAssignmentVersion)||failoverIntent.expectedAssignmentVersion<1)throw new TypeError("Failover intent expectedAssignmentVersion is invalid.");
   intent={id:randomUUID(),nextProfileId:uuid(failoverIntent.nextProfileId,"failoverIntent.nextProfileId"),reason:failoverIntent.reason,correlationId:text(failoverIntent.correlationId,"failoverIntent.correlationId",128),expectedVersion:failoverIntent.expectedAssignmentVersion,evidence};
  }
  const c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const runRow=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 FOR UPDATE",[run,owner]);
   if(!runRow.rows?.length||runRow.rows[0].status!=="running")throw new Error("Run is not active; cancellation or completion prevents checkpoint issuance.");
   let approvalBinding=null;
   if(intent){
    const approval=await c.query("SELECT r.task_id,r.plan_sha256,r.github_account_id,r.repository_id,t.plan_sha256 AS task_plan_sha256,t.status AS task_status,a.id AS approval_id,a.plan_sha256 AS approved_plan_sha256 FROM task_execution_runs r JOIN tasks t ON t.id=r.task_id AND t.user_id=r.user_id JOIN task_approvals a ON a.task_id=t.id AND a.user_id=t.user_id WHERE r.id=$1 AND r.user_id=$2 AND a.invalidated_at IS NULL AND a.expires_at>now() AND a.github_account_id=r.github_account_id AND a.repository_id=r.repository_id AND a.plan_sha256=r.plan_sha256 AND t.plan_sha256=r.plan_sha256 AND t.status IN ('approved','queued','running') FOR UPDATE OF r,t,a",[run,owner]);
    const binding=approval.rows?.[0];
    if(!binding)throw new Error("An active approval matching the exact task, owner, GitHub account, repository, and plan digest is required for failover.");
    approvalBinding={approvalId:binding.approval_id,planSha256:binding.approved_plan_sha256};
   }
   const updated=await c.query("UPDATE task_execution_stages SET status='completed',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,result_ref=$6,output_digest=$7,checkpoint_id=$8,completed_at=now(),updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() AND EXISTS(SELECT 1 FROM task_execution_runs r WHERE r.id=$1 AND r.user_id=$2 AND r.status='running') RETURNING *",
    [run,owner,stage,worker,token,ref,hash,checkpointId]);
   if(!updated.rows?.length)throw new Error("Stage lease is stale, expired, cancelled, or owned by another worker.");
   let outboxEvent=null;
   if(intent){
    const completed=updated.rows[0];
    if(completed.role!==intent.evidence.role||completed.provider_profile_id!==intent.evidence.profileId)throw new Error("Provider failure evidence does not match the completed stage role and profile.");
    const sourceProfile=await c.query("SELECT provider_id,billing_mode FROM provider_profiles WHERE id=$1 AND user_id=$2",[completed.provider_profile_id,owner]);
    const source=sourceProfile.rows?.[0];
    if(!source||source.provider_id!==intent.evidence.providerId||source.billing_mode!==intent.evidence.billingMode)throw new Error("Provider failure evidence does not match the owned source profile and billing mode.");
    await c.query("INSERT INTO task_provider_failover_outbox(id,execution_run_id,user_id,role,stage_id,checkpoint_id,expected_assignment_version,next_profile_id,reason_code,correlation_id,evidence_id,evidence_provider_id,evidence_profile_id,evidence_billing_mode,evidence_category,evidence_http_status,evidence_observed_at,approval_id,approved_plan_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)",[intent.id,run,owner,completed.role,stage,checkpointId,intent.expectedVersion,intent.nextProfileId,intent.reason,intent.correlationId,intent.evidence.evidenceId,intent.evidence.providerId,intent.evidence.profileId,intent.evidence.billingMode,intent.evidence.category,intent.evidence.httpStatus,intent.evidence.observedAt,approvalBinding.approvalId,approvalBinding.planSha256]);
    outboxEvent=Object.freeze({id:intent.id,status:"pending",correlationId:intent.correlationId});
   }
   await c.query("COMMIT");
   return Object.freeze({stage:map(updated.rows[0]),checkpoint:Object.freeze({id:checkpointId,executionRunId:run,userId:owner,stageId:stage,outputDigest:hash}),outboxEvent});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }


 async failStageWithProviderEvidence({executionRunId,userId,stageId,workerId,leaseToken,failoverIntent}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId);
  const stage=text(stageId,"stageId"),worker=text(workerId,"workerId"),token=uuid(leaseToken,"leaseToken");
  if(!failoverIntent||!isTrustedProviderFailureEvidence(failoverIntent.evidence))throw new Error("Provider failure requires trusted adapter evidence.");
  const evidence=failoverIntent.evidence;
  if(!new Set(["rate_limited","quota_exceeded"]).has(evidence.category)||evidence.category!==failoverIntent.reason)throw new Error("Provider failure evidence category does not match the failover reason.");
  if(evidence.userId!==owner||!new Set(["free_tier","paid"]).has(evidence.billingMode)||!Number.isInteger(evidence.httpStatus)||evidence.httpStatus<400||evidence.httpStatus>599)throw new Error("Provider failure evidence owner, billing mode, or HTTP status is invalid.");
  if(!Number.isSafeInteger(failoverIntent.expectedAssignmentVersion)||failoverIntent.expectedAssignmentVersion<1)throw new TypeError("Failover intent expectedAssignmentVersion is invalid.");
  const nextProfileId=uuid(failoverIntent.nextProfileId,"failoverIntent.nextProfileId");
  const correlationId=text(failoverIntent.correlationId,"failoverIntent.correlationId",128);
  const c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   const runRow=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 FOR UPDATE",[run,owner]);
   if(!runRow.rows?.length||runRow.rows[0].status!=="running")throw new Error("Run is not active; cancellation prevents provider failover.");
   const approval=await c.query("SELECT r.task_id,r.plan_sha256,r.github_account_id,r.repository_id,t.plan_sha256 AS task_plan_sha256,t.status AS task_status,a.id AS approval_id,a.plan_sha256 AS approved_plan_sha256 FROM task_execution_runs r JOIN tasks t ON t.id=r.task_id AND t.user_id=r.user_id JOIN task_approvals a ON a.task_id=t.id AND a.user_id=t.user_id WHERE r.id=$1 AND r.user_id=$2 AND a.invalidated_at IS NULL AND a.expires_at>now() AND a.github_account_id=r.github_account_id AND a.repository_id=r.repository_id AND a.plan_sha256=r.plan_sha256 AND t.plan_sha256=r.plan_sha256 AND t.status IN ('approved','queued','running') FOR UPDATE OF r,t,a",[run,owner]);
   const binding=approval.rows?.[0];
   if(!binding)throw new Error("An active approval matching the exact task, owner, GitHub account, repository, and plan digest is required for failover.");
   const claimed=await c.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() FOR UPDATE",[run,owner,stage,worker,token]);
   const failed=claimed.rows?.[0];
   if(!failed)throw new Error("Provider failure stage lease is stale, expired, cancelled, or owned by another worker.");
   if(failed.role!==evidence.role||failed.provider_profile_id!==evidence.profileId)throw new Error("Provider failure evidence does not match the claimed stage role and profile.");
   const sourceProfile=await c.query("SELECT provider_id,billing_mode FROM provider_profiles WHERE id=$1 AND user_id=$2 AND enabled=true AND status='ready'",[failed.provider_profile_id,owner]);
   const source=sourceProfile.rows?.[0];
   if(!source||source.provider_id!==evidence.providerId||source.billing_mode!==evidence.billingMode)throw new Error("Provider failure evidence does not match the owned source profile and billing mode.");
   const assignment=await c.query("SELECT version,active_profile_id,billing_mode FROM task_provider_assignments WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 FOR UPDATE",[run,owner,failed.role]);
   const assigned=assignment.rows?.[0];
   if(!assigned||assigned.version!==failoverIntent.expectedAssignmentVersion||assigned.active_profile_id!==failed.provider_profile_id||assigned.billing_mode!==evidence.billingMode)throw new Error("Provider failure does not match the current active assignment version and billing mode.");
   const checkpoint=await c.query("SELECT stage_id,checkpoint_id FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 AND provider_profile_id=$4 AND status='completed' AND checkpoint_id IS NOT NULL AND sequence_no<$5 ORDER BY sequence_no DESC LIMIT 1 FOR SHARE",[run,owner,failed.role,failed.provider_profile_id,failed.sequence_no]);
   const safe=checkpoint.rows?.[0];
   if(!safe)throw new Error("No prior completed checkpoint exists for this role and source provider; failover is not safe.");
   const marked=await c.query("UPDATE task_execution_stages SET status='failed',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running' AND worker_id=$4 AND lease_token=$5 AND lease_expires_at>now() RETURNING stage_id",[run,owner,stage,worker,token]);
   if(!marked.rows?.length)throw new Error("Provider failure stage lease changed before it could be recorded.");
   const eventId=randomUUID();
   await c.query("INSERT INTO task_provider_failover_outbox(id,execution_run_id,user_id,role,stage_id,checkpoint_id,expected_assignment_version,next_profile_id,reason_code,correlation_id,evidence_id,evidence_provider_id,evidence_profile_id,evidence_billing_mode,evidence_category,evidence_http_status,evidence_observed_at,approval_id,approved_plan_sha256,failed_stage_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)",[eventId,run,owner,failed.role,safe.stage_id,safe.checkpoint_id,failoverIntent.expectedAssignmentVersion,nextProfileId,failoverIntent.reason,correlationId,evidence.evidenceId,evidence.providerId,evidence.profileId,evidence.billingMode,evidence.category,evidence.httpStatus,evidence.observedAt,binding.approval_id,binding.approved_plan_sha256,stage]);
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
   const r=await c.query("UPDATE task_execution_stages SET status='cancelled',worker_id=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND status IN ('pending','running') RETURNING stage_id",[run,owner]);
   await c.query("COMMIT");
   return Object.freeze({cancelledCount:r.rows?.length??0});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }

 async listForRun({executionRunId,userId}) {
  const run=uuid(executionRunId,"executionRunId"),owner=ownerId(userId);
  const r=await this.pool.query("SELECT * FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 ORDER BY sequence_no LIMIT 32",[run,owner]);
  return (r.rows??[]).map(map);
 }
}
