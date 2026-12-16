import test from "node:test";
import assert from "node:assert/strict";
import {createGithubApprovalReviewApi} from "./github-approval-review-api.mjs";

const userId="11111111-1111-4111-8111-111111111111";
const taskId="22222222-2222-4222-8222-222222222222";
const review={taskId,accountId:"33333333-3333-4333-8333-333333333333",repositoryId:"repo-1",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64),changes:[{operation:"create",path:"src/app.js",contentSha256:"d".repeat(64),baseContentSha256:null,bytes:12}],totalFiles:1,totalBytes:12,expiresAt:"2030-01-01T00:10:00.000Z"};

test("returns only the authenticated owner's server-verified review for a selected task",async()=>{
 let called;
 const api=createGithubApprovalReviewApi({changePlanVerifier:{async verify(input){called=input;return review;}}});
 const result=await api.get({auth:{userId},params:{taskId}});
 assert.equal(result.status,200);assert.deepEqual(result.body,{review});assert.deepEqual(called,{userId,taskId});
});
test("rejects missing authentication and malformed task identifiers before verification",async()=>{
 let calls=0;const api=createGithubApprovalReviewApi({changePlanVerifier:{async verify(){calls++;return review;}}});
 assert.equal((await api.get({params:{taskId}})).status,401);
 assert.equal((await api.get({auth:{userId},params:{taskId:"not-a-uuid"}})).status,400);
 assert.equal(calls,0);
});
test("does not disclose whether another owner's task or plan exists",async()=>{
 const api=createGithubApprovalReviewApi({changePlanVerifier:{async verify(){return null;}}});
 assert.equal((await api.get({auth:{userId},params:{taskId}})).status,404);
});
test("maps source verifier failures to a generic unavailable response",async()=>{
 const api=createGithubApprovalReviewApi({changePlanVerifier:{async verify(){throw Error("private GitHub source response");}}});
 const result=await api.get({auth:{userId},params:{taskId}});
 assert.equal(result.status,503);assert.deepEqual(result.body,{error:"Approval review is temporarily unavailable."});
});
