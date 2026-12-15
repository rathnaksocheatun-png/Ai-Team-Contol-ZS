import test from "node:test";
import assert from "node:assert/strict";
import {PostgresExecutionArtifactMetadataStore} from "./postgres-execution-artifact-metadata-store.mjs";

const owner="11111111-1111-4111-8111-111111111111";
const run="22222222-2222-4222-8222-222222222222";
const stage="build";
const attempt="33333333-3333-4333-8333-333333333333";
const profile="44444444-4444-4444-8444-444444444444";
const artifact="55555555-5555-4555-8555-555555555555";
const record={artifactId:artifact,userId:owner,executionRunId:run,stageId:stage,attemptId:attempt,providerProfileId:profile,
 providerId:"openai",model:"model-a",billingMode:"free_tier",objectKey:"execution-artifacts/"+owner+"/"+run+"/"+artifact,
 sha256:"a".repeat(64),byteLength:32,keyVersion:"key-v1",algorithm:"AES-256-GCM"};
const dbRow={id:artifact,owner_user_id:owner,execution_run_id:run,stage_id:stage,attempt_id:attempt,provider_profile_id:profile,
 provider_id:"openai",model_id:"model-a",billing_mode:"free_tier",object_key:record.objectKey,sha256:record.sha256,
 byte_length:"32",key_version:"key-v1",algorithm:"AES-256-GCM",created_at:"2026-12-15T00:00:00Z"};
function poolFor(handler){
 const calls=[];
 const client={async query(sql,params=[]){calls.push({sql,params});return handler(sql,params,calls);},release(){calls.push({release:true});}};
 return{calls,pool:{async connect(){return client;}}};
}
test("artifact metadata insert is bound to the exact active owner attempt and billing mode",async()=>{
 const {pool,calls}=poolFor((sql,params)=>sql.includes("SELECT 1 FROM task_execution_runs")?{rows:[{ok:1}]}:sql.includes("INSERT INTO task_execution_artifacts")?{rows:[dbRow]}:{rows:[]});
 const store=new PostgresExecutionArtifactMetadataStore({pool});
 const saved=await store.put(record);
 assert.equal(saved.artifactId,artifact);
 assert.equal(saved.userId,owner);
 assert.equal(saved.billingMode,"free_tier");
 assert.ok(calls.some(x=>x.sql.includes("set_config('app.authenticated_user_id'")));
 assert.deepEqual(calls.find(x=>x.sql.includes("SELECT 1 FROM task_execution_runs")).params,[owner,run,attempt,stage,profile,"free_tier"]);
 assert.ok(calls.some(x=>x.sql.includes("a.lease_expires_at>now()")));
 assert.ok(calls.some(x=>x.sql==="COMMIT"));
});

test("artifact metadata insert fails closed if the attempt is no longer active",async()=>{
 const {pool,calls}=poolFor(sql=>({rows:[]}));
 const store=new PostgresExecutionArtifactMetadataStore({pool});
 await assert.rejects(()=>store.put(record),/exact active owner-scoped attempt/);
 assert.ok(calls.some(x=>x.sql==="ROLLBACK"));
 assert.equal(calls.some(x=>typeof x.sql==="string"&&x.sql.includes("INSERT INTO task_execution_artifacts")),false);
});

test("artifact metadata lookup is owner scoped and returns no row for another owner",async()=>{
 const {pool,calls}=poolFor((sql,params)=>sql.includes("SELECT * FROM task_execution_artifacts")?
  (params[0]===owner?{rows:[dbRow]}:{rows:[]}):{rows:[]});
 const store=new PostgresExecutionArtifactMetadataStore({pool});
 const found=await store.get({userId:owner,artifactId:artifact});
 assert.equal(found.objectKey,record.objectKey);
 assert.deepEqual(calls.find(x=>x.sql.includes("SELECT * FROM task_execution_artifacts")).params,[owner,artifact]);
 const absent=await store.get({userId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",artifactId:artifact});
 assert.equal(absent,null);
});

test("artifact metadata rejects invalid billing mode and non-private object key",async()=>{
 const {pool}=poolFor(()=>({rows:[]}));
 const store=new PostgresExecutionArtifactMetadataStore({pool});
 await assert.rejects(()=>store.put({...record,billingMode:"paid-ish"}),/metadata is invalid/);
 await assert.rejects(()=>store.put({...record,objectKey:"https://example.com/file"}),/metadata is invalid/);
});
