import test from "node:test";import assert from "node:assert/strict";import {createBackendServer} from "./server.mjs";
async function withServer(options,run){const server=createBackendServer({verifyCsrfToken:async()=>true,...options});await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));const address=server.address();try{await run("http://127.0.0.1:"+address.port);}finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}}
const origin="https://app.example.test";
test("login redirect writes browser state cookie and no-store headers",async()=>{let input;const flow={async beginLogin(v){input=v;return{redirectUrl:"https://identity.example.test/authorize?state=state"};}};await withServer({oidcLoginFlow:flow,allowedOrigin:origin,isSecureRequest:()=>true},async base=>{const r=await fetch(base+"/auth/login",{redirect:"manual"});assert.equal(r.status,302);assert.ok(input.response);assert.equal(r.headers.get("cache-control"),"no-store");});});
test("callback passes browser request and response to login flow",async()=>{let received;const flow={async completeLogin(v){received=v;},clearLoginStateCookie(){}};await withServer({oidcLoginFlow:flow,allowedOrigin:origin,isSecureRequest:()=>true},async base=>{const r=await fetch(base+"/auth/callback?state=state-value&code=auth-code",{redirect:"manual"});assert.equal(r.status,302);assert.equal(received.state,"state-value");assert.equal(received.code,"auth-code");assert.ok(received.request);assert.ok(received.response);});});
test("callback clears login cookie and returns generic failure on provider error",async()=>{let cleared=0;const flow={clearLoginStateCookie(){cleared++;}};await withServer({oidcLoginFlow:flow,allowedOrigin:origin,isSecureRequest:()=>true},async base=>{const r=await fetch(base+"/auth/callback?error=access_denied");assert.equal(r.status,401);assert.deepEqual(await r.json(),{error:"login_failed"});assert.equal(cleared,1);});});
test("status exposes only authenticated boolean",async()=>{const flow={async getSessionStatus(){return{authenticated:true,userId:"must-not-leak"};}};await withServer({oidcLoginFlow:flow,isSecureRequest:()=>true},async base=>{const r=await fetch(base+"/auth/status");assert.deepEqual(await r.json(),{authenticated:true});});});
test("rate limiter can deny login and callback",async()=>{let count=0;const flow={async beginLogin(){throw Error("must not run");}};await withServer({oidcLoginFlow:flow,isSecureRequest:()=>true,authRateLimiter:async()=>{count++;return false;}},async base=>{const r=await fetch(base+"/auth/login");assert.equal(r.status,429);assert.equal(count,1);});});
test("logout requires exact origin and rate limit",async()=>{let loggedOut=false;const flow={async logout(){loggedOut=true;}};await withServer({oidcLoginFlow:flow,allowedOrigin:origin,isSecureRequest:()=>true},async base=>{const denied=await fetch(base+"/auth/logout",{method:"POST",headers:{Origin:"https://evil.example"}});assert.equal(denied.status,403);assert.equal(loggedOut,false);const r=await fetch(base+"/auth/logout",{method:"POST",headers:{Origin:origin}});assert.equal(r.status,200);assert.deepEqual(await r.json(),{authenticated:false});assert.equal(loggedOut,true);});});
test("auth routes fail closed without login flow or secure transport",async()=>{await withServer({isSecureRequest:()=>true},async base=>{assert.equal((await fetch(base+"/auth/login")).status,503);});await withServer({oidcLoginFlow:{async beginLogin(){throw Error();}},isSecureRequest:()=>false},async base=>{assert.equal((await fetch(base+"/auth/login")).status,403);});});

test("default readiness endpoint fails closed when no readiness dependencies are injected",async()=>{await withServer({},async base=>{const r=await fetch(base+"/readyz");assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:"not_ready"});assert.equal(r.headers.get("cache-control"),"no-store");});});
test("readiness endpoint reports ready only after an explicit injected check passes",async()=>{await withServer({checkReadiness:async()=>true},async base=>{const r=await fetch(base+"/readyz");assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:"ready"});});});
test("readiness endpoint fails closed when injected dependency checks throw",async()=>{await withServer({checkReadiness:async()=>{throw Error("private connection detail");}},async base=>{const r=await fetch(base+"/readyz");assert.equal(r.status,503);const body=await r.text();assert.deepEqual(JSON.parse(body),{status:"not_ready"});assert.equal(body.includes("private connection detail"),false);});});

test("logout fails closed without a CSRF verifier",async()=>{const flow={async logout(){throw Error("must not run");}};await withServer({oidcLoginFlow:flow,allowedOrigin:origin,isSecureRequest:()=>true,verifyCsrfToken:false},async base=>{const r=await fetch(base+"/auth/logout",{method:"POST",headers:{Origin:origin}});assert.equal(r.status,403);assert.deepEqual(await r.json(),{error:"csrf_validation_failed"});});});
test("logout rejects CSRF tokens not bound to the active session",async()=>{let called=0;const flow={async logout(){called++;}};await withServer({oidcLoginFlow:flow,allowedOrigin:origin,isSecureRequest:()=>true,verifyCsrfToken:async({request})=>request.headers["x-csrf-token"]==="valid-session-token"},async base=>{const bad=await fetch(base+"/auth/logout",{method:"POST",headers:{Origin:origin,"x-csrf-token":"attacker-token"}});assert.equal(bad.status,403);const good=await fetch(base+"/auth/logout",{method:"POST",headers:{Origin:origin,"x-csrf-token":"valid-session-token"}});assert.equal(good.status,200);assert.equal(called,1);});});
test("mutating provider routes reject cross-site Fetch Metadata",async()=>{let called=0;await withServer({providerManagementApi:{async add(){called++;return{status:201,body:{ok:true}};}},providerVerificationApi:{},allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async req=>{req.auth={userId:"u1"};},verifyCsrfToken:async()=>true},async base=>{const r=await fetch(base+"/api/providers",{method:"POST",headers:{origin,"sec-fetch-site":"cross-site","content-type":"application/json"},body:"{}"});assert.equal(r.status,403);assert.equal(called,0);});});

test("CSRF token endpoint supports same-origin Fetch Metadata when browsers omit Origin",async()=>{await withServer({oidcLoginFlow:{},allowedOrigin:origin,isSecureRequest:()=>true,issueCsrfToken:async()=>"R".repeat(43)},async base=>{const r=await fetch(base+"/auth/csrf",{headers:{"sec-fetch-site":"same-origin"}});assert.equal(r.status,200);});});
test("CSRF token endpoint rejects cross-site Fetch Metadata",async()=>{await withServer({oidcLoginFlow:{},allowedOrigin:origin,isSecureRequest:()=>true,issueCsrfToken:async()=>"R".repeat(43)},async base=>{const r=await fetch(base+"/auth/csrf",{headers:{"sec-fetch-site":"cross-site"}});assert.equal(r.status,403);});});

test("subscription status endpoint is unavailable when not configured",async()=>{await withServer({allowedOrigin:origin,isSecureRequest:()=>true},async base=>{const r=await fetch(base+"/api/subscriptions/me",{headers:{Origin:origin}});assert.equal(r.status,503);});});
test("subscription status endpoint returns only authenticated user's entitlement data",async()=>{let called=0;const subscriptionApi={async listMine({auth}){called++;assert.equal(auth.userId,"user-123");return{entitlements:[],features:{build:false,designSlide:false,trainAi:true}};}};await withServer({subscriptionApi,allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async req=>{req.auth={userId:"user-123"};}},async base=>{const r=await fetch(base+"/api/subscriptions/me",{headers:{Origin:origin}});assert.equal(r.status,200);assert.deepEqual(await r.json(),{entitlements:[],features:{build:false,designSlide:false,trainAi:true}});assert.equal(called,1);});});
test("subscription status endpoint rejects cross-origin reads before authentication",async()=>{let called=0;await withServer({subscriptionApi:{async listMine(){called++;return{entitlements:[],features:{}};}},allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async req=>{req.auth={userId:"user-123"};}},async base=>{const r=await fetch(base+"/api/subscriptions/me",{headers:{Origin:"https://evil.example"}});assert.equal(r.status,403);assert.equal(called,0);});});

test("GitHub source-context preview requires same-origin POST, authentication, and CSRF",async()=>{
 let received=null;
 const githubSourceContextApi={async preview(input){received=input;return{status:200,body:{context:{contextDigest:"d".repeat(64),files:[]},policy:{providerCallsEnabled:false,githubWritesEnabled:false,persisted:false}}};}};
 await withServer({githubSourceContextApi,allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async req=>{req.auth={userId:"user-1"};},verifyCsrfToken:async({request})=>request.headers["x-csrf-token"]==="valid",authRateLimiter:async()=>true},async base=>{
  const headers={Origin:origin,"content-type":"application/json","x-csrf-token":"valid"};
  const body=JSON.stringify({repositoryFullName:"owner/project",ref:"a".repeat(40),selectedPaths:["src/app.mjs"],acknowledgedSourceSharing:true});
  const denied=await fetch(base+"/api/github/accounts/acct-1/repositories/123/source-context/preview",{method:"POST",headers:{...headers,"sec-fetch-site":"cross-site"},body});
  assert.equal(denied.status,403);assert.equal(received,null);
  const accepted=await fetch(base+"/api/github/accounts/acct-1/repositories/123/source-context/preview",{method:"POST",headers,body});
  assert.equal(accepted.status,200);assert.equal(accepted.headers.get("cache-control"),"no-store");assert.equal(received.auth.userId,"user-1");assert.equal(received.params.accountId,"acct-1");assert.equal(received.params.repositoryId,"123");
  const noCsrf=await fetch(base+"/api/github/accounts/acct-1/repositories/123/source-context/preview",{method:"POST",headers:{Origin:origin,"content-type":"application/json"},body});
  assert.equal(noCsrf.status,403);
 });
});
test("GitHub source-context preview fails closed when API is not configured",async()=>{
 await withServer({allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async req=>{req.auth={userId:"user-1"};}},async base=>{
  const r=await fetch(base+"/api/github/accounts/acct-1/repositories/123/source-context/preview",{method:"POST",headers:{Origin:origin,"content-type":"application/json"},body:"{}"});
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:"source_context_unavailable"});
 });
});

test("GitHub source-context preview is rate limited before GitHub reads",async()=>{
 let called=0;
 const api={async preview(){called++;return{status:200,body:{ok:true}};}};
 await withServer({githubSourceContextApi:api,allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async req=>{req.auth={userId:"user-1"};},authRateLimiter:async({action})=>action!=="github-source-context-preview"},async base=>{
  const r=await fetch(base+"/api/github/accounts/acct-1/repositories/123/source-context/preview",{method:"POST",headers:{Origin:origin,"content-type":"application/json"},body:"{}"});
  assert.equal(r.status,429);assert.equal(called,0);
 });
});


test("GitHub approval routes enforce origin, authentication, CSRF, and rate limits",async()=>{
 let received=[];
 const api={
  async create(input){received.push(["create",input]);return{status:201,body:{approval:{id:"approval-1"}}};},
  async get(input){received.push(["get",input]);return{status:200,body:{approval:{id:"approval-1",status:"approved"}}};},
  async revoke(input){received.push(["revoke",input]);return{status:200,body:{revoked:true,approvalId:"approval-1"}};}
 };
 const options={githubApprovalManagementApi:api,allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async request=>{request.auth={userId:"owner-1"};},verifyCsrfToken:async({request})=>request.headers["x-csrf-token"]==="valid-session-token",authRateLimiter:async({action})=>action!=="github-write-approval-get"};
 await withServer(options,async base=>{
  const body=JSON.stringify({accountId:"account-1",repositoryId:"repo-1"});
  const deniedOrigin=await fetch(base+"/api/github/write-approvals",{method:"POST",headers:{Origin:"https://evil.example","content-type":"application/json","x-csrf-token":"valid-session-token"},body});
  assert.equal(deniedOrigin.status,403);assert.equal(received.length,0);
  const deniedCsrf=await fetch(base+"/api/github/write-approvals",{method:"POST",headers:{Origin:origin,"content-type":"application/json","x-csrf-token":"bad"},body});
  assert.equal(deniedCsrf.status,403);assert.equal(received.length,0);
  const created=await fetch(base+"/api/github/write-approvals",{method:"POST",headers:{Origin:origin,"content-type":"application/json","x-csrf-token":"valid-session-token"},body});
  assert.equal(created.status,201);assert.deepEqual(received[0][1].auth,{userId:"owner-1"});assert.deepEqual(received[0][1].body,{accountId:"account-1",repositoryId:"repo-1"});
  const limited=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{Origin:origin}});
  assert.equal(limited.status,429);assert.equal(received.length,1);
  const read=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{Origin:origin,"sec-fetch-site":"same-origin"}});
  assert.equal(read.status,429);assert.equal(received.length,1);
  const revoked=await fetch(base+"/api/github/write-approvals/approval-1",{method:"DELETE",headers:{Origin:origin,"x-csrf-token":"valid-session-token"}});
  assert.equal(revoked.status,200);assert.deepEqual(received[1][1].params,{approvalId:"approval-1"});
 });
});
test("GitHub approval routes fail closed when the rate limiter is missing",async()=>{
 let called=0;
 await withServer({githubApprovalManagementApi:{async get(){called++;return{status:200,body:{ok:true}};}},allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async request=>{request.auth={userId:"owner-1"};}},async base=>{
  const r=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{Origin:origin}});
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:"github_approval_rate_limit_unavailable"});assert.equal(called,0);
 });
});


test("GitHub approval routes reject missing identity and insecure transport",async()=>{
 let called=0;
 const api={async get(){called++;return{status:200,body:{ok:true}};}};
 await withServer({githubApprovalManagementApi:api,allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async request=>{request.auth={};},authRateLimiter:async()=>true},async base=>{
  const r=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{Origin:origin}});
  assert.equal(r.status,401);assert.deepEqual(await r.json(),{error:"unauthorized"});assert.equal(called,0);
 });
 await withServer({githubApprovalManagementApi:api,allowedOrigin:origin,isSecureRequest:()=>false,authenticate:async request=>{request.auth={userId:"owner-1"};},authRateLimiter:async()=>true},async base=>{
  const r=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{Origin:origin}});
  assert.equal(r.status,403);assert.deepEqual(await r.json(),{error:"secure_transport_required"});assert.equal(called,0);
 });
});
test("GitHub approval create rejects malformed JSON before invoking the API",async()=>{
 let called=0;
 await withServer({githubApprovalManagementApi:{async create(){called++;return{status:201,body:{ok:true}};}},allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async request=>{request.auth={userId:"owner-1"};},verifyCsrfToken:async()=>true,authRateLimiter:async()=>true},async base=>{
  const r=await fetch(base+"/api/github/write-approvals",{method:"POST",headers:{Origin:origin,"content-type":"application/json","x-csrf-token":"valid"},body:"{bad json"});
  assert.equal(r.status,400);assert.deepEqual(await r.json(),{error:"invalid_request"});assert.equal(called,0);
 });
});
test("GitHub approval routes remain unavailable when no API is injected",async()=>{
 await withServer({allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async request=>{request.auth={userId:"owner-1"};}},async base=>{
  const r=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{Origin:origin}});
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:"github_approval_unavailable"});
 });
});
