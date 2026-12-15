import test from "node:test";
import assert from "node:assert/strict";
import {createGithubWriteApprovalGate} from "./github-write-approval-gate.mjs";
const request={ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64),changes:[{path:"src/app.mjs"}]};
function fixture(){
 let consumed=false;const calls=[];
 const approval={id:"approval-1",status:"approved",ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64),scopes:["contents:write","pull_requests:write"],expiresAt:"2035-01-01T00:00:00.000Z"};
 const store={async consumeOnce(input){calls.push(input);if(consumed)return false;consumed=true;return true;}};
 return{approval,request,store,calls,get consumed(){return consumed;}};
}
test("consumes a precisely bound approval but never enables writes or providers",async()=>{
 const f=fixture(),gate=createGithubWriteApprovalGate({store:f.store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
 const result=await gate.authorize({approval:f.approval,request:f.request});
 assert.equal(result.authorizedForPreflight,true);assert.equal(result.githubWritesEnabled,false);assert.equal(result.providerCallsEnabled,false);
 assert.equal(result.baseSha,request.baseSha);assert.equal(f.calls.length,1);
});
test("rejects cross-owner, account, and repository approvals",async()=>{
 for(const key of ["ownerId","accountId","repositoryId"]){
  const f=fixture();f.request={...f.request,[key]:"attacker"};
  const gate=createGithubWriteApprovalGate({store:f.store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
  await assert.rejects(gate.authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);
 }
});
test("rejects changed base ref, commit, plan, or manifest",async()=>{
 for(const [key,value] of [["baseRef","feature"],["baseSha","d".repeat(40)],["planDigest","d".repeat(64)],["manifestDigest","d".repeat(64)]]){
  const f=fixture();f.request={...f.request,[key]:value};
  const gate=createGithubWriteApprovalGate({store:f.store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
  await assert.rejects(gate.authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);
 }
});
test("rejects expired, pending, revoked, and wrong-scope approvals",async()=>{
 for(const patch of [{expiresAt:"2020-01-01T00:00:00Z"},{status:"pending"},{status:"revoked"},{scopes:["contents:write","administration:write"]}]){
  const f=fixture();f.approval={...f.approval,...patch};
  const gate=createGithubWriteApprovalGate({store:f.store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
  await assert.rejects(gate.authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);
 }
});
test("rejects workflow, Git metadata, traversal, and malformed paths",async()=>{
 for(const path of [".github/workflows/ci.yml","src/.github/actions/a.yml",".git/config","packages/x/.gitmodules","../outside","/etc/passwd","src//empty.mjs"]){
  const f=fixture();f.request={...f.request,changes:[{path}]};
  const gate=createGithubWriteApprovalGate({store:f.store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
  await assert.rejects(gate.authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);
 }
});
test("rejects replay or atomic store refusal",async()=>{
 const f=fixture();let consumed=false;
 f.store={async consumeOnce(){if(consumed)return false;consumed=true;return true;}};
 const gate=createGithubWriteApprovalGate({store:f.store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
 await gate.authorize({approval:f.approval,request:f.request});
 await assert.rejects(gate.authorize({approval:f.approval,request:f.request}),/already consumed/);
});
test("fails closed without an atomic approval store",()=>assert.throws(()=>createGithubWriteApprovalGate(),/atomic one-time/));
