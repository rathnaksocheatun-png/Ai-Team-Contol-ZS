import test from "node:test";
import assert from "node:assert/strict";
import {createGithubWriteApprovalGate,computeGithubChangeManifestDigest} from "./github-write-approval-gate.mjs";
const changes=[{operation:"update",path:"src/app.mjs",contentSha256:"d".repeat(64)}];
const request={ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),changes,manifestDigest:computeGithubChangeManifestDigest(changes)};
function fixture(){
 let consumed=false;const calls=[];
 const approval={id:"approval-1",status:"approved",ownerId:"owner-1",accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:request.manifestDigest,scopes:["contents:write","pull_requests:write"],expiresAt:"2035-01-01T00:00:00.000Z"};
 const store={async consumeOnce(input){calls.push(input);if(consumed)return false;consumed=true;return true;}};
 return{approval,request,store,calls,get consumed(){return consumed;}};
}
const gateFor=f=>createGithubWriteApprovalGate({store:f.store,now:()=>Date.parse("2030-01-01T00:00:00Z")});
test("consumes a precisely bound approval but never enables writes or providers",async()=>{
 const f=fixture(),result=await gateFor(f).authorize({approval:f.approval,request:f.request});
 assert.equal(result.authorizedForPreflight,true);assert.equal(result.githubWritesEnabled,false);assert.equal(result.providerCallsEnabled,false);
 assert.equal(result.baseSha,request.baseSha);assert.deepEqual(result.changes,changes);assert.equal(f.calls.length,1);
});
test("computes a deterministic digest from the exact normalized manifest",()=>{
 const reversed=[...changes,{operation:"create",path:"src/new.mjs",contentSha256:"e".repeat(64)}].reverse();
 assert.equal(computeGithubChangeManifestDigest(reversed),computeGithubChangeManifestDigest([...reversed].reverse()));
});
test("rejects changed or forged manifest digest before consuming approval",async()=>{
 for(const patch of [{manifestDigest:"f".repeat(64)},{changes:[{...changes[0],contentSha256:"e".repeat(64)}]},{changes:[{...changes[0],operation:"create"}]}]){
  const f=fixture();const req={...f.request,...patch};await assert.rejects(gateFor(f).authorize({approval:f.approval,request:req}));assert.equal(f.calls.length,0);
 }
});
test("rejects cross-owner, account, and repository approvals",async()=>{
 for(const key of ["ownerId","accountId","repositoryId"]){const f=fixture();f.request={...f.request,[key]:"attacker"};await assert.rejects(gateFor(f).authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);}
});
test("rejects changed base ref, commit, or plan",async()=>{
 for(const [key,value] of [["baseRef","feature"],["baseSha","d".repeat(40)],["planDigest","d".repeat(64)]]){const f=fixture();f.request={...f.request,[key]:value};await assert.rejects(gateFor(f).authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);}
});
test("rejects expired, pending, revoked, and wrong-scope approvals",async()=>{
 for(const patch of [{expiresAt:"2020-01-01T00:00:00Z"},{status:"pending"},{status:"revoked"},{scopes:["contents:write","administration:write"]}]){const f=fixture();f.approval={...f.approval,...patch};await assert.rejects(gateFor(f).authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);}
});
test("rejects workflow, Git metadata, traversal, malformed, duplicate, and unsupported changes",async()=>{
 const invalid=[
  [{operation:"update",path:".github/workflows/ci.yml",contentSha256:"d".repeat(64)}],
  [{operation:"update",path:"src/.github/actions/a.yml",contentSha256:"d".repeat(64)}],
  [{operation:"update",path:".git/config",contentSha256:"d".repeat(64)}],
  [{operation:"update",path:"packages/x/.gitmodules",contentSha256:"d".repeat(64)}],
  [{operation:"update",path:"../outside",contentSha256:"d".repeat(64)}],
  [{operation:"update",path:"/etc/passwd",contentSha256:"d".repeat(64)}],
  [{operation:"update",path:"src//empty.mjs",contentSha256:"d".repeat(64)}],
  [{operation:"update",path:"src\\app.mjs",contentSha256:"d".repeat(64)}],
  [{operation:"delete",path:"src/app.mjs",contentSha256:"d".repeat(64)}],
  [{operation:"update",path:"src/app.mjs",contentSha256:"bad"}],
  [changes[0],changes[0]]
 ];
 for(const value of invalid){const f=fixture();f.request={...f.request,changes:value,manifestDigest:"d".repeat(64)};await assert.rejects(gateFor(f).authorize({approval:f.approval,request:f.request}));assert.equal(f.calls.length,0);}
});
test("rejects replay or atomic store refusal",async()=>{
 const f=fixture(),gate=gateFor(f);await gate.authorize({approval:f.approval,request:f.request});
 await assert.rejects(gate.authorize({approval:f.approval,request:f.request}),/already consumed/);
});
test("fails closed without an atomic approval store",()=>assert.throws(()=>createGithubWriteApprovalGate(),/atomic one-time/));
