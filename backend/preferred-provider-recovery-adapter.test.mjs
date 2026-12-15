import test from "node:test";
import assert from "node:assert/strict";
import {createPreferredProviderRecoveryAdapter} from "./preferred-provider-recovery-adapter.mjs";

const user="11111111-1111-4111-8111-111111111111";
const run="22222222-2222-4222-8222-222222222222";
const preferredId="33333333-3333-4333-8333-333333333333";
const backupId="44444444-4444-4444-8444-444444444444";
const checkpointId="55555555-5555-4555-8555-555555555555";
const preferred={id:preferredId,providerId:"openai",model:"model-a",billingMode:"free_tier",status:"ready",enabled:true};
const assignment={role:"planner",preferredProfileId:preferredId,activeProfileId:backupId,billingMode:"free_tier",version:4};
const completed={stageId:"plan-backup",role:"planner",sequenceNo:2,status:"completed",providerProfileId:backupId,checkpointId};
function fixture({health={verified:true},profile=preferred,stages=[completed],assignmentState=assignment}={}){
 const calls=[];
 const profileStore={async get(owner,id){assert.equal(owner,user);assert.equal(id,preferredId);return profile;}};
 const failoverStore={
  async getForRun(owner,id){assert.equal(owner,user);assert.equal(id,run);return[assignmentState];},
  async restorePreferredAtCheckpoint(args){calls.push(args);return{...assignmentState,activeProfileId:preferredId,version:5};}
 };
 const stageStore={async listForRun(args){assert.deepEqual(args,{executionRunId:run,userId:user});return stages;}};
 const adapter=createPreferredProviderRecoveryAdapter({profileStore,failoverStore,stageStore,probePreferred:async args=>{calls.push({probe:args});return health;},makeCorrelationId:()=>"recovered-correlation"});
 return{adapter,calls};
}
const input={context:{},run:{id:run,user_id:user},stage:{stageId:"plan-backup",role:"planner"},signal:new AbortController().signal};

test("preferred provider restores only after verified recovery at a completed backup checkpoint",async()=>{
 const f=fixture();
 const result=await f.adapter(input);
 assert.equal(result.status,"preferred_restored");
 assert.equal(result.checkpointId,checkpointId);
 assert.equal(f.calls[0].probe.profile.id,preferredId);
 assert.deepEqual(f.calls[1],{executionRunId:run,userId:user,role:"planner",correlationId:"recovered-correlation",expectedVersion:4,checkpointId});
});

test("preferred provider remains substituted when the health probe is not verified",async()=>{
 const f=fixture({health:{verified:false}});
 const result=await f.adapter(input);
 assert.equal(result.status,"preferred_not_recovered");
 assert.equal(f.calls.length,1);
});

test("preferred provider is not probed without a completed checkpoint from the active substitute",async()=>{
 const f=fixture({stages:[]});
 const result=await f.adapter(input);
 assert.equal(result.status,"no_safe_checkpoint");
 assert.equal(f.calls.length,0);
});

test("preferred provider recovery never changes billing mode",async()=>{
 const f=fixture({profile:{...preferred,billingMode:"paid"}});
 const result=await f.adapter(input);
 assert.equal(result.status,"preferred_profile_not_ready");
 assert.equal(f.calls.length,0);
});

test("preferred provider recovery does nothing when the preferred profile is already active",async()=>{
 const f=fixture({assignmentState:{...assignment,activeProfileId:preferredId}});
 const result=await f.adapter(input);
 assert.equal(result.status,"preferred_already_active");
 assert.equal(f.calls.length,0);
});

test("preferred provider recovery requires a trusted probe adapter",()=>{
 assert.throws(()=>createPreferredProviderRecoveryAdapter(),/owner-scoped provider profile store/);
});
