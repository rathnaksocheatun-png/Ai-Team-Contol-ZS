import { createHash } from "node:crypto";

function principal(request){const id=request?.auth?.userId;if(typeof id!=="string"||!id.trim()||id.length>128)throw Object.assign(Error("Authentication required."),{statusCode:401});return id;}
function failure(error){if(error?.statusCode===401)return{status:401,body:{error:"unauthorized"}};if(error?.statusCode===404)return{status:404,body:{error:"not_found"}};if(error?.statusCode===403)return{status:403,body:{error:"forbidden"}};if(error instanceof TypeError)return{status:400,body:{error:"invalid_request"}};return{status:409,body:{error:"confirmation_rejected"}};}
async function safe(fn){try{return await fn();}catch(error){return failure(error);}}
function bodyOf(request){const body=request?.body;if(!body||typeof body!=="object"||Array.isArray(body))throw TypeError("JSON body required.");return body;}
const sha=value=>createHash("sha256").update(value,"utf8").digest("hex");

export function createExecutionConfirmationApi({runStore,confirmationService,admissionStore,featureAccess,policyVersion="atomic-admission.v1",now=()=>Date.now()}={}){
 if(!runStore||typeof runStore.getForUser!=="function")throw new TypeError("An owner-scoped execution run store is required.");
 if(!confirmationService||typeof confirmationService.issue!=="function")throw new TypeError("An execution confirmation challenge issuer is required.");
 if(!admissionStore||typeof admissionStore.admit!=="function")throw new TypeError("An atomic execution admission store is required.");
 if(typeof policyVersion!=="string"||!/^[a-zA-Z0-9._-]{1,64}$/.test(policyVersion))throw new TypeError("A valid execution policy version is required.");
 const requireBuild=async userId=>{if(typeof featureAccess!=="function")throw Object.assign(Error("Build entitlement verification is unavailable."),{statusCode:403});let allowed=false;try{allowed=await featureAccess({userId,featureKey:"build"})===true;}catch{}if(!allowed)throw Object.assign(Error("Build subscription is required."),{statusCode:403});};
 return Object.freeze({
  challenge:request=>safe(async()=>{
   const userId=principal(request);await requireBuild(userId);const runId=String(request.params?.runId??"");
   if(!/^[0-9a-f-]{36}$/i.test(runId))throw TypeError("Run id is invalid.");
   const run=await runStore.getForUser(userId,runId);
   if(!run)throw Object.assign(Error("Run not found."),{statusCode:404});
   const issued=await confirmationService.issue({userId,run});
   return{status:201,body:{challenge:issued.challenge,expiresAt:issued.expiresAt,policy:issued.policy,notice:"This challenge is for one-time approval. Approval queues the task but does not start AI providers, create charges, or write to GitHub."}};
  }),
  confirm:request=>safe(async()=>{
   const userId=principal(request);await requireBuild(userId);const runId=String(request.params?.runId??""),input=bodyOf(request);
   if(!/^[0-9a-f-]{36}$/i.test(runId))throw TypeError("Run id is invalid.");
   if(typeof input.challenge!=="string"||input.challenge.length<32||input.challenge.length>128||typeof input.planDigest!=="string"||input.acknowledgedNoProviderCalls!==true||input.acknowledgedNoGithubWrites!==true)throw TypeError("Confirmation fields are invalid.");
   const run=await runStore.getForUser(userId,runId);
   if(!run)throw Object.assign(Error("Run not found."),{statusCode:404});
   if(run.status!=="awaiting_execution_confirmation"||Date.parse(run.expiresAt)<=now())throw Object.assign(Error("Run is no longer confirmable."),{statusCode:409});
   if(input.planDigest!==run.planDigest)throw Object.assign(Error("Approved plan has changed."),{statusCode:409});
   const result=await admissionStore.admit({
    userId,runId,challengeHash:sha(input.challenge),planDigest:run.planDigest,
    assignmentDigest:sha(JSON.stringify(run.assignments)),policyVersion,
    acknowledgedNoProviderCalls:input.acknowledgedNoProviderCalls,
    acknowledgedNoGithubWrites:input.acknowledgedNoGithubWrites
   });
   return{status:202,body:{
    confirmation:{confirmed:true,runId,confirmedAt:result.admittedAt,authorizationId:result.authorizationId},
    queue:{status:result.run.status,outboxId:result.outboxId},
    executionStarted:false,
    executionPolicy:{providerCallsEnabled:false,githubWritesEnabled:false,mode:"queued_not_started"}
   }};
  })
 });
}
