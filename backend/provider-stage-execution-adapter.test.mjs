import test from "node:test";
import assert from "node:assert/strict";
import {AIProviderGateway} from "./ai-provider-gateway.mjs";
import {AIProviderAdapter} from "./ai-provider-adapters.mjs";
import {createProviderStageExecutionAdapter} from "./provider-stage-execution-adapter.mjs";

const userId="11111111-1111-4111-8111-111111111111";
const runId="22222222-2222-4222-8222-222222222222";
const taskId="33333333-3333-4333-8333-333333333333";
const attemptId="44444444-4444-4444-8444-444444444444";
const profileId="55555555-5555-4555-8555-555555555555";
const backupId="66666666-6666-4666-8666-666666666666";
const checkpointId="77777777-7777-4777-8777-777777777777";
const digest="a".repeat(64);
const source={id:profileId,providerId:"openai",model:"test-model",secretRef:"88888888-8888-4888-8888-888888888888",billingMode:"free_tier",status:"ready",enabled:true};
const backup={id:backupId,providerId:"anthropic",model:"backup-model",secretRef:"99999999-9999-4999-8999-999999999999",billingMode:"free_tier",status:"ready",enabled:true};
const run={id:runId,user_id:userId,worker_id:"worker-1"};
const stage={stageId:"build",role:"developer"};
const attempt={id:attemptId,executionRunId:runId,userId,stageId:"build",providerProfileId:profileId,billingMode:"free_tier",workerId:"worker-1",leaseToken:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"};
const binding={userId,executionRunId:runId,taskId,planDigest:digest,stageId:"build",attemptId,providerProfileId:profileId,providerId:"openai",billingMode:"free_tier",assignmentVersion:3,checkpoint:{stageId:"plan",id:checkpointId}};
function base(overrides={}){
 const calls={gateway:[],artifact:[],failure:[]};
 const profiles=[source,backup];
 const profileStore={async get(owner,id){assert.equal(owner,userId);return profiles.find(p=>p.id===id)??null;},async list(owner){assert.equal(owner,userId);return profiles;}};
 const artifactStore={async put(x){calls.artifact.push(x);return{resultRef:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",outputDigest:digest};}};
 const stageStore={async getProviderFailureBindingContext(x){calls.failure.push(["context",x]);return binding;},async failStageWithProviderEvidence(x){calls.failure.push(["record",x]);return{outboxEvent:{id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}};}};
 const gateway={async generate(x){calls.gateway.push(x);return{content:"generated output",providerId:"openai",model:"test-model",usage:null};}};
 const executor=createProviderStageExecutionAdapter({
  profileStore,gateway,artifactStore,stageStore,
  buildPrompt:async()=>({prompt:"Do the approved work",taskType:"general"}),
  selectBackupProfile:async({candidates})=>candidates.find(p=>p.id===backupId)??null,
  ...overrides
 });
 return{executor,calls,profiles,profileStore,artifactStore,stageStore};
}

test("provider stage executor uses the exact owner profile and stores only encrypted artifact reference",async()=>{
 const f=base();
 const result=await f.executor({context:{},run,stage,attempt,signal:new AbortController().signal,assertHealthy:async()=>{}});
 assert.deepEqual(result,{status:"success",resultRef:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",outputDigest:digest});
 assert.equal(f.calls.gateway[0].userId,userId);
 assert.equal(f.calls.gateway[0].profileId,profileId);
 assert.equal(f.calls.artifact[0].billingMode,"free_tier");
 assert.equal(f.calls.artifact[0].content,"generated output");
});

test("provider stage executor rejects a profile that changes the durable billing mode",async()=>{
 const f=base();
 const badAttempt={...attempt,billingMode:"paid"};
 await assert.rejects(()=>f.executor({context:{},run,stage,attempt:badAttempt,signal:new AbortController().signal}),/profile is not owner-scoped/);
 assert.equal(f.calls.gateway.length,0);
});

test("trusted provider quota evidence records an explicit same-mode backup outbox event",async()=>{
 const adapter=new AIProviderAdapter({providerId:"openai",fetchImpl:async()=>({
  ok:false,status:429,headers:{get:()=>null},json:async()=>({error:{code:"insufficient_quota"}})
 })});
 const gateway=new AIProviderGateway({vault:{async get(){return"credential-value-at-least-16";}},adapters:{openai:adapter}});
 const f=base({gateway});
 const result=await f.executor({context:{},run,stage,attempt,signal:new AbortController().signal});
 assert.equal(result.status,"failover_pending");
 assert.equal(f.calls.failure[0][0],"context");
 assert.equal(f.calls.failure[1][0],"record");
 const intent=f.calls.failure[1][1].failoverIntent;
 assert.equal(intent.nextProfileId,backupId);
 assert.equal(intent.expectedAssignmentVersion,3);
 assert.equal(intent.evidence.category,"quota_exceeded");
 assert.equal(f.calls.artifact.length,0);
});

test("provider stage executor refuses a backup candidate in another billing mode",async()=>{
 const adapter=new AIProviderAdapter({providerId:"openai",fetchImpl:async()=>({
  ok:false,status:429,headers:{get:()=>null},json:async()=>({error:{code:"insufficient_quota"}})
 })});
 const gateway=new AIProviderGateway({vault:{async get(){return"credential-value-at-least-16";}},adapters:{openai:adapter}});
 const f=base({gateway,selectBackupProfile:async({candidates})=>candidates.find(p=>p.billingMode==="paid")??null});
 await assert.rejects(()=>f.executor({context:{},run,stage,attempt,signal:new AbortController().signal}),/No explicitly selected ready backup profile/);
 assert.equal(f.calls.failure.filter(x=>x[0]==="record").length,0);
});

test("provider stage executor does not create failover for non-limit errors",async()=>{
 const f=base({gateway:{async generate(){const e=new Error("network");throw e;}}});
 await assert.rejects(()=>f.executor({context:{},run,stage,attempt,signal:new AbortController().signal}),/network/);
 assert.equal(f.calls.failure.length,0);
});
