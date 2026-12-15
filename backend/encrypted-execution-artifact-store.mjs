import { createHash, randomUUID } from "node:crypto";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS=new Set(["openai","anthropic","google","deepseek","xai"]);
const ROLES=new Set(["planner","developer","reviewer","coordinator"]);
const MODES=new Set(["free_tier","paid"]);
const MAX_BYTES=400*1024;
const fail=code=>{const e=new Error(code);e.name="ExecutionArtifactStorageError";e.code=code;throw e;};
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const copy=bytes=>new Uint8Array(bytes);
const validId=(v)=>typeof v==="string"&&UUID.test(v);
const validText=(v,max=128)=>typeof v==="string"&&v.trim().length>0&&v.length<=max;

function validate({driver,envelopeCrypto,metadataStore,cleanupQueue,maxBytes}){
 if(!driver||driver.privateBucket!==true||!["putPrivate","getPrivate","deletePrivate"].every(k=>typeof driver[k]==="function"))fail("execution_artifact_private_driver_required");
 if(!envelopeCrypto||typeof envelopeCrypto.encrypt!=="function"||typeof envelopeCrypto.decrypt!=="function"||!validText(envelopeCrypto.activeKeyVersion,128))fail("execution_artifact_envelope_crypto_required");
 if(!metadataStore||!["put","get"].every(k=>typeof metadataStore[k]==="function"))fail("execution_artifact_metadata_store_required");
 if(!cleanupQueue||typeof cleanupQueue.enqueue!=="function")fail("execution_artifact_cleanup_queue_required");
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>MAX_BYTES)fail("execution_artifact_size_limit_invalid");
}

/**
 * Private encrypted result-artifact storage. The driver must enforce private ACLs,
 * TLS, and conditional object creation. Metadata persistence must independently
 * enforce owner/run/stage/attempt binding. No public URL is ever returned.
 */
export function createEncryptedExecutionArtifactStore({driver,envelopeCrypto,metadataStore,cleanupQueue,maxBytes=MAX_BYTES,makeId=randomUUID}={}){
 validate({driver,envelopeCrypto,metadataStore,cleanupQueue,maxBytes});
 async function put({userId,executionRunId,stageId,attemptId,providerProfileId,providerId,model,billingMode,content}){
  if(!validId(userId)||!validId(executionRunId)||!validId(attemptId)||!validId(providerProfileId)||
     !validText(stageId,128)||!PROVIDERS.has(providerId)||!validText(model,128)||
     !MODES.has(billingMode)||typeof content!=="string"||!content.trim())fail("execution_artifact_request_invalid");
  const bytes=new TextEncoder().encode(content);
  if(bytes.byteLength>maxBytes)fail("execution_artifact_content_too_large");
  const digest=hash(bytes),artifactId=makeId();
  if(!validId(artifactId))fail("execution_artifact_id_invalid");
  const associatedData={userId,executionRunId,stageId,attemptId,artifactId};
  const encrypted=await envelopeCrypto.encrypt(copy(bytes),{associatedData,keyVersion:envelopeCrypto.activeKeyVersion});
  if(!encrypted||!(encrypted.ciphertext instanceof Uint8Array)||encrypted.ciphertext.byteLength<1||
     encrypted.ciphertext.byteLength>maxBytes+64*1024||encrypted.keyVersion!==envelopeCrypto.activeKeyVersion||
     !validText(encrypted.algorithm,64))fail("execution_artifact_encryption_result_invalid");
  const objectKey="execution-artifacts/"+userId+"/"+executionRunId+"/"+artifactId;
  const stored=await driver.putPrivate({objectKey,bytes:copy(encrypted.ciphertext),ifAbsent:true,contentType:"application/octet-stream",
   metadata:{userId,executionRunId,stageId,attemptId,artifactId,sha256:digest,keyVersion:encrypted.keyVersion,algorithm:encrypted.algorithm}});
  if(!stored||stored.created!==true)fail("execution_artifact_object_create_failed");
  const record=Object.freeze({artifactId,userId,executionRunId,stageId,attemptId,providerProfileId,providerId,model,billingMode,
   objectKey,sha256:digest,byteLength:bytes.byteLength,keyVersion:encrypted.keyVersion,algorithm:encrypted.algorithm});
  try{await metadataStore.put(record);}
  catch(error){
   let deleted=false;
   try{const result=await driver.deletePrivate({objectKey});deleted=result?.deleted===true;}catch{}
   if(!deleted){
    try{await cleanupQueue.enqueue({userId,executionRunId,artifactId,objectKey,reason:"metadata_persist_failed"});}
    catch{fail("execution_artifact_orphan_cleanup_unqueued");}
   }
   throw error;
  }
  return Object.freeze({resultRef:artifactId,outputDigest:digest,byteLength:bytes.byteLength});
 }
 async function get({userId,artifactId}){
  if(!validId(userId)||!validId(artifactId))fail("execution_artifact_lookup_invalid");
  const record=await metadataStore.get({userId,artifactId});
  if(!record||record.userId!==userId||record.artifactId!==artifactId||
     !validId(record.executionRunId)||!validId(record.attemptId)||!validText(record.stageId,128)||
     !/^([a-f0-9]{64})$/.test(record.sha256||""))fail("execution_artifact_not_found");
  const stored=await driver.getPrivate({objectKey:record.objectKey});
  const m=stored?.metadata;
  if(!stored||!(stored.bytes instanceof Uint8Array)||!m||m.userId!==userId||m.executionRunId!==record.executionRunId||
     m.stageId!==record.stageId||m.attemptId!==record.attemptId||m.artifactId!==artifactId||m.sha256!==record.sha256||
     m.keyVersion!==record.keyVersion||m.algorithm!==record.algorithm)fail("execution_artifact_metadata_mismatch");
  const plain=await envelopeCrypto.decrypt(copy(stored.bytes),{associatedData:{userId,executionRunId:record.executionRunId,stageId:record.stageId,attemptId:record.attemptId,artifactId},
   keyVersion:record.keyVersion,algorithm:record.algorithm});
  if(!(plain instanceof Uint8Array)||plain.byteLength!==record.byteLength||hash(plain)!==record.sha256)fail("execution_artifact_integrity_failed");
  return Object.freeze({record,content:new TextDecoder("utf-8",{fatal:true}).decode(plain)});
 }
 return Object.freeze({put,get,maxBytes,encryptedAtRestRequired:true,publicUrlsAllowed:false});
}

export const EXECUTION_ARTIFACT_STORAGE_CONTRACT=Object.freeze({
 enabled:false,providerConfigured:false,privateBucketRequired:true,envelopeEncryptionRequired:true,
 ownerScopedMetadataRequired:true,publicUrlsAllowed:false,maxBytes:MAX_BYTES
});
