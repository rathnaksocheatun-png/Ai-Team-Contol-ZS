import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createEncryptedExecutionArtifactStore} from "./encrypted-execution-artifact-store.mjs";

const user="11111111-1111-4111-8111-111111111111";
const run="22222222-2222-4222-8222-222222222222";
const attempt="33333333-3333-4333-8333-333333333333";
const profile="44444444-4444-4444-8444-444444444444";
const artifact="55555555-5555-4555-8555-555555555555";
const sha=s=>createHash("sha256").update(new TextEncoder().encode(s)).digest("hex");
function fixture(options={}){
 const records=new Map(),objects=new Map(),deleted=[];
 const driver={
  privateBucket:true,
  async putPrivate({objectKey,bytes,ifAbsent,metadata}){if(ifAbsent&&objects.has(objectKey))return{created:false};objects.set(objectKey,{bytes:new Uint8Array(bytes),metadata});return{created:true};},
  async getPrivate({objectKey}){return objects.get(objectKey)??null;},
  async deletePrivate({objectKey}){deleted.push(objectKey);if(options.deletePrivate)return options.deletePrivate({objectKey,objects});return{deleted:objects.delete(objectKey)};}
 };
 const envelopeCrypto={
  activeKeyVersion:"key-v1",
  async encrypt(bytes,{associatedData,keyVersion}){return{ciphertext:new Uint8Array(bytes.map(x=>x^0x5a)),keyVersion,algorithm:"test-aead"};},
  async decrypt(bytes,{associatedData,keyVersion,algorithm}){assert.equal(keyVersion,"key-v1");assert.equal(algorithm,"test-aead");return new Uint8Array(bytes.map(x=>x^0x5a));}
 };
 const metadataPut=options.metadataPut??(async record=>records.set(record.artifactId,record));
 const metadataGet=options.metadataGet??(async({userId,artifactId})=>{const r=records.get(artifactId);return r?.userId===userId?r:null;});
 const metadataStore={async put(record){await metadataPut(record);records.set(record.artifactId,record);},async get(args){return metadataGet(args);}};
 const cleanupItems=[];
 const cleanupQueue={async enqueue(item){if(options.cleanupEnqueue)await options.cleanupEnqueue(item);cleanupItems.push(item);}};
 const store=createEncryptedExecutionArtifactStore({driver,envelopeCrypto,metadataStore,cleanupQueue,makeId:()=>artifact});
 return{store,records,objects,deleted,driver,cleanupItems};
}
const input={userId:user,executionRunId:run,stageId:"build",attemptId:attempt,providerProfileId:profile,providerId:"openai",model:"test-model",billingMode:"free_tier",content:"safe result artifact"};

test("execution artifact store encrypts privately and verifies owner-scoped round trip",async()=>{
 const f=fixture();
 const saved=await f.store.put(input);
 assert.equal(saved.resultRef,artifact);
 assert.equal(saved.outputDigest,sha(input.content));
 const object=[...f.objects.values()][0];
 assert.notEqual(new TextDecoder().decode(object.bytes),input.content);
 assert.equal(object.metadata.userId,user);
 const loaded=await f.store.get({userId:user,artifactId:artifact});
 assert.equal(loaded.content,input.content);
 assert.equal(loaded.record.billingMode,"free_tier");
});

test("execution artifact store does not disclose another owner's artifact",async()=>{
 const f=fixture();
 await f.store.put(input);
 await assert.rejects(()=>f.store.get({userId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",artifactId:artifact}),/not_found/);
});

test("execution artifact store removes encrypted object when metadata persistence fails",async()=>{
 const f=fixture({metadataPut:async()=>{throw new Error("metadata unavailable");}});
 await assert.rejects(()=>f.store.put(input),/metadata unavailable/);
 assert.equal(f.objects.size,0);
 assert.equal(f.deleted.length,1);
});

test("execution artifact store rejects mismatched stored metadata and corrupted plaintext",async()=>{
 const f=fixture();
 await f.store.put(input);
 const [key,obj]=[...f.objects.entries()][0];
 obj.metadata.sha256="0".repeat(64);
 await assert.rejects(()=>f.store.get({userId:user,artifactId:artifact}),/metadata_mismatch/);
 f.objects.set(key,{...obj,metadata:{...obj.metadata,sha256:sha(input.content)}});
 obj.bytes[0]^=1;
 await assert.rejects(()=>f.store.get({userId:user,artifactId:artifact}),/integrity_failed/);
});

test("execution artifact store validates identifiers, billing mode, and size before storage",async()=>{
 const f=fixture();
 await assert.rejects(()=>f.store.put({...input,billingMode:"paid-ish"}),/request_invalid/);
 await assert.rejects(()=>f.store.put({...input,attemptId:"bad"}),/request_invalid/);
 await assert.rejects(()=>f.store.put({...input,content:"x".repeat(500000)}),/content_too_large/);
 assert.equal(f.objects.size,0);
});


test("execution artifact store queues orphan cleanup when object deletion fails",async()=>{
 const f=fixture({metadataPut:async()=>{throw new Error("metadata unavailable");},deletePrivate:async()=>{throw new Error("object store unavailable");}});
 await assert.rejects(()=>f.store.put(input),/metadata unavailable/);
 assert.equal(f.cleanupItems.length,1);
 assert.equal(f.cleanupItems[0].artifactId,artifact);
 assert.equal(f.cleanupItems[0].reason,"metadata_persist_failed");
 assert.equal(f.cleanupItems[0].objectKey,"execution-artifacts/"+user+"/"+run+"/"+artifact);
});

test("execution artifact store fails closed when orphan cleanup cannot be durably queued",async()=>{
 const f=fixture({metadataPut:async()=>{throw new Error("metadata unavailable");},deletePrivate:async()=>{throw new Error("object store unavailable");},cleanupEnqueue:async()=>{throw new Error("queue unavailable");}});
 await assert.rejects(()=>f.store.put(input),e=>e.code==="execution_artifact_orphan_cleanup_unqueued");
});
