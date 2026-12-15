import {randomUUID} from "node:crypto";

const MODES=new Set(["free_tier","paid"]);
const required=(v,n)=>{if(typeof v!=="string"||!v.trim())throw new TypeError(n+" is required.");return v.trim();};

/**
 * At completed checkpoints, optionally probes the original preferred profile.
 * Restoration is attempted only after an explicit trusted health probe succeeds;
 * the durable store rechecks checkpoint, owner, billing mode, and assignment version.
 */
export function createPreferredProviderRecoveryAdapter({profileStore,failoverStore,stageStore,probePreferred,makeCorrelationId=randomUUID}={}){
 if(!profileStore||typeof profileStore.get!=="function")throw new TypeError("An owner-scoped provider profile store is required.");
 if(!failoverStore||typeof failoverStore.getForRun!=="function"||typeof failoverStore.restorePreferredAtCheckpoint!=="function")throw new TypeError("A durable provider failover store is required.");
 if(!stageStore||typeof stageStore.listForRun!=="function")throw new TypeError("A durable execution stage store is required.");
 if(typeof probePreferred!=="function")throw new TypeError("A trusted preferred-provider recovery probe is required.");

 return async function reconcileProviderAssignment({context,run,stage,signal}={}){
  const userId=required(run?.user_id??run?.userId,"run owner");
  const executionRunId=required(run?.id,"execution run ID");
  if(!stage||typeof stage.role!=="string")throw new TypeError("A completed stage role is required.");
  if(signal?.aborted)throw signal.reason??new Error("recovery_probe_cancelled");
  const assignments=await failoverStore.getForRun(userId,executionRunId);
  const assignment=assignments.find(item=>item.role===stage.role);
  if(!assignment)return Object.freeze({status:"no_assignment"});
  if(assignment.activeProfileId===assignment.preferredProfileId)return Object.freeze({status:"preferred_already_active"});
  if(!MODES.has(assignment.billingMode))throw new Error("Provider assignment billing mode is invalid.");
  const stages=await stageStore.listForRun({executionRunId,userId});
  const checkpoint=[...stages].filter(item=>item.role===stage.role&&item.status==="completed"&&
   item.providerProfileId===assignment.activeProfileId&&item.checkpointId)
   .sort((a,b)=>b.sequenceNo-a.sequenceNo)[0];
  if(!checkpoint)return Object.freeze({status:"no_safe_checkpoint"});
  const preferred=await profileStore.get(userId,assignment.preferredProfileId);
  if(!preferred||preferred.id!==assignment.preferredProfileId||!preferred.enabled||
     preferred.status!=="ready"||preferred.billingMode!==assignment.billingMode) {
   return Object.freeze({status:"preferred_profile_not_ready"});
  }
  const health=await probePreferred({userId,profile:preferred,billingMode:assignment.billingMode,signal});
  if(signal?.aborted)throw signal.reason??new Error("recovery_probe_cancelled");
  if(!health||health.verified!==true)return Object.freeze({status:"preferred_not_recovered"});
  const correlationId=required(makeCorrelationId(),"recovery correlation ID");
  const restored=await failoverStore.restorePreferredAtCheckpoint({
   executionRunId,userId,role:stage.role,correlationId,
   expectedVersion:assignment.version,checkpointId:checkpoint.checkpointId
  });
  return Object.freeze({status:"preferred_restored",assignment:restored,checkpointId:checkpoint.checkpointId});
 };
}
