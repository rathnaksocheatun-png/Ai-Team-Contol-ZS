import test from "node:test";
import assert from "node:assert/strict";
import {createGitHubSourceContextClient} from "./github-source-context-client.mjs";

function response(status,body){return{ok:status>=200&&status<300,status,async json(){return body;}};}

test("source preview client uses same-origin credentials, CSRF, and selected repository bindings",async t=>{
 const original=globalThis.fetch,calls=[];t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async(url,options={})=>{
  calls.push({url,options});
  if(url==="/auth/csrf")return response(200,{csrfToken:"t".repeat(43)});
  return response(200,{context:{contextDigest:"d".repeat(64),files:[],totalBytes:0,ref:"a".repeat(40)},policy:{providerCallsEnabled:false,githubWritesEnabled:false,persisted:false}});
 };
 const client=createGitHubSourceContextClient();
 const result=await client.preview({accountId:"account 1",repositoryId:"repo/2",repositoryFullName:"owner/project",ref:"a".repeat(40),selectedPaths:["src/app.js"]});
 assert.equal(result.context.contextDigest,"d".repeat(64));
 assert.equal(calls.length,2);
 assert.equal(calls[0].options.method,"GET");
 assert.equal(calls[1].url,"/api/github/accounts/account%201/repositories/repo%2F2/source-context/preview");
 assert.equal(calls[1].options.method,"POST");
 assert.equal(calls[1].options.credentials,"same-origin");
 assert.equal(calls[1].options.headers["X-CSRF-Token"],"t".repeat(43));
 assert.deepEqual(JSON.parse(calls[1].options.body),{repositoryFullName:"owner/project",ref:"a".repeat(40),selectedPaths:["src/app.js"],acknowledgedSourceSharing:true});
});

test("source preview client maps authorization and rate-limit failures without exposing response bodies",async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async url=>url==="/auth/csrf"?response(200,{csrfToken:"t".repeat(43)}):response(403,{error:"private_internal_detail"});
 const client=createGitHubSourceContextClient();
 await assert.rejects(()=>client.preview({accountId:"a",repositoryId:"r",repositoryFullName:"o/r",ref:"a".repeat(40),selectedPaths:["README.md"]}),/security check/);
});

test("source preview client never submits preview when CSRF token acquisition fails",async t=>{
 const original=globalThis.fetch,calls=[];t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async(url)=>{calls.push(url);return response(503,{});};
 const client=createGitHubSourceContextClient();
 await assert.rejects(()=>client.preview({accountId:"a",repositoryId:"r",repositoryFullName:"o/r",ref:"a".repeat(40),selectedPaths:["README.md"]}),/Secure request validation/);
 assert.deepEqual(calls,["/auth/csrf"]);
});
