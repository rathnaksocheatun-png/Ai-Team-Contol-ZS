const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES=new Set(["planner","developer","reviewer","coordinator"]);
const MODES=new Set(["free_tier","paid"]);
const PROVIDERS=new Set(["openai","anthropic","google","deepseek","xai"]);
const REASONS=new Set(["rate_limited","quota_exceeded","recovered"]);
const id=(v,n)=>{if(typeof v!=="string"||!UUID.test(v))throw new TypeError(n+" must be a UUID.");return v;};
const short=(v,n,max=128)=>{if(typeof v!=="string"||!v.trim()||v.length>max)throw new TypeError(n+" is invalid.");return v.trim();};
const mapped=r=>Object.freeze({executionRunId:r.execution_run_id,userId:r.user_id,role:r.role,preferredProfileId:r.preferred_profile_id,activeProfileId:r.active_profile_id,billingMode:r.billing_mode,checkpointId:r.checkpoint_id??null,version:r.version,updatedAt:new Date(r.updated_at).toISOString()});

export class PostgresProviderFailoverStore {
  constructor({pool}){if(!pool||typeof pool.query!=="function"||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool with transaction support is required.");this.pool=pool;}

  async saveInitialAssignment({executionRunId,userId,role,preferredProfileId,billingMode,checkpointId=null}){
    const run=id(executionRunId,"executionRunId"),owner=id(userId,"userId"),preferred=id(preferredProfileId,"preferredProfileId");
    if(!ROLES.has(role)||!MODES.has(billingMode))throw new TypeError("Role or explicit billing mode is invalid.");
    if(checkpointId!==null)short(checkpointId,"checkpointId");
    const c=await this.pool.connect();
    try{
      await c.query("BEGIN");
      const runRow=await c.query("SELECT id FROM task_execution_runs WHERE id=$1 AND user_id=$2 AND status IN ('queued','running') FOR UPDATE",[run,owner]);
      if(!runRow.rows?.length)throw new Error("Execution run is not owned, active, or eligible.");
      const profile=await c.query("SELECT id FROM provider_profiles WHERE id=$1 AND user_id=$2 AND enabled=true AND status='ready' AND billing_mode=$3",[preferred,owner,billingMode]);
      if(!profile.rows?.length)throw new Error("Preferred provider is not ready in the selected billing mode.");
      const saved=await c.query("INSERT INTO task_provider_assignments(execution_run_id,user_id,role,preferred_profile_id,active_profile_id,billing_mode,checkpoint_id) VALUES($1,$2,$3,$4,$4,$5,$6) RETURNING *",[run,owner,role,preferred,billingMode,checkpointId]);
      await c.query("COMMIT");
      return mapped(saved.rows[0]);
    }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
  }

  async switchAtCheckpoint({executionRunId,userId,role,nextProfileId,reason,correlationId,expectedVersion,checkpointId}){
    const run=id(executionRunId,"executionRunId"),owner=id(userId,"userId"),next=id(nextProfileId,"nextProfileId");
    if(!ROLES.has(role)||!new Set(["rate_limited","quota_exceeded"]).has(reason))throw new TypeError("Only a temporary provider limit can trigger failover.");
    const correlation=short(correlationId,"correlationId"),checkpoint=id(checkpointId,"checkpointId");
    if(!Number.isSafeInteger(expectedVersion)||expectedVersion<1)throw new TypeError("expectedVersion is invalid.");
    return this.#change({run,owner,role,next,reason,correlation,expectedVersion,checkpoint,recovery:false});
  }

  async restorePreferredAtCheckpoint({executionRunId,userId,role,correlationId,expectedVersion,checkpointId}){
    const run=id(executionRunId,"executionRunId"),owner=id(userId,"userId");
    if(!ROLES.has(role))throw new TypeError("Role is invalid.");
    return this.#change({run,owner,role,next:null,reason:"recovered",correlation:short(correlationId,"correlationId"),expectedVersion,checkpoint:id(checkpointId,"checkpointId"),recovery:true});
  }

  async #change({run,owner,role,next,reason,correlation,expectedVersion,checkpoint,recovery}){
    if(!Number.isSafeInteger(expectedVersion)||expectedVersion<1)throw new TypeError("expectedVersion is invalid.");
    const c=await this.pool.connect();
    try{
      await c.query("BEGIN");
      const runState=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 FOR UPDATE",[run,owner]);
      if(!runState.rows?.length||!["queued","running"].includes(runState.rows[0].status))throw new Error("Execution run is not active at a permitted checkpoint.");
      const current=await c.query("SELECT a.*,p.provider_id AS active_provider_id,preferred.provider_id AS preferred_provider_id FROM task_provider_assignments a JOIN provider_profiles p ON p.id=a.active_profile_id AND p.user_id=a.user_id JOIN provider_profiles preferred ON preferred.id=a.preferred_profile_id AND preferred.user_id=a.user_id WHERE a.execution_run_id=$1 AND a.user_id=$2 AND a.role=$3 FOR UPDATE OF a",[run,owner,role]);
      const a=current.rows?.[0];
      if(!a)throw new Error("Provider assignment not found.");
      if(a.version!==expectedVersion)throw new Error("Provider assignment version conflict.");
      if(a.active_profile_id!==a.preferred_profile_id&&!recovery)throw new Error("A temporary substitute is already active for this role.");
      const verifiedCheckpoint=await c.query("SELECT stage_id FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND checkpoint_id=$3 AND role=$4 AND status='completed' LIMIT 1",[run,owner,checkpoint,role]);
      if(!verifiedCheckpoint.rows?.length)throw new Error("Checkpoint is not backed by a completed owner-scoped execution stage.");
      if(recovery&&a.active_profile_id===a.preferred_profile_id)throw new Error("Preferred provider is already restored.");
      const target= recovery ? a.preferred_profile_id : next;
      const candidate=await c.query("SELECT id,provider_id FROM provider_profiles WHERE id=$1 AND user_id=$2 AND enabled=true AND status='ready' AND billing_mode=$3",[target,owner,a.billing_mode]);
      if(!candidate.rows?.length)throw new Error("Target provider is not ready in the same billing mode.");
      if(!recovery&&candidate.rows[0].provider_id===a.active_provider_id)throw new Error("A second profile from the same provider is not an independent backup.");
      if(recovery&&candidate.rows[0].provider_id!==a.preferred_provider_id)throw new Error("Recovery target does not match the preferred provider.");
      const updated=await c.query("UPDATE task_provider_assignments SET active_profile_id=$4,checkpoint_id=$5,version=version+1,updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 AND version=$6 RETURNING *",[run,owner,role,target,checkpoint,expectedVersion]);
      if(!updated.rows?.length)throw new Error("Provider assignment changed concurrently.");
      await c.query("INSERT INTO provider_failover_events(execution_run_id,user_id,role,preferred_profile_id,previous_profile_id,active_profile_id,billing_mode,reason_code,correlation_id,assignment_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[run,owner,role,a.preferred_profile_id,a.active_profile_id,target,a.billing_mode,reason,correlation,updated.rows[0].version]);
      await c.query("COMMIT");
      return mapped(updated.rows[0]);
    }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
  }

  async processOutboxEvent({eventId}){
    const event=id(eventId,"eventId"),c=await this.pool.connect();
    try{
      await c.query("BEGIN");
      // Read scope without locking, then acquire locks in the same order as stage completion:
      // execution run -> outbox event. This avoids a run/outbox lock-order deadlock.
      const scope=await c.query("SELECT execution_run_id,user_id FROM task_provider_failover_outbox WHERE id=$1",[event]);
      const scoped=scope.rows?.[0];
      if(!scoped)throw new Error("Failover outbox event was not found.");
      const runState=await c.query("SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2 FOR UPDATE",[scoped.execution_run_id,scoped.user_id]);
      if(!runState.rows?.length)throw new Error("Execution run for failover outbox event was not found.");
      const pending=await c.query("SELECT * FROM task_provider_failover_outbox WHERE id=$1 AND execution_run_id=$2 AND user_id=$3 FOR UPDATE",[event,scoped.execution_run_id,scoped.user_id]);
      const e=pending.rows?.[0];
      if(!e)throw new Error("Failover outbox event scope changed or event was removed.");
      if(e.status==="processed"||e.status==="cancelled"){
        await c.query("COMMIT");
        return Object.freeze({eventId:event,status:e.status==="processed"?"already_processed":"already_cancelled"});
      }
      if(["cancelling","cancelled"].includes(runState.rows[0].status)){
        await c.query("UPDATE task_provider_failover_outbox SET status='cancelled',cancelled_at=now() WHERE id=$1 AND status='pending'",[event]);
        await c.query("COMMIT");
        return Object.freeze({eventId:event,status:"cancelled"});
      }
      if(runState.rows[0].status!=="running")throw new Error("Execution run is not active for failover outbox processing.");
      if(!e.approval_id||typeof e.approved_plan_sha256!=="string"||!/^[a-f0-9]{64}$/.test(e.approved_plan_sha256))throw new Error("Failover outbox event is missing its approved task plan binding.");
      const approval=await c.query("SELECT a.id FROM task_execution_runs r JOIN tasks t ON t.id=r.task_id AND t.user_id=r.user_id JOIN task_approvals a ON a.task_id=t.id AND a.user_id=t.user_id WHERE r.id=$1 AND r.user_id=$2 AND a.id=$3 AND a.plan_sha256=$4 AND r.plan_sha256=$4 AND t.plan_sha256=$4 AND a.invalidated_at IS NULL AND a.expires_at>now() AND a.github_account_id=r.github_account_id AND a.repository_id=r.repository_id AND t.status IN ('approved','queued','running') FOR UPDATE OF r,t,a",[e.execution_run_id,e.user_id,e.approval_id,e.approved_plan_sha256]);
      if(!approval.rows?.length)throw new Error("Approved task plan binding is expired, invalidated, changed, or mismatched.");
      const current=await c.query("SELECT a.*,p.provider_id AS active_provider_id,preferred.provider_id AS preferred_provider_id FROM task_provider_assignments a JOIN provider_profiles p ON p.id=a.active_profile_id AND p.user_id=a.user_id JOIN provider_profiles preferred ON preferred.id=a.preferred_profile_id AND preferred.user_id=a.user_id WHERE a.execution_run_id=$1 AND a.user_id=$2 AND a.role=$3 FOR UPDATE OF a",[e.execution_run_id,e.user_id,e.role]);
      const a=current.rows?.[0];
      if(!a)throw new Error("Provider assignment for failover outbox event was not found.");
      if(a.version!==e.expected_assignment_version)throw new Error("Provider assignment version conflict while processing outbox event.");
      if(a.active_profile_id!==a.preferred_profile_id)throw new Error("A temporary substitute is already active for this role.");
      const stage=await c.query("SELECT provider_profile_id FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND role=$4 AND checkpoint_id=$5 AND status='completed'",[e.execution_run_id,e.user_id,e.stage_id,e.role,e.checkpoint_id]);
      if(!stage.rows?.length)throw new Error("Outbox event is not backed by its completed safe checkpoint.");
      if(!e.failed_stage_id||!e.failed_attempt_id)throw new Error("Outbox event is missing its distinct failed-stage or failed-attempt binding.");
      const failedStage=await c.query("SELECT provider_profile_id FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND role=$4 AND status='failed'",[e.execution_run_id,e.user_id,e.failed_stage_id,e.role]);
      if(!failedStage.rows?.length)throw new Error("Outbox event is not backed by its failed logical stage.");
      const failedAttempt=await c.query("SELECT id,provider_profile_id,billing_mode,failure_category,failure_evidence_id FROM task_execution_stage_attempts WHERE id=$1 AND execution_run_id=$2 AND user_id=$3 AND stage_id=$4 AND role=$5 AND status='failed'",[e.failed_attempt_id,e.execution_run_id,e.user_id,e.failed_stage_id,e.role]);
      const attempt=failedAttempt.rows?.[0];
      if(!attempt)throw new Error("Outbox event is not backed by its terminal failed provider attempt.");
      if(!e.evidence_id||e.evidence_category!==e.reason_code||attempt.failure_category!==e.reason_code||attempt.failure_evidence_id!==e.evidence_id||attempt.provider_profile_id!==failedStage.rows[0].provider_profile_id||attempt.provider_profile_id!==e.evidence_profile_id||attempt.billing_mode!==e.evidence_billing_mode||e.evidence_profile_id!==a.active_profile_id||e.evidence_provider_id!==a.active_provider_id||e.evidence_billing_mode!==a.billing_mode||!Number.isInteger(e.evidence_http_status)||e.evidence_http_status<400||e.evidence_http_status>599||!e.evidence_observed_at)throw new Error("Persisted provider failure evidence does not match the failed attempt and active assignment.");
      const candidate=await c.query("SELECT id,provider_id FROM provider_profiles WHERE id=$1 AND user_id=$2 AND enabled=true AND status='ready' AND billing_mode=$3",[e.next_profile_id,e.user_id,a.billing_mode]);
      if(!candidate.rows?.length)throw new Error("Outbox target provider is not ready in the same billing mode.");
      if(candidate.rows[0].provider_id===a.active_provider_id)throw new Error("Outbox target is not an independent provider family.");
      const updated=await c.query("UPDATE task_provider_assignments SET active_profile_id=$4,checkpoint_id=$5,version=version+1,updated_at=now() WHERE execution_run_id=$1 AND user_id=$2 AND role=$3 AND version=$6 RETURNING *",[e.execution_run_id,e.user_id,e.role,e.next_profile_id,e.checkpoint_id,e.expected_assignment_version]);
      if(!updated.rows?.length)throw new Error("Provider assignment changed concurrently.");
      await c.query("INSERT INTO provider_failover_events(execution_run_id,user_id,role,preferred_profile_id,previous_profile_id,active_profile_id,billing_mode,reason_code,correlation_id,assignment_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[e.execution_run_id,e.user_id,e.role,a.preferred_profile_id,a.active_profile_id,e.next_profile_id,a.billing_mode,e.reason_code,e.correlation_id,updated.rows[0].version]);
      const marked=await c.query("UPDATE task_provider_failover_outbox SET status='processed',processed_at=now() WHERE id=$1 AND status='pending' RETURNING id",[event]);
      if(!marked.rows?.length)throw new Error("Outbox event was concurrently consumed.");
      await c.query("COMMIT");
      return Object.freeze({eventId:event,status:"processed",assignment:mapped(updated.rows[0])});
    }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
  }

  async getForRun(userId,executionRunId){
    const owner=id(userId,"userId"),run=id(executionRunId,"executionRunId");
    const r=await this.pool.query("SELECT * FROM task_provider_assignments WHERE user_id=$1 AND execution_run_id=$2 ORDER BY role",[owner,run]);
    return (r.rows??[]).map(mapped);
  }

  async listPendingOutboxForRun(userId,executionRunId,limit=128){
    const owner=id(userId,"userId"),run=id(executionRunId,"executionRunId"),bounded=Math.min(Math.max(Number(limit)||128,1),128);
    const r=await this.pool.query("SELECT id,role,stage_id,created_at FROM task_provider_failover_outbox WHERE user_id=$1 AND execution_run_id=$2 AND status='pending' ORDER BY created_at,id LIMIT $3",[owner,run,bounded]);
    return (r.rows??[]).map(x=>Object.freeze({eventId:x.id,role:x.role,stageId:x.stage_id,createdAt:new Date(x.created_at).toISOString()}));
  }

  async listEventsForRun(userId,executionRunId,limit=50){
    const owner=id(userId,"userId"),run=id(executionRunId,"executionRunId"),bounded=Math.min(Math.max(Number(limit)||50,1),100);
    const r=await this.pool.query("SELECT role,preferred_profile_id,previous_profile_id,active_profile_id,billing_mode,reason_code,correlation_id,assignment_version,created_at FROM provider_failover_events WHERE user_id=$1 AND execution_run_id=$2 ORDER BY created_at DESC LIMIT $3",[owner,run,bounded]);
    return (r.rows??[]).map(x=>Object.freeze({role:x.role,preferredProfileId:x.preferred_profile_id,previousProfileId:x.previous_profile_id,activeProfileId:x.active_profile_id,billingMode:x.billing_mode,reason:x.reason_code,correlationId:x.correlation_id,assignmentVersion:x.assignment_version,createdAt:new Date(x.created_at).toISOString()}));
  }
}
