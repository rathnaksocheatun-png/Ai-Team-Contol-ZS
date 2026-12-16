import test from "node:test";
import assert from "node:assert/strict";
import {createBackendServer} from "./server.mjs";

const origin="https://app.example.test";
const taskId="11111111-1111-4111-8111-111111111111";
async function withServer(options,run){
 const server=createBackendServer(options);await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const address=server.address();try{await run("http://127.0.0.1:"+address.port);}finally{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}
test("owner-scoped approval review GET authenticates, rate limits, and returns only API review data",async()=>{
 let received=null,rateAction=null;
 const review={taskId,repositoryId:"repo-1",changes:[]};
 await withServer({githubApprovalReviewApi:{async get(input){received=input;return{status:200,body:{review}};}},allowedOrigin:origin,isSecureRequest:()=>true,
  authenticate:async request=>{request.auth={userId:"owner-1"};},authRateLimiter:async({action})=>{rateAction=action;return true;}},async base=>{
  const response=await fetch(base+"/api/github/write-approvals/review/"+taskId,{headers:{Origin:origin}});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{review});
  assert.deepEqual(received,{auth:{userId:"owner-1"},params:{taskId}});
  assert.equal(rateAction,"github-write-approval-review");
  assert.equal(response.headers.get("cache-control"),"no-store");
 });
});
test("approval review GET rejects cross-origin reads before authentication",async()=>{
 let authenticated=0,called=0;
 await withServer({githubApprovalReviewApi:{async get(){called++;return{status:200,body:{review:{}}};}},allowedOrigin:origin,isSecureRequest:()=>true,
  authenticate:async request=>{authenticated++;request.auth={userId:"owner-1"};},authRateLimiter:async()=>true},async base=>{
  const response=await fetch(base+"/api/github/write-approvals/review/"+taskId,{headers:{Origin:"https://evil.example"}});
  assert.equal(response.status,403);assert.equal(authenticated,0);assert.equal(called,0);
 });
});
test("approval review route is GET-only and fails closed when unconfigured",async()=>{
 await withServer({allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async request=>{request.auth={userId:"owner-1"};}},async base=>{
  const post=await fetch(base+"/api/github/write-approvals/review/"+taskId,{method:"POST",headers:{Origin:origin}});
  assert.equal(post.status,405);assert.equal(post.headers.get("allow"),"GET");
  const get=await fetch(base+"/api/github/write-approvals/review/"+taskId,{headers:{Origin:origin}});
  assert.equal(get.status,503);assert.deepEqual(await get.json(),{error:"github_approval_review_unavailable"});
 });
});
test("approval review route requires secure transport and shared rate limiter",async()=>{
 const api={async get(){return{status:200,body:{review:{}}};}};
 await withServer({githubApprovalReviewApi:api,allowedOrigin:origin,isSecureRequest:()=>false,authenticate:async request=>{request.auth={userId:"owner-1"};},authRateLimiter:async()=>true},async base=>{
  const response=await fetch(base+"/api/github/write-approvals/review/"+taskId,{headers:{Origin:origin}});
  assert.equal(response.status,403);
 });
 await withServer({githubApprovalReviewApi:api,allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async request=>{request.auth={userId:"owner-1"};}},async base=>{
  const response=await fetch(base+"/api/github/write-approvals/review/"+taskId,{headers:{Origin:origin}});
  assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:"github_approval_rate_limit_unavailable"});
 });
});
test("approval review route maps rate limit denial before invoking the API",async()=>{
 let called=0;
 await withServer({githubApprovalReviewApi:{async get(){called++;return{status:200,body:{review:{}}};}},allowedOrigin:origin,isSecureRequest:()=>true,
  authenticate:async request=>{request.auth={userId:"owner-1"};},authRateLimiter:async()=>false},async base=>{
  const response=await fetch(base+"/api/github/write-approvals/review/"+taskId,{headers:{Origin:origin}});
  assert.equal(response.status,429);assert.deepEqual(await response.json(),{error:"rate_limited"});assert.equal(called,0);
 });
});
