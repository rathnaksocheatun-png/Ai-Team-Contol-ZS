import test from "node:test";
import assert from "node:assert/strict";
import { createBackendServer } from "./server.mjs";

async function withServer(options, run) {
 const server=createBackendServer(options);await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try{await run("http://127.0.0.1:"+server.address().port);}finally{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}
test("serves authenticated, same-origin, rate-limited read-only source browser GET",async()=>{
 let received;
 const api={async browse(request){received=request;return{status:200,body:{entries:[],policy:{readOnly:true}}};}};
 await withServer({githubSourceBrowserApi:api,authenticate:async request=>{request.auth={userId:"user-1"};},allowedOrigin:"https://app.example.test",isSecureRequest:()=>true,authRateLimiter:async()=>true},async base=>{
  const response=await fetch(base+"/api/github/accounts/acct-1/repositories/repo-1/source-browser?path=src",{
   headers:{Origin:"https://app.example.test","Sec-Fetch-Site":"same-origin"}
  });
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{entries:[],policy:{readOnly:true}});
  assert.equal(response.headers.get("cache-control"),"no-store");
 });
 assert.equal(received.auth.userId,"user-1");assert.deepEqual(received.params,{accountId:"acct-1",repositoryId:"repo-1"});assert.deepEqual(received.query,{path:"src",ref:""});
});
test("rejects cross-origin source browser requests before calling API",async()=>{
 let called=false;
 await withServer({githubSourceBrowserApi:{browse:async()=>{called=true;return{status:200,body:{}};}},authenticate:async request=>{request.auth={userId:"user-1"};},allowedOrigin:"https://app.example.test",isSecureRequest:()=>true,authRateLimiter:async()=>true},async base=>{
  const response=await fetch(base+"/api/github/accounts/a/repositories/r/source-browser",{headers:{Origin:"https://attacker.example","Sec-Fetch-Site":"cross-site"}});
  assert.equal(response.status,403);
 });
 assert.equal(called,false);
});
