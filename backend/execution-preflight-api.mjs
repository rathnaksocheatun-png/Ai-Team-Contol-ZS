import {randomUUID,createHash} from "node:crypto";
import {validateTeamAssignments} from "./ai-team-orchestrator.mjs";
function principal(request){const id=request?.auth?.userId;if(typeof id!=="string"||!id.trim()||id.length>128){const e=Error("Authentication required.");e.statusCode=401;throw e;}return id;}
function body(request){if(!request?.body||typeof request.body!=="object"||Array.isArray(request.body))throw TypeError("JSON body required.");return request.body;}
function failure(error){if(error?.statusCode===401)return{status:401,body:{error:"unauthorized"}};if(error?.statusCode===404)return{status:404,body:{error:"not_found"}};if(error?.statusCode===403)return{status:403,body:{error:"forbidden"}};if(error instanceof TypeError)return{status:400,body:{error:"invalid_request"}};return{status:409,body:{error:"execution_preflight_rejected"}};}
async function safe(fn){try{return await fn();}catch(e){return failure(e);}}
function publicRun(run){return{id:run.id,taskId:run.taskId,githubAccountId:run.githubAccountId,repositoryId:run.repositoryId,repositoryFullName:run.repositoryFullName,planDigest:run.planDigest,assignments:run.assignments,status:run.status,createdAt:run.createdAt,expiresAt:run.expiresAt,cancelledAt:run.cancelledAt};}
export function createExecutionPreflightApi({taskStore,runStore,accountStore,accountApi,profileStore,featureAccess,now=()=>Date.now()}){
 for(const [name,obj] of Object.entries({taskStore,runStore,accountStore,accountApi,profileStore}))if(!obj)throw new TypeError(name+" is required.");
 if(typeof featureAccess!=="function")throw new TypeError("A trusted Build entitlement checker is required.");
 const requireBuild=async userId=>{let allowed=false;try{allowed=await featureAccess({userId,featureKey:"build"})===true;}catch{}if(!allowed)throw Object.assign(Error("Build subscription is required."),{statusCode:403});};
 return Object.freeze({
  prepare:request=>safe(async()=>{
   const userId=principal(request);await requireBuild(userId);const input=body(request),taskId=String(request.params?.taskId??"");
   if(!/^[0-9a-f-]{36}$/i.test(taskId))throw TypeError("Task id is invalid.");
   const task=await taskStore.getForUser(userId,taskId);if(!task)throw Object.assign(Error("Task not found."),{statusCode:404});
   if(task.status!=="approved")throw Error("Only approved tasks can enter execution preflight.");
   const digest=createHash("sha256").update(task.plan,"utf8").digest("hex");
   if(digest!==task.planDigest||input.planDigest!==task.planDigest)throw Error("Plan digest changed; approval must be renewed.");
   const accountId=String(input.githubAccountId??""),repositoryId=String(input.repositoryId??""),repositoryFullName=String(input.repositoryFullName??"");
   if(accountId!==task.githubAccountId||repositoryId!==task.repositoryId||repositoryFullName!==task.repositoryFullName)throw Object.assign(Error("Selected GitHub destination changed."),{statusCode:403});
   const account=await accountStore.getForUser(userId,accountId);if(!account||account.revokedAt)throw Object.assign(Error("GitHub account is unavailable."),{statusCode:404});
   const repoResult=await accountApi.listRepositories({auth:{userId},params:{accountId}});
   if(repoResult.status!==200||!(repoResult.body?.repositories??[]).some(r=>r.id===repositoryId&&r.fullName===repositoryFullName))throw Object.assign(Error("Repository access could not be verified."),{statusCode:403});
   const profiles=await profileStore.list(userId);
   const validatedAssignments=validateTeamAssignments({task,profiles,assignments:input.assignments});
   const billingMode=validatedAssignments[0]?.billingMode;
   if(input.billingMode!==billingMode)throw TypeError("Confirm the exact billing mode of all four AI roles.");
   if(billingMode==="paid")throw Object.assign(Error("Paid AI team execution is disabled until durable trusted adult approval is implemented."),{statusCode:403});
   if(billingMode!=="free_tier")throw TypeError("AI team execution requires an explicitly classified Free tier profile set.");
   if(input.acknowledgedFreeTierRisk!==true)throw TypeError("Acknowledge that Free tier quotas may still incur provider charges.");
   const assignments=Object.freeze(validatedAssignments.map(item=>Object.freeze({...item,billingRiskAcknowledged:true})));
   const created=now(),run=await runStore.createAwaitingRun({id:randomUUID(),taskId,userId,githubAccountId:accountId,repositoryId,repositoryFullName,planDigest:task.planDigest,assignments,createdAt:new Date(created).toISOString(),expiresAt:new Date(created+30*60*1000).toISOString()});
   return{status:201,body:{run:publicRun(run),executionStarted:false,executionPolicy:{providerCallsEnabled:false,githubWritesEnabled:false,reason:"Review-only phase. No provider calls, charges, or GitHub writes can start."},notice:"Preflight saved. No AI provider was called and no GitHub changes were made."}};
  }),
  list:request=>safe(async()=>{const userId=principal(request);await requireBuild(userId);const runs=await runStore.listForUser(userId);return{status:200,body:{runs:runs.map(publicRun),executionPolicy:{providerCallsEnabled:false,githubWritesEnabled:false,reason:"Review-only phase. No provider calls, charges, or GitHub writes can start."}}};}),
  get:request=>safe(async()=>{const userId=principal(request);await requireBuild(userId);const run=await runStore.getForUser(userId,request.params.runId);return run?{status:200,body:{run:publicRun(run),executionPolicy:{providerCallsEnabled:false,githubWritesEnabled:false}}}:{status:404,body:{error:"not_found"}};}),
  cancel:request=>safe(async()=>{const userId=principal(request);await requireBuild(userId);const run=await runStore.cancelForUser({userId,runId:request.params.runId});return run?{status:200,body:{run:publicRun(run)}}:{status:409,body:{error:"run_not_cancellable"}};})
 });
}
