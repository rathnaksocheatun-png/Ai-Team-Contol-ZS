import test from "node:test";
import assert from "node:assert/strict";
import {createGithubApprovalReviewResolver} from "./github-approval-review-resolver.mjs";
import {createGithubApprovalConfirmationApi} from "./github-approval-confirmation-api.mjs";

const userId="11111111-1111-4111-8111-111111111111";
const taskId="22222222-2222-4222-8222-222222222222";
const trusted={taskId,accountId:"33333333-3333-4333-8333-333333333333",repositoryId:"98765",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64),changes:[{operation:"create",path:"src/app.js",contentSha256:"d".repeat(64),baseContentSha256:null,bytes:120}],totalFiles:1,totalBytes:120,expiresAt:"2030-01-01T00:10:00.000Z"};
test("uses only the browser task selector and returns server-verified review fields",async()=>{
 let call;
 const resolve=createGithubApprovalReviewResolver({changePlanVerifier:{async verify(input){call=input;return trusted;}}});
 const result=await resolve({userId,submittedReview:{taskId,accountId:"attacker",repositoryId:"evil",baseSha:"d".repeat(40),planDigest:"e".repeat(64),manifestDigest:"f".repeat(64),expiresAt:"2099-01-01T00:00:00Z",scopes:["admin:write"]}});
 assert.deepEqual(call,{userId,taskId});
 assert.deepEqual(result,trusted);
});
test("rejects missing, malformed, or mismatched task selectors without trusting review fields",async()=>{
 let calls=0;
 const resolve=createGithubApprovalReviewResolver({changePlanVerifier:{async verify(input){calls++;return{...trusted,taskId:"44444444-4444-4444-8444-444444444444"};}}});
 assert.equal(await resolve({userId,submittedReview:{accountId:trusted.accountId}}),null);
 assert.equal(await resolve({userId,submittedReview:{...trusted,taskId:"not-a-uuid"}}),null);
 assert.equal(await resolve({userId,submittedReview:{taskId}}),null);
 assert.equal(calls,1);
});
test("approval API can compose the trusted task verifier and stores only its resolved review",async()=>{
 let challenge;
 const store={async createConfirmationChallenge(input){challenge=input;},async confirmAndCreateApproval(){return null;}};
 const api=createGithubApprovalConfirmationApi({store,changePlanVerifier:{async verify({userId:owner,taskId:id}){assert.equal(owner,userId);assert.equal(id,taskId);return trusted;}},now:()=>new Date("2030-01-01T00:01:00.000Z"),randomToken:()=>"t".repeat(48)});
 const result=await api.prepare({auth:{userId},body:{...trusted,accountId:"attacker-account",repositoryId:"attacker-repo",baseSha:"d".repeat(40),planDigest:"e".repeat(64)}});
 assert.equal(result.status,201);
 assert.equal(challenge.review.taskId,taskId);
 assert.equal(challenge.review.accountId,trusted.accountId);
 assert.equal(challenge.review.repositoryId,trusted.repositoryId);
 assert.equal(challenge.review.baseSha,trusted.baseSha);
 assert.equal(challenge.review.planDigest,trusted.planDigest);
});
test("API refuses ambiguous dual verifier configuration",()=>{
 assert.throws(()=>createGithubApprovalConfirmationApi({store:{createConfirmationChallenge:async()=>{},confirmAndCreateApproval:async()=>null},verifyReview:async()=>trusted,changePlanVerifier:{verify:async()=>trusted}}),/Provide either/);
});
