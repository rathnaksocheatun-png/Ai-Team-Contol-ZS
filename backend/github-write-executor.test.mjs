import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createGithubWriteExecutor} from "./github-write-executor.mjs";
import {computeGithubChangeManifestDigest} from "./github-write-approval-gate.mjs";
const content="export const ready = true;";
const sha=value=>createHash("sha256").update(value,"utf8").digest("hex");
const payloads=[{path:"src/app.mjs",content}];
const changes=[{operation:"update",path:"src/app.mjs",contentSha256:sha(content)}];
const request={ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:computeGithubChangeManifestDigest(changes),changes};
function fixture(){
 const calls={authorize:0,write:0,provider:0};
 const approvalGate={async authorize(){calls.authorize++;return{authorizedForPreflight:true,approvalId:"approval-1",ownerId:request.ownerId,accountId:request.accountId,repositoryId:request.repositoryId,baseRef:request.baseRef,baseSha:request.baseSha,planDigest:request.planDigest,manifestDigest:request.manifestDigest,changes:Object.freeze(changes),githubWritesEnabled:false,providerCallsEnabled:false};}};
 const writeAdapter={async createBranch(){calls.write++;},async writeFile(){calls.write++;}};
 return{calls,executor:createGithubWriteExecutor({approvalGate}),approval:{id:"approval-1"},request,payloads,writeAdapter};
}
test("previews only the exact approved payload set without invoking write/provider adapters",async()=>{
 const f=fixture(),result=await f.executor.preview({approval:f.approval,request:f.request,payloads:f.payloads});
 assert.equal(result.status,200);assert.equal(result.mode,"dry-run-only");assert.deepEqual(result.operations,[{operation:"update",path:"src/app.mjs",bytes:payloads[0].content.length}]);
 assert.equal(result.githubWritesEnabled,false);assert.equal(result.providerCallsEnabled,false);assert.equal(result.mergeEnabled,false);assert.equal(result.deploymentEnabled,false);
 assert.deepEqual(f.calls,{authorize:1,write:0,provider:0});
});
test("execution endpoint is permanently unavailable even after preview",async()=>{
 const f=fixture();await f.executor.preview({approval:f.approval,request:f.request,payloads:f.payloads});
 const result=await f.executor.execute({approval:f.approval,request:f.request,payloads:f.payloads});
 assert.equal(result.status,503);assert.equal(result.body.githubWritesEnabled,false);assert.equal(result.body.providerCallsEnabled,false);assert.equal(f.calls.write,0);
});
test("rejects missing, extra, duplicate, or changed file payloads",async()=>{
 const invalid=[
  [],
  [...payloads,{path:"README.md",content:"extra"}],
  [payloads[0],payloads[0]],
  [{path:"README.md",content:"wrong path"}],
  [{path:"src/app.mjs",content:42}]
 ];
 for(const value of invalid){const f=fixture();await assert.rejects(f.executor.preview({approval:f.approval,request:f.request,payloads:value}));assert.equal(f.calls.write,0);}
});
test("enforces per-file and total payload size limits",async()=>{
 const f=fixture();await assert.rejects(f.executor.preview({approval:f.approval,request:f.request,payloads:[{path:"src/app.mjs",content:"x".repeat(256*1024+1)}]}),/per-file/);
 const mismatched=fixture();await assert.rejects(mismatched.executor.preview({approval:mismatched.approval,request:mismatched.request,payloads:[{path:"src/app.mjs",content:"different approved content"}]}),/SHA-256/);
 const g=fixture(),manyChanges=Array.from({length:5},(_,i)=>({operation:"update",path:"src/file"+i+".mjs",contentSha256:sha("x".repeat(220*1024))}));
 g.request={...g.request,changes:manyChanges};
 const manyPayloads=manyChanges.map(x=>({path:x.path,content:"x".repeat(220*1024)}));
 const fakeGate={async authorize(){return{authorizedForPreflight:true,approvalId:"a",ownerId:"o",accountId:"a",repositoryId:"r",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64),changes:manyChanges,githubWritesEnabled:false,providerCallsEnabled:false};}};
 const executor=createGithubWriteExecutor({approvalGate:fakeGate});await assert.rejects(executor.preview({approval:{},request:{},payloads:manyPayloads}),/total payload/);
});
test("refuses enabling execution or attaching a live GitHub write adapter",()=>{
 const f=fixture();assert.throws(()=>createGithubWriteExecutor({approvalGate:f.executor,enabled:true}),/hard-disabled/);
 assert.throws(()=>createGithubWriteExecutor({approvalGate:{authorize:async()=>({})},writeAdapter:f.writeAdapter}),/must not be attached/);
});
test("fails closed when the gate does not explicitly return preflight-only flags",async()=>{
 const executor=createGithubWriteExecutor({approvalGate:{authorize:async()=>({authorizedForPreflight:true,githubWritesEnabled:true,providerCallsEnabled:false})}});
 await assert.rejects(executor.preview({approval:{},request:{},payloads}));
});
