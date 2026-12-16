import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createGithubCommitAuthorization,createGithubCommitExecutor} from "./github-commit-authorization.mjs";
const request={ownerId:"owner-1",selectedAccountId:"account-1",repositoryId:"repo-42",repositoryFullName:"rathnaksocheatun-png/Ai-Team-Contol-ZS",taskId:"task-227",branchName:"ai-task-task-227",baseSha:"a".repeat(40),parentSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64)};
const changes=[{operation:"create",path:"backend/new.mjs",mode:"100644",type:"blob",contentSha256:"d".repeat(64)},{operation:"update",path:"backend/app.mjs",mode:"100644",type:"blob",contentSha256:"e".repeat(64)}].sort((a,b)=>a.path.localeCompare(b.path));
const sha=s=>createHash("sha256").update(s,"utf8").digest("hex");
function fixture(){
 let consumed=false;const calls=[],commitMessage="Phase 227: reviewed commit boundary";
 const treeDigest=sha(JSON.stringify(changes)),commitMessageDigest=sha(commitMessage);
 const approval={id:"commit-approval-1",status:"approved",action:"create_commit",ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-42",repositoryFullName:request.repositoryFullName,taskId:"task-227",branchName:request.branchName,baseSha:request.baseSha,parentSha:request.parentSha,planDigest:request.planDigest,manifestDigest:request.manifestDigest,treeDigest,commitMessageDigest,changes,scopes:["contents:write"],expiresAt:"2035-01-01T00:00:00.000Z"};
 const store={async consumeOnce(input){calls.push(input);if(consumed)return false;consumed=true;return true;}};
 const authorization=createGithubCommitAuthorization({store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
 return{approval,request:{...request,treeDigest},changes,commitMessage,calls,authorization,executor:createGithubCommitExecutor({authorization})};
}
async function authorize(f,patch={}){return f.authorization.authorize({approval:{...f.approval,...patch.approval},request:{...f.request,...patch.request},changes:patch.changes??f.changes,commitMessage:patch.commitMessage??f.commitMessage});}
test("authorizes exact commit tree, parent and message for preflight only",async()=>{
 const f=fixture(),r=await authorize(f);
 assert.equal(r.authorizedForPreflight,true);assert.equal(r.treeDigest,f.request.treeDigest);assert.equal(r.parentSha,f.request.baseSha);
 assert.equal(r.commitCreationEnabled,false);assert.equal(r.githubWritesEnabled,false);assert.equal(r.fileWritesEnabled,false);assert.equal(r.branchCreationEnabled,false);
 assert.equal(r.providerCallsEnabled,false);assert.equal(r.mergeEnabled,false);assert.equal(r.deploymentEnabled,false);assert.equal(f.calls.length,1);
});
test("rejects changed tree path, content hash, operation, mode, and extra entries",async()=>{
 const variants=[
  f=>f.changes.map((x,i)=>i?x:{...x,path:"backend/changed.mjs"}),
  f=>f.changes.map((x,i)=>i?x:{...x,contentSha256:"f".repeat(64)}),
  f=>f.changes.map((x,i)=>i?x:{...x,operation:"delete"}),
  f=>f.changes.map((x,i)=>i?x:{...x,mode:"120000"}),
  f=>[...f.changes,{...f.changes[0],path:"backend/extra.mjs"}]
 ];
 for(const mutate of variants){const f=fixture();await assert.rejects(authorize(f,{changes:mutate(f)}));assert.equal(f.calls.length,0);}
});
test("rejects changed commit message, tree digest and plan or manifest digest",async()=>{
 const variants=[f=>({commitMessage:"changed"}),f=>({request:{treeDigest:"f".repeat(64)}}),f=>({request:{planDigest:"f".repeat(64)}}),f=>({request:{manifestDigest:"f".repeat(64)}})];
 for(const mutate of variants){const f=fixture();await assert.rejects(authorize(f,mutate(f)));assert.equal(f.calls.length,0);}
});
test("rejects owner, account, repository, task, branch and base/parent mismatches",async()=>{
 const variants=[{ownerId:"other"},{selectedAccountId:"other"},{repositoryId:"other"},{repositoryFullName:"other/repo"},{taskId:"other"},{branchName:"ai-task-other"},{baseSha:"f".repeat(40)},{parentSha:"f".repeat(40)}];
 for(const patch of variants){const f=fixture();await assert.rejects(authorize(f,{request:patch}));assert.equal(f.calls.length,0);}
});
test("rejects approval identity, wrong action, expiry and broad scopes",async()=>{
 const variants=[{ownerId:"other"},{accountId:"other"},{repositoryId:"other"},{action:"write_files"},{status:"pending"},{expiresAt:"2020-01-01T00:00:00Z"},{scopes:["contents:write","pull_requests:write"]},{scopes:[]}];
 for(const patch of variants){const f=fixture();await assert.rejects(authorize(f,{approval:patch}));}
});
test("consumes commit approval once and rejects replay or revoked store result",async()=>{
 const f=fixture();await authorize(f);await assert.rejects(authorize(f),/already consumed/);
 const revoked=fixture();revoked.authorization=createGithubCommitAuthorization({store:{async consumeOnce(){return false;}},now:()=>Date.parse("2030-01-01T00:00:00Z")});
 await assert.rejects(authorize(revoked),/revoked/);
});
test("rejects unsafe branch refs, protected paths and non-blob tree entries",async()=>{
 const cases=[
  {request:{branchName:"../main"}},{changes:f=>f.changes.map((x,i)=>i?x:{...x,path:".github/workflows/a.yml"})},
  {changes:f=>f.changes.map((x,i)=>i?x:{...x,path:"../secret"})},
  {changes:f=>f.changes.map((x,i)=>i?x:{...x,type:"commit"})},
  {changes:f=>f.changes.map((x,i)=>i?x:{...x,mode:"160000"})}
 ];
 for(const item of cases){const f=fixture();const p={};if(item.request)p.request=item.request;if(item.changes)p.changes=item.changes(f);await assert.rejects(authorize(f,p));}
});
test("executor previews only and execution is always unavailable",async()=>{
 const f=fixture(),preview=await f.executor.preview({approval:f.approval,request:f.request,changes:f.changes,commitMessage:f.commitMessage});
 assert.equal(preview.status,200);assert.equal(preview.mode,"dry-run-only");assert.equal(preview.commitCreationEnabled,false);
 const result=await f.executor.execute();assert.equal(result.status,503);assert.equal(result.body.commitCreationEnabled,false);
});
test("rejects live commit adapter and enabled executor",()=>{
 const f=fixture();assert.throws(()=>createGithubCommitExecutor({authorization:f.authorization,enabled:true}),/hard-disabled/);
 assert.throws(()=>createGithubCommitExecutor({authorization:f.authorization,commitAdapter:{create(){}}}),/must not be attached/);
});
