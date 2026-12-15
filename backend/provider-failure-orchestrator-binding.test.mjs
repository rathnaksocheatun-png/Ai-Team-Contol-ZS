import test from "node:test";
import assert from "node:assert/strict";
import { AIProviderAdapter } from "./ai-provider-adapters.mjs";
import { createProviderFailureEvidence } from "./provider-failure-evidence.mjs";
import { createOrchestratorBoundProviderFailureIntent, isTrustedOrchestratorProviderFailureBinding } from "./provider-failure-orchestrator-binding.mjs";

const userId="11111111-1111-4111-8111-111111111111";
const taskId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const runId="22222222-2222-4222-8222-222222222222";
const profileId="33333333-3333-4333-8333-333333333333";
const attemptId="dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const checkpointId="77777777-7777-4777-8777-777777777777";
const backupId="88888888-8888-4888-8888-888888888888";
const planDigest="a".repeat(64);

async function evidence(){
 const adapter=new AIProviderAdapter({providerId:"openai",fetchImpl:async()=>({ok:false,status:429,headers:{get(){return null;}},async json(){return{error:{type:"rate_limit_error"}};}})});
 let error;
 try{await adapter.generate({providerId:"openai",model:"test"},{prompt:"test",maxOutputTokens:10},"synthetic-credential");}catch(e){error=e;}
 return createProviderFailureEvidence(error,{userId,profileId,providerId:"openai",role:"planner",billingMode:"free_tier"});
}
function intent(e,overrides={}){
 return createOrchestratorBoundProviderFailureIntent({
  evidence:e,userId,taskId,executionRunId:runId,planDigest,stageId:"stage-2",
  attemptId,checkpointId,role:"planner",providerProfileId:profileId,
  providerId:"openai",billingMode:"free_tier",assignmentVersion:4,
  nextProfileId:backupId,correlationId:"orchestrator-failure-0001",...overrides
 });
}

test("creates a capability bound to approved plan, run, stage, attempt, checkpoint and assignment",async()=>{
 const e=await evidence(),result=intent(e);
 assert.equal(result.evidence,e);
 assert.equal(result.reason,"rate_limited");
 assert.equal(result.expectedAssignmentVersion,4);
 assert.equal(result.binding.taskId,taskId);
 assert.equal(result.binding.executionRunId,runId);
 assert.equal(result.binding.planDigest,planDigest);
 assert.equal(result.binding.stageId,"stage-2");
 assert.equal(result.binding.attemptId,attemptId);
 assert.equal(result.binding.checkpointId,checkpointId);
 assert.equal(result.binding.evidenceId,e.evidenceId);
 assert.equal(isTrustedOrchestratorProviderFailureBinding(result.binding),true);
 assert.equal(Object.isFrozen(result),true);
 assert.equal(Object.isFrozen(result.binding),true);
});

test("rejects forged adapter evidence and evidence from a different owner or profile",async()=>{
 await assert.rejects(()=>Promise.resolve(intent({evidenceId:"forged"})),/genuine provider-adapter failure evidence/);
 const e=await evidence();
 assert.throws(()=>intent(e,{userId:"99999999-9999-4999-8999-999999999999"}),/does not match the trusted execution context/);
 assert.throws(()=>intent(e,{providerProfileId:backupId}),/does not match the trusted execution context/);
});

test("rejects malformed approved-plan and attempt context",async()=>{
 const e=await evidence();
 assert.throws(()=>intent(e,{planDigest:"not-a-digest"}),/SHA-256 digest/);
 assert.throws(()=>intent(e,{attemptId:"not-a-uuid"}),/must be a UUID/);
 assert.throws(()=>intent(e,{assignmentVersion:0}),/positive integer/);
});
