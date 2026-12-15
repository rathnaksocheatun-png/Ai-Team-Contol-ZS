import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubSourceBrowserClient } from "./github-source-browser-client.mjs";

test("browses a selected folder using same-origin GET and immutable commit pin",async()=>{
 const original=globalThis.fetch;let seen;
 globalThis.fetch=async(url,options)=>{seen={url,options};return{ok:true,status:200,json:async()=>({repositoryFullName:"owner/repo",ref:"a".repeat(40),entries:[]})};};
 try{
  const client=createGitHubSourceBrowserClient();
  const result=await client.browse({accountId:"acct",repositoryId:"repo",path:"src/components",ref:"a".repeat(40)});
  assert.equal(result.ref,"a".repeat(40));assert.match(seen.url,/source-browser\?path=src%2Fcomponents&ref=a{40}/);
  assert.equal(seen.options.credentials,"same-origin");assert.equal(seen.options.method,undefined);
 }finally{globalThis.fetch=original;}
});

test("rejects unsafe folder paths before network access",async()=>{
 const original=globalThis.fetch;let called=false;globalThis.fetch=async()=>{called=true;};
 try{const client=createGitHubSourceBrowserClient();await assert.rejects(()=>client.browse({accountId:"acct",repositoryId:"repo",path:"../private"}),/invalid/);assert.equal(called,false);}
 finally{globalThis.fetch=original;}
});
