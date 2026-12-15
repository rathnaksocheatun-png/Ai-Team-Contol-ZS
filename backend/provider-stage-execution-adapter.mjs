import {randomUUID} from "node:crypto";
import {createOrchestratorBoundProviderFailureIntent} from "./provider-failure-orchestrator-binding.mjs";

const PROVIDERS=new Set(["openai","anthropic","google","deepseek","xai"]);
const ROLES=new Set(["planner","developer","reviewer","coordinator"]);
const MODES=new Set(["free_tier","paid"]);
const required=(v,n,max=256)=>{if(typeof v!=="string"||!v.trim()||v.length>max)throw new TypeError(n+" is invalid.");return v.trim();};
const isUuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

/**
 * Trusted bridge between the durable stage ledger, owner-scoped provider profiles,
 * AIProviderGateway, and encrypted result storage. Backup selection is an explicit
 * server policy dependency; this module never changes billing mode or guesses a
 * fallback profile.
 */
export function createProviderStageExecutionAdapter({
 profileStore,gateway,artifactStore,stageStore,buildPrompt,selectBackupProfile,
 maxOutputTokens=4096,timeoutMs=60000
}={}){
 if(!profileStore||typeof profileStore.get!=="function"||typeof profileStore.list!=="function")throw new TypeError("An owner-scoped provider profile store is required.");
 if(!gateway||typeof gateway.generate!=="function")throw new TypeError("A trusted AI provider gateway is required.");
 if(!artifactStore||typeof artifactStore.put!=="function")throw new TypeError("An encrypted execution artifact store is required.");
 if(!stageStore||typeof stageStore.getProviderFailureBindingContext!=="function"||typeof stageStore.failStageWithProviderEvidence!=="function")throw new TypeError("A durable provider failure stage store is required.");
 if(typeof buildPrompt!=="function")throw new TypeError("A trusted stage prompt builder is required.");
 if(typeof selectBackupProfile!=="function")throw new TypeError("An explicit same-billing-mode backup selection policy is required.");
 if(!Number.isInteger(maxOutputTokens)||maxOutputTokens<1||maxOutputTokens>8192||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>120000)throw new RangeError("Provider execution bounds are invalid.");

 return async function executeAttempt({context,run,stage,attempt,signal,assertHealthy}){
  const userId=required(run?.user_id??run?.userId,"run owner");
  const executionRunId=required(run?.id,"execution run ID");
  const stageId=required(stage?.stageId,"stage ID");
  if(!ROLES.has(stage.role)||!isUuid(attempt?.id)||attempt.executionRunId!==executionRunId||
     attempt.userId!==userId||attempt.stageId!==stageId||!isUuid(attempt.providerProfileId)||
     !isUuid(attempt.leaseToken)||!required(attempt.workerId,"attempt worker ID")||
     !MODES.has(attempt.billingMode))throw new Error("Durable attempt identity or explicit billing mode is invalid.");
  if(signal?.aborted)throw signal.reason??new Error("provider_execution_cancelled");
  if(typeof assertHealthy==="function")await assertHealthy();
  const profile=await profileStore.get(userId,attempt.providerProfileId);
  if(!profile||profile.id!==attempt.providerProfileId||!profile.enabled||profile.status!=="ready"||
     !PROVIDERS.has(profile.providerId)||profile.billingMode!==attempt.billingMode)throw new Error("The current attempt profile is not owner-scoped, ready, or in its recorded billing mode.");
  const promptInput=await buildPrompt({context,run,stage,attempt,profile});
  if(!promptInput||typeof promptInput.prompt!=="string"||!promptInput.prompt.trim()||
     !["general","website_app_bot","design_slide"].includes(promptInput.taskType??"general"))throw new Error("Trusted stage prompt builder returned an invalid request.");
  try{
   const output=await gateway.generate({
    userId,profiles:[profile],profileId:profile.id,prompt:promptInput.prompt,role:stage.role,
    taskType:promptInput.taskType??"general",context:promptInput.referenceContext??null,
    includeSharedMemory:promptInput.includeSharedMemory===true,
    outputFormat:promptInput.outputFormat??"text",maxOutputTokens:promptInput.maxOutputTokens??maxOutputTokens,
    timeoutMs:promptInput.timeoutMs??timeoutMs,signal
   });
   if(signal?.aborted)throw signal.reason??new Error("provider_execution_cancelled");
   if(typeof assertHealthy==="function")await assertHealthy();
   const saved=await artifactStore.put({
    userId,executionRunId,stageId,attemptId:attempt.id,providerProfileId:profile.id,
    providerId:profile.providerId,model:profile.model,billingMode:attempt.billingMode,content:output.content
   });
   if(!saved||typeof saved.resultRef!=="string"||!saved.resultRef.trim()||
      typeof saved.outputDigest!=="string"||! /^[a-f0-9]{64}$/i.test(saved.outputDigest))throw new Error("Encrypted artifact store did not return a verified result reference and digest.");
   return Object.freeze({status:"success",resultRef:saved.resultRef,outputDigest:saved.outputDigest});
  }catch(error){
   const evidence=error?.failureEvidence;
   if(!evidence||!["rate_limited","quota_exceeded"].includes(evidence.category))throw error;
   const binding=await stageStore.getProviderFailureBindingContext({
    executionRunId,userId,stageId,attemptId:attempt.id,workerId:attempt.workerId,leaseToken:attempt.leaseToken
   });
   if(!binding||binding.userId!==userId||binding.executionRunId!==executionRunId||
      binding.stageId!==stageId||binding.attemptId!==attempt.id||binding.providerProfileId!==profile.id||
      binding.providerId!==profile.providerId||binding.billingMode!==attempt.billingMode||
      !binding.checkpoint?.id||!isUuid(binding.checkpoint.id)||
      !Number.isSafeInteger(binding.assignmentVersion)||binding.assignmentVersion<1)throw new Error("Trusted provider failover binding is incomplete or does not match the current attempt.");
   const profiles=await profileStore.list(userId);
   const candidates=profiles.filter(p=>p&&p.enabled&&p.status==="ready"&&p.billingMode===attempt.billingMode&&
    p.id!==profile.id&&p.providerId!==profile.providerId&&PROVIDERS.has(p.providerId));
   const backup=await selectBackupProfile({userId,executionRunId,stageId,role:stage.role,billingMode:attempt.billingMode,
    currentProfile:profile,candidates:Object.freeze(candidates.slice()),binding});
   const selectedBackup=candidates.find(p=>p.id===backup?.id);
   if(!selectedBackup||selectedBackup.billingMode!==attempt.billingMode||
      selectedBackup.providerId===profile.providerId||selectedBackup.id===profile.id)throw new Error("No explicitly selected ready backup profile exists in the same billing mode.");
   const intent=createOrchestratorBoundProviderFailureIntent({
    evidence,userId,taskId:binding.taskId,executionRunId,planDigest:binding.planDigest,stageId,
    attemptId:attempt.id,checkpointId:binding.checkpoint.id,role:stage.role,providerProfileId:profile.id,
    providerId:profile.providerId,billingMode:attempt.billingMode,assignmentVersion:binding.assignmentVersion,
    nextProfileId:selectedBackup.id,correlationId:randomUUID()
   });
   const recorded=await stageStore.failStageWithProviderEvidence({
    executionRunId,userId,stageId,workerId:attempt.workerId,leaseToken:attempt.leaseToken,failoverIntent:intent
   });
   if(!recorded?.outboxEvent?.id)throw new Error("Durable provider failure did not create a recoverable failover outbox event.");
   return Object.freeze({status:"failover_pending",eventId:recorded.outboxEvent.id});
  }
 };
}
