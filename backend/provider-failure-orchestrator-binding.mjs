import { isTrustedProviderFailureEvidence } from "./provider-failure-evidence.mjs";

const TRUSTED_BINDINGS = new WeakSet();
const ROLES = new Set(["planner","developer","reviewer","coordinator"]);
const BILLING_MODES = new Set(["free_tier","paid"]);
const PROVIDERS = new Set(["openai","anthropic","google","deepseek","xai"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;

function required(value,label,max=128){
  if(typeof value!=="string"||!value.trim()||value.length>max)throw new TypeError(label+" is invalid.");
  return value.trim();
}
function uuid(value,label){
  const v=required(value,label,36);
  if(!UUID.test(v))throw new TypeError(label+" must be a UUID.");
  return v;
}

/**
 * Binds adapter-origin failure evidence to the exact approved execution context.
 * Only trusted orchestration code should call this after loading run/stage/attempt/
 * assignment/checkpoint facts from owner-scoped durable stores. The persistence
 * store rechecks every binding against PostgreSQL in the failure transaction.
 */
export function createOrchestratorBoundProviderFailureIntent({
  evidence,userId,taskId,executionRunId,planDigest,stageId,attemptId,checkpointId,
  role,providerProfileId,providerId,billingMode,assignmentVersion,nextProfileId,correlationId
}){
  if(!isTrustedProviderFailureEvidence(evidence))throw new Error("A genuine provider-adapter failure evidence capability is required.");
  const owner=required(userId,"userId");
  const task=uuid(taskId,"taskId");
  const run=uuid(executionRunId,"executionRunId");
  const plan=required(planDigest,"planDigest",64);
  if(!SHA256.test(plan))throw new TypeError("planDigest must be a SHA-256 digest.");
  const stage=required(stageId,"stageId");
  const attempt=uuid(attemptId,"attemptId");
  const checkpoint=uuid(checkpointId,"checkpointId");
  const profile=uuid(providerProfileId,"providerProfileId");
  const next=uuid(nextProfileId,"nextProfileId");
  const provider=required(providerId,"providerId",32);
  const correlation=required(correlationId,"correlationId");
  if(!ROLES.has(role)||!BILLING_MODES.has(billingMode)||!PROVIDERS.has(provider))throw new TypeError("Provider failure execution context is invalid.");
  if(!Number.isSafeInteger(assignmentVersion)||assignmentVersion<1)throw new TypeError("assignmentVersion must be a positive integer.");
  if(evidence.userId!==owner||evidence.profileId!==profile||evidence.providerId!==provider||evidence.role!==role||evidence.billingMode!==billingMode){
    throw new Error("Provider evidence does not match the trusted execution context.");
  }
  if(!["rate_limited","quota_exceeded"].includes(evidence.category))throw new Error("Only rate-limit or exhausted-quota evidence can create a failover intent.");
  const binding=Object.freeze({
    userId:owner,taskId:task,executionRunId:run,planDigest:plan,stageId:stage,
    attemptId:attempt,checkpointId:checkpoint,role,providerProfileId:profile,
    providerId:provider,billingMode,assignmentVersion,nextProfileId:next,
    correlationId:correlation,evidenceId:evidence.evidenceId,reason:evidence.category
  });
  TRUSTED_BINDINGS.add(binding);
  return Object.freeze({
    evidence,reason:evidence.category,expectedAssignmentVersion:assignmentVersion,
    nextProfileId:next,correlationId:correlation,binding
  });
}

export function isTrustedOrchestratorProviderFailureBinding(value){
  return Boolean(value&&typeof value==="object"&&TRUSTED_BINDINGS.has(value));
}
