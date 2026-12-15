import test from "node:test";
import assert from "node:assert/strict";
import {createProductionProviderExecutionAdapters} from "./production-provider-execution-adapters.mjs";

function deps(overrides={}){
 return {
  pool:{async query(){return{rows:[]};},async connect(){return{async query(){return{rows:[]};},release(){}};}},
  profileStore:{async get(){return null;},async list(){return[];}},
  gateway:{async generate(){throw new Error("must not call during construction");}},
  artifactDriver:{privateBucket:true,async putPrivate(){return{created:true};},async getPrivate(){return null;},async deletePrivate(){return{deleted:true};}},
  artifactEnvelopeCrypto:{activeKeyVersion:"key-v1",async encrypt(){return{ciphertext:new Uint8Array([1]),keyVersion:"key-v1",algorithm:"AES-256-GCM"};},async decrypt(){return new Uint8Array();}},
  artifactCleanupQueue:{async enqueue(){}},
  buildPrompt:async()=>({prompt:"approved prompt"}),
  selectBackupProfile:async()=>null,
  ...overrides
 };
}
test("production execution composition builds trusted adapters but never activates a worker",()=>{
 const bundle=createProductionProviderExecutionAdapters(deps());
 assert.equal(bundle.workerActivation,"disabled");
 assert.equal(typeof bundle.loadContext,"function");
 assert.equal(typeof bundle.createOrchestrator,"function");
 assert.equal(typeof bundle.executeAttempt,"function");
 assert.equal(typeof bundle.stageStore.claimStageAttempt,"function");
 assert.equal(typeof bundle.failoverStore.processOutboxEvent,"function");
 assert.equal(bundle.artifactStore.publicUrlsAllowed,false);
});
test("production execution composition fails closed without private encrypted storage",()=>{
 assert.throws(()=>createProductionProviderExecutionAdapters(deps({artifactDriver:null,artifactEnvelopeCrypto:null})),/not configured/);
 assert.throws(()=>createProductionProviderExecutionAdapters(deps({artifactDriver:null})),/must be supplied together/);
});


test("production execution composition exposes preferred-provider recovery only when a trusted probe is injected",()=>{
 const withRecovery=createProductionProviderExecutionAdapters(deps({probePreferred:async()=>({verified:false})}));
 assert.equal(typeof withRecovery.reconcileProviderAssignments,"function");
 const withoutRecovery=createProductionProviderExecutionAdapters(deps());
 assert.equal(withoutRecovery.reconcileProviderAssignments,null);
});
