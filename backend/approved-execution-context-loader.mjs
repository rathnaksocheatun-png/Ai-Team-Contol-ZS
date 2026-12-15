import {createHash} from "node:crypto";
import {validateTeamAssignments} from "./ai-team-orchestrator.mjs";

const digest=value=>createHash("sha256").update(value,"utf8").digest("hex");
const required=(v,n,max=256)=>{if(typeof v!=="string"||!v.trim()||v.length>max)throw new TypeError(n+" is invalid.");return v.trim();};
function stable(value){
 if(Array.isArray(value))return "["+value.map(stable).join(",")+"]";
 if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+stable(value[k])).join(",")+"}";
 return JSON.stringify(value);
}

/**
 * Loads the exact approved task and four role assignments for a claimed run.
 * The SQL query rechecks the active lease and matching, unexpired approval;
 * the returned context contains no credentials or vault secret references.
 */
export function createApprovedExecutionContextLoader({pool,profileStore}={}){
 if(!pool||typeof pool.query!=="function")throw new TypeError("A trusted PostgreSQL query pool is required.");
 if(!profileStore||typeof profileStore.list!=="function")throw new TypeError("An owner-scoped provider profile store is required.");

 return async function loadContext({run,signal}={}){
  if(signal?.aborted)throw signal.reason??new Error("execution_context_cancelled");
  const runId=required(run?.id,"run.id"),userId=required(run?.user_id??run?.userId,"run owner"),
   workerId=required(run?.worker_id??run?.workerId,"run worker ID");
  const result=await pool.query(`
   SELECT r.id AS run_id,r.task_id,r.user_id,r.github_account_id,r.repository_id,
    r.repository_full_name,r.plan_sha256 AS run_plan_sha256,r.assignments,r.worker_id,
    t.task_description,t.plan_text,t.plan_sha256 AS task_plan_sha256,t.project_type,t.status AS task_status,
    a.id AS approval_id,a.plan_sha256 AS approved_plan_sha256
   FROM task_execution_runs r
   JOIN tasks t ON t.id=r.task_id AND t.user_id=r.user_id
   JOIN task_approvals a ON a.task_id=t.id AND a.user_id=t.user_id
   WHERE r.id=$1 AND r.user_id=$2 AND r.worker_id=$3
    AND r.status='running' AND r.lease_expires_at>now() AND r.expires_at>now()
    AND a.invalidated_at IS NULL AND a.expires_at>now()
    AND a.github_account_id=r.github_account_id AND a.repository_id=r.repository_id
    AND a.plan_sha256=r.plan_sha256 AND t.plan_sha256=r.plan_sha256
    AND t.status IN ('approved','queued','running')
   LIMIT 1
  `,[runId,userId,workerId]);
  const row=result.rows?.[0];
  if(!row)throw new Error("No active owner-scoped run, worker lease, task, and unexpired matching approval were found.");
  const exact=[
   ["task_id",run.task_id],["github_account_id",run.github_account_id],["repository_id",run.repository_id],
   ["repository_full_name",run.repository_full_name],["run_plan_sha256",run.plan_sha256]
  ];
  for(const [field,value] of exact)if(value!==undefined&&String(row[field])!==String(value))throw new Error("Claimed run fields do not match the durable approved execution record.");
  if(stable(row.assignments)!==stable(run.assignments))throw new Error("Claimed provider assignments do not match the durable execution record.");
  const plan=required(row.plan_text,"approved plan",20000),taskDescription=required(row.task_description,"original task description",6000);
  const planDigest=digest(plan);
  if(planDigest!==row.run_plan_sha256||planDigest!==row.task_plan_sha256||planDigest!==row.approved_plan_sha256)throw new Error("Approved plan digest changed; execution context is invalid.");
  const projectType=required(row.project_type,"project type",32);
  if(!["website","app","mini_app","bot"].includes(projectType))throw new Error("Execution project type is unsupported.");
  const profiles=await profileStore.list(userId);
  const task={id:String(row.task_id),userId,plan,planDigest,status:"approved"};
  const assignments=validateTeamAssignments({task,profiles,assignments:row.assignments});
  if(!Array.isArray(row.assignments)||row.assignments.length!==4||
     row.assignments.some(item=>item?.billingMode!=="free_tier"||item?.billingRiskAcknowledged!==true)){
   throw new Error("Execution provider billing consent is missing or Paid execution is not authorized.");
  }
  const normalized=assignments.map(item=>{
   const profile=profiles.find(p=>p.id===item.profileId);
   if(!profile||profile.billingMode!=="free_tier")throw new Error("Paid or unclassified provider execution is disabled until durable trusted adult approval is implemented.");
   return Object.freeze({...item,billingMode:profile.billingMode});
  });
  if(signal?.aborted)throw signal.reason??new Error("execution_context_cancelled");
  return Object.freeze({
   userId,executionRunId:runId,taskId:String(row.task_id),approvalId:String(row.approval_id),
   taskDescription,plan,planDigest,projectType,taskType:"website_app_bot",
   githubAccountId:String(row.github_account_id),repositoryId:String(row.repository_id),
   repositoryFullName:row.repository_full_name,assignments:Object.freeze(normalized)
  });
 };
}
