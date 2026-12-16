import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createGithubPullRequestAuthorization,createGithubPullRequestExecutor} from "./github-pull-request-authorization.mjs";
const request={ownerId:"owner-1",selectedAccountId:"account-1",repositoryId:"repo-42",repositoryFullName:"rathnaksocheatun-png/Ai-Team-Contol-ZS",taskId:"task-228",headBranch:"phase-228-feature",baseBranch:"main",headSha:"a".repeat(40),baseSha:"b".repeat(40),planDigest:"c".repeat(64),manifestDigest:"d".repeat(64),title:"Phase 228: guarded draft PR",body:"Draft pull request preview for review.",draft:true,maintainerCanModify:false};
const hash=s=>createHash("sha256").update(s,"utf8").digest("hex");
function fixture(){
 let consumed=false;const calls=[];
 const approval={id:"pr-approval-1",status:"approved",action:"create_pull_request",ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-42",repositoryFullName:request.repositoryFullName,taskId:"task-228",headBranch:request.headBranch,baseBranch:request.baseBranch,headSha:request.headSha,baseSha:request.baseSha,planDigest:request.planDigest,manifestDigest:request.manifestDigest,titleDigest:hash(request.title),bodyDigest:hash(request.body),draft:true,maintainerCanModify:false,scopes:["pull_requests:write"],expiresAt:"2035-01-01T00:00:00.000Z"};
 const store={async consumeOnce(input){calls.push(input);if(consumed)return false;consumed=true;return true;}};
 const authorization=createGithubPullRequestAuthorization({store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
 return{approval,request,calls,authorization,executor:createGithubPullRequestExecutor({authorization})};
}
async function authorize(f,patch={}){return f.authorization.authorize({approval:{...f.approval,...patch.approval},request:{...f.request,...patch.request}});}
test("authorizes exact draft PR metadata for preview only",async()=>{
 const f=fixture(),r=await authorize(f);
 assert.equal(r.authorizedForPreflight,true);assert.equal(r.draft,true);assert.equal(r.maintainerCanModify,false);
 assert.equal(r.pullRequestCreationEnabled,false);assert.equal(r.githubWritesEnabled,false);assert.equal(r.mergeEnabled,false);assert.equal(r.deploymentEnabled,false);assert.equal(r.providerCallsEnabled,false);assert.equal(f.calls.length,1);
});
test("rejects changed head/base refs, SHAs, task and repository identity",async()=>{
 const patches=[{headBranch:"other"},{baseBranch:"other"},{headSha:"e".repeat(40)},{baseSha:"f".repeat(40)},{taskId:"other"},{repositoryId:"other"},{repositoryFullName:"other/repo"},{selectedAccountId:"other"},{ownerId:"other"}];
 for(const patch of patches){const f=fixture();await assert.rejects(authorize(f,{request:patch}));assert.equal(f.calls.length,0);}
});
test("rejects changed plan, manifest, title and body",async()=>{
 const patches=[{planDigest:"e".repeat(64)},{manifestDigest:"f".repeat(64)},{title:"Changed title"},{body:"Changed body"}];
 for(const patch of patches){const f=fixture();await assert.rejects(authorize(f,{request:patch}));assert.equal(f.calls.length,0);}
});
test("requires exact draft and disables maintainer modifications",async()=>{
 for(const patch of [{draft:false},{maintainerCanModify:true}]){const f=fixture();await assert.rejects(authorize(f,{request:patch}));assert.equal(f.calls.length,0);}
});
test("rejects pending, wrong action, wrong identity, expiry and broad scopes",async()=>{
 const patches=[{status:"pending"},{action:"merge_pull_request"},{ownerId:"other"},{accountId:"other"},{repositoryId:"other"},{expiresAt:"2020-01-01T00:00:00Z"},{scopes:["pull_requests:write","contents:write"]},{scopes:[]}];
 for(const patch of patches){const f=fixture();await assert.rejects(authorize(f,{approval:patch}));}
});
test("rejects invalid refs, same head/base, malformed SHAs and invalid metadata",async()=>{
 const patches=[{headBranch:"../main"},{baseBranch:"feature//bad"},{headBranch:"main",baseBranch:"main"},{headSha:"bad"},{baseSha:"bad"},{title:" "},{body:""},{title:"x".repeat(201)},{body:"x".repeat(12001)}];
 for(const patch of patches){const f=fixture();await assert.rejects(authorize(f,{request:patch}));}
});
test("consumes approval once and rejects replay or revoked state",async()=>{
 const f=fixture();await authorize(f);await assert.rejects(authorize(f),/already consumed/);
 const revoked=fixture();revoked.authorization=createGithubPullRequestAuthorization({store:{async consumeOnce(){return false;}},now:()=>Date.parse("2030-01-01T00:00:00Z")});
 await assert.rejects(authorize(revoked),/revoked/);
});
test("executor previews draft PR only and execute remains disabled",async()=>{
 const f=fixture(),preview=await f.executor.preview({approval:f.approval,request:f.request});
 assert.equal(preview.status,200);assert.equal(preview.mode,"dry-run-only");assert.equal(preview.draft,true);assert.equal(preview.pullRequestCreationEnabled,false);
 const result=await f.executor.execute();assert.equal(result.status,503);assert.equal(result.body.pullRequestCreationEnabled,false);
});
test("rejects live PR adapter and enabled executor",()=>{
 const f=fixture();assert.throws(()=>createGithubPullRequestExecutor({authorization:f.authorization,enabled:true}),/hard-disabled/);
 assert.throws(()=>createGithubPullRequestExecutor({authorization:f.authorization,pullRequestAdapter:{create(){}}}),/must not be attached/);
});
