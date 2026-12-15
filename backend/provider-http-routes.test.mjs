import test from "node:test";
import assert from "node:assert/strict";
import { createBackendServer } from "./server.mjs";
async function withServer(options, run) {
 const server=createBackendServer({verifyCsrfToken:async()=>true,...options}); await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const url="http://127.0.0.1:"+server.address().port;
 try{await run(url);}finally{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}
const origin="https://app.example.test", headers={origin,"content-type":"application/json"};
function apis(capture){
 return {
  providerManagementApi:{
   async list(req){capture.push(["list",req.auth.userId]);return{status:200,body:{providers:[]}};},
   async add(req){capture.push(["add",req.auth.userId,req.body]);return{status:201,body:{provider:{id:"p1",status:"configured_unverified"}}};},
   async replace(req){capture.push(["replace",req.auth.userId]);return{status:200,body:{provider:{id:req.params.profileId}}};},
   async remove(req){capture.push(["remove",req.auth.userId]);return{status:200,body:{removed:true}};},
   async generate(req){capture.push(["generate",req.auth.userId,req.body.mode,req.body.profileId]);return{status:200,body:{providerId:"xai",model:"grok-test",content:"ok"}};}
  },
  providerVerificationApi:{
   async verify(req){capture.push(["verify",req.auth.userId]);return{status:200,body:{verified:true}};},
   async listModels(req){capture.push(["models",req.auth.userId]);return{status:200,body:{models:["model-a"]}};},
   async selectModel(req){capture.push(["select",req.auth.userId,req.body.model]);return{status:200,body:{model:req.body.model}};}
  }
 };
}
function configured(capture){return{...apis(capture),allowedOrigin:origin,isSecureRequest:()=>true,authenticate:async req=>{req.auth=Object.freeze({userId:"verified-user"});}};}
test("provider routes stay disabled without injected dependencies",async()=>{await withServer({},async base=>{const r=await fetch(base+"/api/providers",{headers:{origin}});assert.equal(r.status,503);});});
test("provider routes reject a mismatched Origin before authentication",async()=>{const capture=[];await withServer(configured(capture),async base=>{const r=await fetch(base+"/api/providers",{headers:{origin:"https://attacker.test"}});assert.equal(r.status,403);assert.deepEqual(capture,[]);});});
test("provider routes require secure transport",async()=>{const capture=[],o={...configured(capture),isSecureRequest:()=>false};await withServer(o,async base=>{const r=await fetch(base+"/api/providers",{headers:{origin}});assert.equal(r.status,403);assert.deepEqual(capture,[]);});});
test("provider routes pass only verified identity and do not echo submitted credentials",async()=>{const capture=[];await withServer(configured(capture),async base=>{
 const list=await fetch(base+"/api/providers",{headers:{origin}});assert.equal(list.status,200);
 const secret="test-api-key-value-not-for-output";
 const added=await fetch(base+"/api/providers",{method:"POST",headers,body:JSON.stringify({providerId:"openai",credential:secret})});assert.equal(added.status,201);assert.equal((await added.text()).includes(secret),false);
 const models=await fetch(base+"/api/providers/profile_1/models",{headers:{origin}});assert.equal(models.status,200);
 const selected=await fetch(base+"/api/providers/profile_1/model",{method:"PUT",headers,body:JSON.stringify({model:"model-a"})});assert.equal(selected.status,200);
 const verified=await fetch(base+"/api/providers/profile_1/verify",{method:"POST",headers:{origin}});assert.equal(verified.status,200);
 assert.deepEqual(capture.map(x=>x[1]),["verified-user","verified-user","verified-user","verified-user","verified-user"]);
});});
test("JSON content type is required before controller invocation",async()=>{const capture=[];await withServer(configured(capture),async base=>{const r=await fetch(base+"/api/providers",{method:"POST",headers:{origin,"content-type":"text/plain"},body:"{}"});assert.equal(r.status,415);assert.deepEqual(capture,[]);});});
test("authentication verifier must attach a verified principal",async()=>{const capture=[],o={...configured(capture),authenticate:async()=>{}};await withServer(o,async base=>{const r=await fetch(base+"/api/providers",{headers:{origin}});assert.equal(r.status,401);});});

test("provider generation route forwards explicit mode and selected profile",async()=>{const capture=[];await withServer(configured(capture),async base=>{const r=await fetch(base+"/api/providers/generate",{method:"POST",headers,body:JSON.stringify({mode:"free",profileId:"p1",prompt:"hello"})});assert.equal(r.status,200);assert.deepEqual(capture,[["generate","verified-user","free","p1"]]);});});

test("provider billing-mode route forwards the selected profile and mode",async()=>{const capture=[],baseConfig=configured(capture);baseConfig.providerManagementApi.setBillingMode=async req=>{capture.push(["billing-mode",req.auth.userId,req.params.profileId,req.body.billingMode]);return{status:200,body:{provider:{id:req.params.profileId,billingMode:req.body.billingMode}}};};await withServer(baseConfig,async base=>{const r=await fetch(base+"/api/providers/profile_1/billing-mode",{method:"PUT",headers,body:JSON.stringify({billingMode:"paid"})});assert.equal(r.status,200);assert.deepEqual(capture,[["billing-mode","verified-user","profile_1","paid"]]);});});
test("provider mutation routes fail closed without a session-bound CSRF verifier",async()=>{const capture=[];await withServer({...configured(capture),verifyCsrfToken:undefined},async base=>{const r=await fetch(base+"/api/providers",{method:"POST",headers,body:JSON.stringify({providerId:"openai",credential:"never-echo-this"})});assert.equal(r.status,403);assert.deepEqual(capture,[]);});});
test("provider mutation routes reject invalid CSRF before controller invocation",async()=>{const capture=[];await withServer({...configured(capture),verifyCsrfToken:async()=>false},async base=>{const r=await fetch(base+"/api/providers/profile_1/billing-mode",{method:"PUT",headers,body:JSON.stringify({billingMode:"free_tier"})});assert.equal(r.status,403);assert.deepEqual(capture,[]);});});
test("provider mutation routes validate CSRF once before controller invocation",async()=>{const capture=[];let calls=0;const options=configured(capture);options.providerManagementApi.setBillingMode=async req=>{capture.push(["billing-mode",req.auth.userId,req.params.profileId,req.body.billingMode]);return{status:200,body:{provider:{id:req.params.profileId,billingMode:req.body.billingMode}}};};await withServer({...options,verifyCsrfToken:async({request,auth})=>{calls++;return request.headers["x-csrf-token"]==="valid-session-token"&&auth?.userId==="verified-user";}},async base=>{const r=await fetch(base+"/api/providers/profile_1/billing-mode",{method:"PUT",headers:{...headers,"x-csrf-token":"valid-session-token"},body:JSON.stringify({billingMode:"free_tier"})});assert.equal(r.status,200);assert.equal(calls,1);assert.equal(capture.length,1);});});