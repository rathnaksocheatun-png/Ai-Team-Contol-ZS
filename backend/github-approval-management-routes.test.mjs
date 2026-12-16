import test from "node:test";
import assert from "node:assert/strict";
import {createBackendServer} from "./server.mjs";
import {createGithubApprovalManagementApi} from "./github-approval-management-api.mjs";
const origin="https://control.example.test",digest="a".repeat(64),sha="b".repeat(40);
function setup({authenticated=true,rateLimit=true}={}){
 const record={id:"approval-1",repositoryId:"repo-1",baseRef:"main",baseSha:sha,planDigest:digest,manifestDigest:digest,scopes:["contents:write","pull_requests:write"],status:"approved",createdAt:"2030-01-01T00:00:00.000Z",expiresAt:"2030-01-01T00:10:00.000Z"};
 const calls=[];
 const store={async createApproval(v){calls.push(["create",v]);return {...record,...v,id:record.id,status:"approved",createdAt:"2030-01-01T00:00:00.000Z"};},async getForUser(v){calls.push(["get",v]);return v.userId==="owner-1"?{...record}:null;},async revoke(v){calls.push(["revoke",v]);return v.userId==="owner-1";}};
 const api=createGithubApprovalManagementApi({store,authenticate:async req=>req.auth});
 const server=createBackendServer({githubApprovalManagementApi:api,authenticate:async req=>{if(!authenticated)throw Object.assign(Error("unauthorized"),{code:"unauthorized"});req.auth={userId:"owner-1"};},allowedOrigin:origin,isSecureRequest:()=>true,verifyCsrfToken:async({request})=>request.headers["x-csrf-token"]==="test",authRateLimiter:rateLimit?async()=>true:undefined});
 return{server,calls};
}
async function withServer(options,fn){const{server,...rest}=setup(options);await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));const address=server.address();try{await fn("http://127.0.0.1:"+address.port,rest);}finally{await new Promise(resolve=>server.close(resolve));}}
const body={accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:sha,planDigest:digest,manifestDigest:digest,scopes:["contents:write","pull_requests:write"],expiresAt:"2030-01-01T00:10:00Z"};
const headers={"origin":origin,"content-type":"application/json","x-csrf-token":"test"};
test("legacy create route is blocked while owner-scoped read and revoke remain available",async()=>withServer({},async(base,{calls})=>{
 let r=await fetch(base+"/api/github/write-approvals",{method:"POST",headers,body:JSON.stringify(body)});
 assert.equal(r.status,409);assert.deepEqual(await r.json(),{error:"explicit_confirmation_required"});
 r=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{origin}});assert.equal(r.status,200);
 r=await fetch(base+"/api/github/write-approvals/approval-1",{method:"DELETE",headers});assert.equal(r.status,200);
 assert.deepEqual(calls.map(x=>x[0]),["get","revoke"]);
}));
test("rejects cross-origin, missing CSRF, and unsupported methods",async()=>withServer({},async(base)=> {
 let r=await fetch(base+"/api/github/write-approvals",{method:"POST",headers:{...headers,origin:"https://evil.example"},body:JSON.stringify(body)});assert.equal(r.status,403);
 r=await fetch(base+"/api/github/write-approvals",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});assert.equal(r.status,403);
 r=await fetch(base+"/api/github/write-approvals",{method:"GET",headers:{origin}});assert.equal(r.status,405);
}));
test("fails closed without authentication or a configured rate limiter",async()=>{
 await withServer({authenticated:false},async(base)=>{const r=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{origin}});assert.equal(r.status,401);});
 await withServer({rateLimit:false},async(base)=>{const r=await fetch(base+"/api/github/write-approvals/approval-1",{headers:{origin}});assert.equal(r.status,503);});
});
