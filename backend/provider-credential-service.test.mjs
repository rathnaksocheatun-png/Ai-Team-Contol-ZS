import test from "node:test";
import assert from "node:assert/strict";
import {ProviderCredentialService} from "./provider-credential-service.mjs";
function setup(){
 const secrets=new Map(),profiles=new Map();let n=0;
 const vault={async put(x){const ref="vault-"+(++n);secrets.set(ref,x);return ref;},async delete({userId,secretRef}){const x=secrets.get(secretRef);if(x&&x.userId!==userId)throw Error("denied");secrets.delete(secretRef);}};
 const store={async get(u,id){const x=profiles.get(id);return x?.owner===u?structuredClone(x.profile):null;},async save(u,p){profiles.set(p.id,{owner:u,profile:structuredClone(p)});},async delete(u,id){if(profiles.get(id)?.owner===u)profiles.delete(id);},async list(u){return [...profiles.values()].filter(x=>x.owner===u).map(x=>structuredClone(x.profile));}};
 return {service:new ProviderCredentialService({vault,store,makeId:()=>"profile-"+n}),secrets,profiles};
}
const key="test-credential-value-123456";
test("add returns metadata only and stores secret via vault",async()=>{const h=setup();const p=await h.service.add({userId:"u1",providerId:"openai",model:"m1",credential:key,billingMode:"free_tier"});assert.equal(p.billingMode,"free_tier");assert.equal(p.status,"configured_unverified");assert.equal("secretRef" in p,false);assert.equal(JSON.stringify(p).includes(key),false);assert.equal([...h.secrets.values()][0].credential,key);});
test("rejects unsupported providers and malformed credentials",async()=>{const h=setup();await assert.rejects(()=>h.service.add({userId:"u",providerId:"x",model:"m",credential:key}),/Unsupported/);await assert.rejects(()=>h.service.add({userId:"u",providerId:"openai",model:"m",credential:"short"}),/Credential format/);});
test("user scope prevents reading another user's profile",async()=>{const h=setup();const p=await h.service.add({userId:"u1",providerId:"google",model:"m",credential:key});assert.deepEqual(await h.service.listPublic({userId:"u2"}),[]);await assert.rejects(()=>h.service.replace({userId:"u2",profileId:p.id,credential:key}),/not found/);});
test("replace rotates key and resets verification",async()=>{const h=setup();const p=await h.service.add({userId:"u",providerId:"deepseek",model:"m",credential:key});const old=h.profiles.get(p.id).profile.secretRef;const next=await h.service.replace({userId:"u",profileId:p.id,credential:"replacement-credential-value-789"});assert.equal(next.status,"configured_unverified");assert.equal(next.oldSecretCleanupPending,false);assert.equal(h.secrets.has(old),false);assert.equal(h.secrets.size,1);});
test("remove disables then deletes vault secret and metadata",async()=>{const h=setup();const p=await h.service.add({userId:"u",providerId:"anthropic",model:"m",credential:key});const ref=h.profiles.get(p.id).profile.secretRef;assert.deepEqual(await h.service.remove({userId:"u",profileId:p.id}),{removed:true,cleanupPending:false});assert.equal(h.secrets.has(ref),false);assert.equal(h.profiles.has(p.id),false);});

test("queues cleanup if compensating deletion fails after profile save failure", async () => {
 const secrets=new Map();let n=0,queued;
 const vault={async put(){const ref="secret-"+(++n);secrets.set(ref,true);return ref;},async delete(){throw Error("vault unavailable");}};
 const store={async save(){throw Error("database unavailable");}};
 const cleanupQueue={async enqueue(job){queued=job;}};
 const service=new ProviderCredentialService({vault,store,cleanupQueue,makeId:()=>"profile-1"});
 await assert.rejects(()=>service.add({userId:"user-1",providerId:"openai",model:"m",credential:key}),e=>e.cleanupPending===true);
 assert.equal(queued.reason,"profile_save_failed");
 assert.equal(secrets.size,1);
});
