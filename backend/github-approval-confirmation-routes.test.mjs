import test from "node:test";
import assert from "node:assert/strict";
import {createBackendServer} from "./server.mjs";
import {createGithubApprovalConfirmationApi} from "./github-approval-confirmation-api.mjs";

const origin="https://control.example.test",digest="a".repeat(64),sha="b".repeat(40);
const review={taskId:"11111111-1111-4111-8111-111111111111",accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:sha,planDigest:digest,manifestDigest:digest,changes:[{operation:"create",path:"src/app.js",contentSha256:digest,baseContentSha256:null,bytes:120}],totalFiles:1,totalBytes:120,expiresAt:"2030-01-01T00:10:00.000Z"};
const token="x".repeat(48);
function setup({authenticated=true,csrf=true,rateLimit=true,secure=true}={}){
 const challenges=new Map(),approvals=[];
 const store={
  async createConfirmationChallenge(v){challenges.set(v.challengeId,{...v,consumed:false});},
  async confirmAndCreateApproval(v){
   const c=challenges.get(v.challengeId);
   if(!c||c.userId!==v.userId||c.tokenHash!==v.tokenHash||c.consumed||new Date(c.expiresAt)<=new Date(v.confirmedAt))return null;
   c.consumed=true;const approval={id:"approval-1",...c.review,status:"approved"};approvals.push(approval);return approval;
  }
 };
 const api=createGithubApprovalConfirmationApi({store,verifyReview:async({submittedReview})=>submittedReview,now:()=>new Date("2030-01-01T00:01:00.000Z"),randomToken:()=>token});
 const server=createBackendServer({githubApprovalConfirmationApi:api,authenticate:async req=>{if(!authenticated)throw Object.assign(Error(),{code:"unauthorized"});req.auth={userId:"owner-1"};},allowedOrigin:origin,isSecureRequest:()=>secure,verifyCsrfToken:async({request})=>csrf&&request.headers["x-csrf-token"]==="csrf-token",authRateLimiter:rateLimit?async()=>true:undefined});
 return{server,challenges,approvals};
}
async function withServer(options,fn){const f=setup(options);await new Promise(resolve=>f.server.listen(0,"127.0.0.1",resolve));const base="http://127.0.0.1:"+f.server.address().port;try{await fn(base,f);}finally{await new Promise(resolve=>f.server.close(resolve));}}
const headers={origin,"content-type":"application/json","x-csrf-token":"csrf-token"};
test("preparation endpoint creates a challenge only; explicit confirm creates the approval",async()=>withServer({},async(base,f)=>{
 const prepared=await fetch(base+"/api/github/write-approvals/confirmation",{method:"POST",headers,body:JSON.stringify(review)});
 assert.equal(prepared.status,201);const payload=await prepared.json();assert.equal(payload.challenge.requiresExplicitConfirmation,true);assert.equal(f.approvals.length,0);
 const confirmed=await fetch(base+"/api/github/write-approvals/confirmation/confirm",{method:"POST",headers,body:JSON.stringify({challengeId:payload.challenge.id,token:payload.challenge.token})});
 assert.equal(confirmed.status,201);assert.equal(f.approvals.length,1);
 const replay=await fetch(base+"/api/github/write-approvals/confirmation/confirm",{method:"POST",headers,body:JSON.stringify({challengeId:payload.challenge.id,token:payload.challenge.token})});
 assert.equal(replay.status,409);assert.equal(f.approvals.length,1);
}));
test("confirmation routes reject cross-origin, cross-site, missing CSRF, and insecure requests",async()=>withServer({},async(base,f)=>{
 let r=await fetch(base+"/api/github/write-approvals/confirmation",{method:"POST",headers:{...headers,origin:"https://evil.example"},body:JSON.stringify(review)});assert.equal(r.status,403);
 r=await fetch(base+"/api/github/write-approvals/confirmation",{method:"POST",headers:{...headers,"sec-fetch-site":"cross-site"},body:JSON.stringify(review)});assert.equal(r.status,403);
 r=await fetch(base+"/api/github/write-approvals/confirmation",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(review)});assert.equal(r.status,403);
 assert.equal(f.challenges.size,0);
}));
test("confirmation routes fail closed without authentication, secure transport, or rate limiter",async()=>{
 await withServer({authenticated:false},async(base)=>{const r=await fetch(base+"/api/github/write-approvals/confirmation",{method:"POST",headers,body:JSON.stringify(review)});assert.equal(r.status,401);});
 await withServer({secure:false},async(base)=>{const r=await fetch(base+"/api/github/write-approvals/confirmation",{method:"POST",headers,body:JSON.stringify(review)});assert.equal(r.status,403);});
 await withServer({rateLimit:false},async(base)=>{const r=await fetch(base+"/api/github/write-approvals/confirmation",{method:"POST",headers,body:JSON.stringify(review)});assert.equal(r.status,503);});
});
test("confirmation routes allow POST only",async()=>withServer({},async(base)=>{const r=await fetch(base+"/api/github/write-approvals/confirmation",{headers:{origin}});assert.equal(r.status,405);}));
