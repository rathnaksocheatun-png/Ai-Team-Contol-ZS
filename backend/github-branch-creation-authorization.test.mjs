import test from "node:test";
import assert from "node:assert/strict";
import {createGithubBranchCreationAuthorization,createGithubBranchCreationExecutor} from "./github-branch-creation-authorization.mjs";

const request={ownerId:"owner-1",selectedAccountId:"account-1",repositoryId:"repo-42",repositoryFullName:"rathnaksocheatun-png/Ai-Team-Contol-ZS",taskId:"task-225",branchName:"ai-task-task-225",baseRef:"phase-224-secure-branch-file-change-planning",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64)};
function fixture(){
 let consumed=false;const calls=[];
 const approval={id:"branch-approval-1",status:"approved",action:"create_branch",ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-42",repositoryFullName:request.repositoryFullName,taskId:"task-225",branchName:"ai-task-task-225",baseRef:request.baseRef,baseSha:request.baseSha,planDigest:request.planDigest,manifestDigest:request.manifestDigest,scopes:["contents:write"],expiresAt:"2035-01-01T00:00:00.000Z"};
 const store={async consumeOnce(input){calls.push(input);if(consumed)return false;consumed=true;return true;}};
 const authorization=createGithubBranchCreationAuthorization({store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
 return{approval,request,store,calls,authorization,get consumed(){return consumed;}};
}

test("consumes a separate exact branch approval for preflight without enabling GitHub writes",async()=>{
 const f=fixture(),result=await f.authorization.authorize({approval:f.approval,request:f.request});
 assert.equal(result.authorizedForPreflight,true);assert.equal(result.mode,"branch-creation-preflight-only");
 assert.equal(result.branchName,request.branchName);assert.equal(result.branchCreationEnabled,false);
 assert.equal(result.githubWritesEnabled,false);assert.equal(result.fileWritesEnabled,false);
 assert.equal(result.providerCallsEnabled,false);assert.equal(result.mergeEnabled,false);assert.equal(result.deploymentEnabled,false);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].branchName,request.branchName);
});
test("rejects replay and atomic store refusal",async()=>{
 const f=fixture();await f.authorization.authorize({approval:f.approval,request:f.request});
 await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request}),/already consumed/);
});
test("rejects missing approval, pending state, or wrong action",async()=>{
 for(const patch of [{status:"pending"},{action:"write_files"}]){
  const f=fixture();f.approval={...f.approval,...patch};
  await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request}));
  assert.equal(f.calls.length,0);
 }
});
test("binds approval to owner, selected account, repository and exact full name",async()=>{
 for(const patch of [
  {ownerId:"owner-evil"},{selectedAccountId:"account-evil"},{repositoryId:"repo-other"},
  {repositoryFullName:"other/repo"},{expectedNothing:"x"}
 ]){
  const f=fixture();const req={...f.request,...patch};await assert.rejects(f.authorization.authorize({approval:f.approval,request:req}));assert.equal(f.calls.length,0);
 }
});
test("binds exact task, branch, base ref, base SHA, plan and manifest",async()=>{
 for(const patch of [
  {taskId:"task-other"},{branchName:"ai-task-other"},{baseRef:"main"},
  {baseSha:"d".repeat(40)},{planDigest:"d".repeat(64)},{manifestDigest:"e".repeat(64)}
 ]){
  const f=fixture();const req={...f.request,...patch};await assert.rejects(f.authorization.authorize({approval:f.approval,request:req}));assert.equal(f.calls.length,0);
 }
});
test("accepts valid namespaced base refs",async()=>{
 const f=fixture(),req={...f.request,baseRef:"refs/heads/release/stable"};
 const approval={...f.approval,baseRef:req.baseRef};
 const result=await f.authorization.authorize({approval,request:req});
 assert.equal(result.baseRef,"refs/heads/release/stable");
});
test("rejects expired approvals and non-exact scopes",async()=>{
 for(const patch of [{expiresAt:"2020-01-01T00:00:00Z"},{scopes:["contents:write","pull_requests:write"]},{scopes:["administration:write"]},{scopes:[]} ]){
  const f=fixture();f.approval={...f.approval,...patch};await assert.rejects(f.authorization.authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);
 }
});
test("rejects unsafe branch names and malformed repository or base commit",async()=>{
 for(const patch of [
  {branchName:"main"},{branchName:"ai-task-../bad"},{branchName:"ai-task-bad.lock"},
  {repositoryFullName:"../attacker"},{baseSha:"bad"}
 ]){
  const f=fixture();const req={...f.request,...patch};await assert.rejects(f.authorization.authorize({approval:f.approval,request:req}));assert.equal(f.calls.length,0);
 }
});
test("executor previews only and execute always returns disabled",async()=>{
 const f=fixture(),executor=createGithubBranchCreationExecutor({authorization:f.authorization});
 const preview=await executor.preview({approval:f.approval,request:f.request});
 assert.equal(preview.status,200);assert.equal(preview.mode,"dry-run-only");
 assert.equal(preview.branchCreationEnabled,false);assert.equal(preview.githubWritesEnabled,false);
 const result=await executor.execute({approval:f.approval,request:f.request});
 assert.equal(result.status,503);assert.equal(result.body.branchCreationEnabled,false);
});
test("refuses live execution and attached branch adapters",()=>{
 const f=fixture(),adapter={async createBranch(){throw new Error("must not run");}};
 assert.throws(()=>createGithubBranchCreationExecutor({authorization:f.authorization,enabled:true}),/hard-disabled/);
 assert.throws(()=>createGithubBranchCreationExecutor({authorization:f.authorization,branchAdapter:adapter}),/must not be attached/);
 assert.throws(()=>createGithubBranchCreationExecutor({}),/authorization is required/);
});
