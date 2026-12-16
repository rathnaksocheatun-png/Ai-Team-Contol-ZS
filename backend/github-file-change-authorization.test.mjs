import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createGithubFileChangeAuthorization,createGithubFileChangeExecutor} from "./github-file-change-authorization.mjs";
const request={ownerId:"owner-1",selectedAccountId:"account-1",repositoryId:"repo-42",repositoryFullName:"rathnaksocheatun-png/Ai-Team-Contol-ZS",taskId:"task-226",baseRef:"phase-225-branch-creation-authorization-boundary",baseSha:"a".repeat(40),planDigest:"b".repeat(64)};
const payloads=[
 {operation:"update",path:"backend/app.mjs",content:"export const safe = true;\n",baseExists:true,kind:"file"},
 {operation:"create",path:"backend/new.mjs",content:"export const added = true;\n",baseExists:false,kind:"file"}
];
const sha=s=>createHash("sha256").update(s,"utf8").digest("hex");
function manifest(){return payloads.map(p=>({operation:p.operation,path:p.path,contentSha256:sha(p.content),bytes:Buffer.byteLength(p.content)})).sort((a,b)=>a.path.localeCompare(b.path));}
function hash(value){return createHash("sha256").update(JSON.stringify(value),"utf8").digest("hex");}
function fixture(){
 let consumed=false;const calls=[];
 const changes=manifest(),manifestDigest=hash(changes);
 const approval={id:"file-approval-1",status:"approved",action:"write_files",ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-42",repositoryFullName:request.repositoryFullName,taskId:"task-226",baseRef:request.baseRef,baseSha:request.baseSha,planDigest:request.planDigest,manifestDigest,changes,scopes:["contents:write"],expiresAt:"2035-01-01T00:00:00.000Z"};
 const store={async consumeOnce(input){calls.push(input);if(consumed)return false;consumed=true;return true;}};
 const authorization=createGithubFileChangeAuthorization({store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
 return{approval,request:{...request,manifestDigest},payloads,manifestDigest,calls,authorization,executor:createGithubFileChangeExecutor({authorization})};
}
test("authorizes exact content manifest for preflight only",async()=>{
 const f=fixture(),result=await f.authorization.authorize({approval:f.approval,request:f.request,payloads:f.payloads});
 assert.equal(result.authorizedForPreflight,true);assert.equal(result.manifestDigest,f.manifestDigest);assert.equal(result.changes.length,2);
 assert.equal(result.githubWritesEnabled,false);assert.equal(result.fileWritesEnabled,false);assert.equal(result.branchCreationEnabled,false);
 assert.equal(result.providerCallsEnabled,false);assert.equal(result.mergeEnabled,false);assert.equal(result.deploymentEnabled,false);assert.equal(f.calls.length,1);
});
test("rejects changed file content, path, operation, missing and extra payloads before consuming",async()=>{
 const mutations=[
  f=>f.payloads.map((p,i)=>i? p:{...p,content:"tampered"}),
  f=>f.payloads.map((p,i)=>i? p:{...p,path:"backend/other.mjs"}),
  f=>f.payloads.map((p,i)=>i? p:{...p,operation:"delete"}),
  f=>f.payloads.slice(1),
  f=>[...f.payloads,{operation:"create",path:"backend/extra.mjs",content:"x",baseExists:false}]
 ];
 for(const mutate of mutations){const f=fixture();await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request,payloads:mutate(f)}));assert.equal(f.calls.length,0);}
});
test("rejects mismatched owner, account, repository, task, base and plan",async()=>{
 const patches=[{ownerId:"other"},{selectedAccountId:"other"},{repositoryId:"other"},{repositoryFullName:"other/repo"},{taskId:"other"},{baseRef:"main"},{baseSha:"d".repeat(40)},{planDigest:"e".repeat(64)}];
 for(const patch of patches){const f=fixture();await assert.rejects(f.authorization.authorize({approval:f.approval,request:{...f.request,...patch},payloads:f.payloads}));assert.equal(f.calls.length,0);}
});
test("rejects approval owner/account/repository binding and incorrect action",async()=>{
 const patches=[{ownerId:"other"},{accountId:"other"},{repositoryId:"other"},{action:"create_branch"},{status:"pending"}];
 for(const patch of patches){const f=fixture();f.approval={...f.approval,...patch};await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request,payloads:f.payloads}));assert.equal(f.calls.length,0);}
});
test("rejects expired, revoked, replayed and non-exact scope approvals",async()=>{
 for(const patch of [{expiresAt:"2020-01-01T00:00:00Z"},{scopes:["contents:write","pull_requests:write"]},{scopes:[]}]){const f=fixture();f.approval={...f.approval,...patch};await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request,payloads:f.payloads}));}
 const f=fixture();await f.authorization.authorize({approval:f.approval,request:f.request,payloads:f.payloads});await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request,payloads:f.payloads}),/already consumed/);
});
test("rejects traversal, protected paths, case collisions, symlinks, submodules and binary bytes",async()=>{
 const variants=[
  [{...payloads[0],path:"../secret"}],[{...payloads[0],path:".github/workflows/a.yml"}],
  [{...payloads[0],path:".env"}],[{...payloads[0],path:"backend/CON.txt"}],
  [payloads[0],{...payloads[1],path:"BACKEND/APP.MJS"}],
  [{...payloads[0],isSymlink:true}],[{...payloads[0],mode:"160000"}],
  [{...payloads[0],content:new Uint8Array([0,1,2])}]
 ];
 for(const p of variants){const f=fixture();await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request,payloads:p}));assert.equal(f.calls.length,0);}
});
test("enforces file count, individual and total byte limits",async()=>{
 for(const p of [
  Array.from({length:21},(_,i)=>({operation:"create",path:"src/f"+i+".txt",content:"x",baseExists:false})),
  [{operation:"create",path:"src/large.txt",content:"x".repeat(256*1024+1),baseExists:false}],
  Array.from({length:5},(_,i)=>({operation:"create",path:"src/f"+i+".txt",content:"x".repeat(220*1024),baseExists:false}))
 ]){const f=fixture();await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request,payloads:p}));}
});
test("executor previews only and execute remains unavailable",async()=>{
 const f=fixture(),preview=await f.executor.preview({approval:f.approval,request:f.request,payloads:f.payloads});
 assert.equal(preview.status,200);assert.equal(preview.mode,"dry-run-only");assert.equal(preview.fileWritesEnabled,false);
 const execution=await f.executor.execute({approval:f.approval,request:f.request,payloads:f.payloads});
 assert.equal(execution.status,503);assert.equal(execution.body.fileWritesEnabled,false);
});
test("refuses live file adapter or enabled executor",()=>{
 const f=fixture();assert.throws(()=>createGithubFileChangeExecutor({authorization:f.authorization,enabled:true}),/hard-disabled/);
 assert.throws(()=>createGithubFileChangeExecutor({authorization:f.authorization,fileAdapter:{write(){}}}),/must not be attached/);
});
