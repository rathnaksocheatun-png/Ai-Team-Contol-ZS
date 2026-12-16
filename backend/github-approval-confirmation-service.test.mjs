import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createGithubApprovalConfirmationService} from "./github-approval-confirmation-service.mjs";

const digest="a".repeat(64),sha="b".repeat(40),expiresAt="2030-01-01T00:10:00.000Z";
const review={taskId:"11111111-1111-4111-8111-111111111111",accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:sha,planDigest:digest,manifestDigest:digest,changes:[{operation:"create",path:"src/app.js",contentSha256:digest,baseContentSha256:null,bytes:120}],totalFiles:1,totalBytes:120,expiresAt};
const token="t".repeat(48);
const hash=v=>createHash("sha256").update(v).digest("hex");
function setup({userId="owner-1",clock="2030-01-01T00:01:00.000Z",failAuth=false,verifyReview=async({submittedReview})=>submittedReview}={}){
 let current=clock;const challenges=new Map(),approvals=[],calls=[];
 const store={
  async createConfirmationChallenge(v){calls.push("prepare");challenges.set(v.challengeId,{...v,consumed:false});},
  async confirmAndCreateApproval(v){
   calls.push("confirm");const c=challenges.get(v.challengeId);
   if(!c||c.userId!==v.userId||c.tokenHash!==v.tokenHash||c.consumed||new Date(c.expiresAt)<=new Date(v.confirmedAt)||new Date(c.review.expiresAt)<=new Date(v.confirmedAt))return null;
   c.consumed=true;const a={id:"approval-"+(approvals.length+1),...c.review,status:"approved"};approvals.push(a);return a;
  }
 };
 const api=createGithubApprovalConfirmationService({store,authenticate:async()=>{if(failAuth)throw Error("no auth");return{userId};},verifyReview,now:()=>new Date(current),randomToken:()=>token});
 return{api,challenges,approvals,calls,setClock:v=>{current=v;}};
}
test("does not prepare a challenge when the server-side review verifier rejects client metadata",async()=>{
 const f=setup({verifyReview:async()=>null});
 const result=await f.api.prepare({body:{...review,repositoryId:"attacker-repository",baseSha:"c".repeat(40)}});
 assert.equal(result.status,409);assert.equal(result.body.error,"Approval review could not be verified against the server-side plan.");
 assert.equal(f.calls.length,0);assert.equal(f.challenges.size,0);assert.equal(f.approvals.length,0);
});
test("requires an explicit server-side review verifier at construction",()=>{
 assert.throws(()=>createGithubApprovalConfirmationService({store:{createConfirmationChallenge:async()=>{},confirmAndCreateApproval:async()=>null},authenticate:async()=>({userId:"owner-1"})}),/server-side review verification/);
});
test("prepares a review challenge but creates no approval until explicit confirmation",async()=>{
 const f=setup();const r=await f.api.prepare({body:review});
 assert.equal(r.status,201);assert.equal(r.body.challenge.requiresExplicitConfirmation,true);assert.equal(r.body.challenge.review.taskId,review.taskId);assert.equal(r.body.challenge.review.changes[0].path,"src/app.js");
 assert.equal(r.body.challenge.token,token);assert.equal(f.approvals.length,0);assert.equal(f.calls.join(","),"prepare");
});
test("confirmation creates one approval from server-stored review and is one-time",async()=>{
 const f=setup();const prepared=await f.api.prepare({body:review});const b={challengeId:prepared.body.challenge.id,token};
 const first=await f.api.confirm({body:b});assert.equal(first.status,201);assert.equal(first.body.approval.repositoryId,"repo-1");assert.equal(first.body.approval.taskId,review.taskId);
 assert.equal((await f.api.confirm({body:b})).status,409);assert.equal(f.approvals.length,1);
});
test("confirmation cannot alter review fields supplied by the client and enforces least privilege",async()=>{
 const f=setup();const prepared=await f.api.prepare({body:{...review,scopes:["admin:write"]}});
 const result=await f.api.confirm({body:{challengeId:prepared.body.challenge.id,token,repositoryId:"attacker-repo",scopes:["admin:write"]}});
 assert.equal(result.status,201);assert.equal(result.body.approval.repositoryId,"repo-1");
 assert.deepEqual(result.body.approval.scopes,["contents:write","pull_requests:write"]);
});
test("rejects approvals outside the fifteen-minute window",async()=>{
 const f=setup();assert.equal((await f.api.prepare({body:{...review,expiresAt:"2030-01-01T00:30:00Z"}})).status,400);
});
test("rejects unauthenticated preparation and confirmation",async()=>{
 const f=setup({failAuth:true});assert.equal((await f.api.prepare({body:review})).status,401);
 assert.equal((await f.api.confirm({body:{challengeId:"challenge-1",token}})).status,401);assert.equal(f.calls.length,0);
});
test("rejects a token from a different owner",async()=>{
 const f=setup();const prepared=await f.api.prepare({body:review});
 const other=setup({userId:"owner-2"});const r=await other.api.confirm({body:{challengeId:prepared.body.challenge.id,token}});
 assert.equal(r.status,409);assert.equal(f.approvals.length,0);
});
test("rejects malformed or expired challenges",async()=>{
 const f=setup();assert.equal((await f.api.confirm({body:{challengeId:"bad id",token}})).status,400);
 const expired=setup();const prepared=await expired.api.prepare({body:review});expired.setClock("2030-01-01T00:06:01.000Z");
 assert.equal((await expired.api.confirm({body:{challengeId:prepared.body.challenge.id,token}})).status,409);
});

test("requires the trusted review to include a valid Build task UUID",async()=>{
 const f=setup();
 assert.equal((await f.api.prepare({body:{...review,taskId:"not-a-task-id"}})).status,400);
 assert.equal((await f.api.prepare({body:{accountId:review.accountId,repositoryId:review.repositoryId,baseRef:review.baseRef,baseSha:review.baseSha,planDigest:review.planDigest,manifestDigest:review.manifestDigest,expiresAt:review.expiresAt}})).status,400);
 assert.equal(f.challenges.size,0);
});


test("rejects malformed or incomplete file manifests before creating a challenge",async()=>{
 const f=setup();
 const malformed=await f.api.prepare({body:{...review,totalBytes:121}});
 assert.equal(malformed.status,400);
 const unsafe=await f.api.prepare({body:{...review,changes:[{...review.changes[0],path:"../secret.js"}]}});
 assert.equal(unsafe.status,400);
 assert.equal(f.challenges.size,0);assert.equal(f.approvals.length,0);
});
