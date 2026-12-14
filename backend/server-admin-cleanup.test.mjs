import test from "node:test";
import assert from "node:assert/strict";
import { createBackendServer } from "./server.mjs";
const origin="https://app.example.test";
async function withServer(options,run){
 const server=createBackendServer({verifyCsrfToken:async()=>true,...options});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const base="http://127.0.0.1:"+server.address().port;
 try{await run(base);}finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
}
const actor={userId:"11111111-1111-4111-8111-111111111111"};
const jobId="22222222-2222-4222-8222-222222222222";
test("admin cleanup route fails closed when operations are not injected",async()=>{
 await withServer({isSecureRequest:()=>true,authenticate:async req=>{req.auth=actor;}},async base=>{
  const r=await fetch(base+"/api/admin/provider-secret-cleanup/dead-letter");
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:"admin_cleanup_unavailable"});
 });
});
test("admin cleanup list requires verified authentication and admin authorization",async()=>{
 let listed=0;
 const operations={async listDeadLetter({actor:received,limit}){listed++;assert.deepEqual(received,actor);assert.equal(limit,50);return[{id:jobId,providerId:"openai",reason:"replaced_secret",attempts:8,lastErrorCode:"secret_delete_failed"}];}};
 await withServer({providerSecretCleanupOperations:operations,isSecureRequest:()=>true,allowedOrigin:origin,authenticate:async req=>{req.auth=actor;}},async base=>{
  const r=await fetch(base+"/api/admin/provider-secret-cleanup/dead-letter");
  assert.equal(r.status,200);const body=await r.json();assert.equal(body.jobs[0].id,jobId);assert.equal(listed,1);
 });
});
test("admin cleanup list never accepts owner identity from query parameters",async()=>{
 let received;
 const operations={async listDeadLetter(x){received=x;return[];}};
 await withServer({providerSecretCleanupOperations:operations,isSecureRequest:()=>true,allowedOrigin:origin,authenticate:async req=>{req.auth=actor;}},async base=>{
  const r=await fetch(base+"/api/admin/provider-secret-cleanup/dead-letter?userId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  assert.equal(r.status,200);assert.deepEqual(received,{actor,limit:50});
 });
});
test("admin retry requires exact origin and CSRF validation",async()=>{
 let retried=0;
 const operations={async retryDeadLetter({actor:received,jobId:id}){assert.deepEqual(received,actor);assert.equal(id,jobId);retried++;return{retried:true};}};
 await withServer({providerSecretCleanupOperations:operations,isSecureRequest:()=>true,allowedOrigin:origin,authenticate:async req=>{req.auth=actor;},verifyCsrfToken:async({request})=>request.headers["x-csrf-token"]==="valid"},async base=>{
  const bad=await fetch(base+"/api/admin/provider-secret-cleanup/dead-letter/"+jobId+"/retry",{method:"POST",headers:{Origin:origin,"content-type":"application/json","x-csrf-token":"bad"},body:"{}"});
  assert.equal(bad.status,403);assert.equal(retried,0);
  const good=await fetch(base+"/api/admin/provider-secret-cleanup/dead-letter/"+jobId+"/retry",{method:"POST",headers:{Origin:origin,"content-type":"application/json","x-csrf-token":"valid"},body:"{}"});
  assert.equal(good.status,200);assert.deepEqual(await good.json(),{retried:true});assert.equal(retried,1);
 });
});
test("admin cleanup endpoints reject unauthenticated requests before operations",async()=>{
 let calls=0;const operations={async listDeadLetter(){calls++;return[];}};
 await withServer({providerSecretCleanupOperations:operations,isSecureRequest:()=>true,allowedOrigin:origin,authenticate:async()=>{throw Object.assign(new Error(),{code:"unauthorized"});}},async base=>{
  const r=await fetch(base+"/api/admin/provider-secret-cleanup/dead-letter");assert.equal(r.status,401);assert.equal(calls,0);
 });
});
test("admin cleanup returns forbidden when trusted admin authorization rejects actor",async()=>{
 const operations={async listDeadLetter(){const e=new Error("Admin authorization required.");e.code="forbidden";throw e;}};
 await withServer({providerSecretCleanupOperations:operations,isSecureRequest:()=>true,allowedOrigin:origin,authenticate:async req=>{req.auth=actor;}},async base=>{
  const r=await fetch(base+"/api/admin/provider-secret-cleanup/dead-letter");assert.equal(r.status,403);assert.deepEqual(await r.json(),{error:"forbidden"});
 });
});
