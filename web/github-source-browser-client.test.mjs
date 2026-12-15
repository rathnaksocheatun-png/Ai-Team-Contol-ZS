import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubSourceBrowserClient } from "./github-source-browser-client.mjs";

test("browses a selected folder using same-origin GET and immutable commit pin",async()=>{
 const original=globalThis.fetch;let seen;
 globalThis.fetch=async(url,options)=>{seen={url,options};return{ok:true,status:200,json:async()=>({repositoryFullName:"owner/repo",path:"src/components",ref:"a".repeat(40),entries:[{name:"Button.jsx",path:"src/components/Button.jsx",type:"file",size:512},{name:"icons",path:"src/components/icons",type:"directory"}]})};};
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

test("rejects malformed or out-of-folder server entries",async()=>{
 const original=globalThis.fetch;
 const badResponses=[
  {repositoryFullName:"owner/repo",path:"src",ref:"a".repeat(40),entries:[{name:"secret",path:"../secret",type:"file",size:1}]},
  {repositoryFullName:"owner/repo",path:"src",ref:"a".repeat(40),entries:[{name:"huge.js",path:"src/huge.js",type:"file",size:32769}]},
  {repositoryFullName:"owner/repo",path:"other",ref:"a".repeat(40),entries:[]},
  {repositoryFullName:"owner/repo",path:"src",ref:"not-a-sha",entries:[]},
  {repositoryFullName:"owner/repo",path:"src",ref:"a".repeat(40),entries:Array.from({length:201},(_,i)=>({name:"f"+i,path:"src/f"+i,type:"directory"}))}
 ];
 try{
  const client=createGitHubSourceBrowserClient();
  for(const body of badResponses){globalThis.fetch=async()=>({ok:true,status:200,json:async()=>body});await assert.rejects(()=>client.browse({accountId:"acct",repositoryId:"repo",path:body.path==="other"?"src":body.path??"src"}));}
 }finally{globalThis.fetch=original;}
});

test("rejects empty path segments and malformed pinned commit before network access",async()=>{
 const original=globalThis.fetch;let called=false;globalThis.fetch=async()=>{called=true;};
 try{
  const client=createGitHubSourceBrowserClient();
  await assert.rejects(()=>client.browse({accountId:"acct",repositoryId:"repo",path:"src//private"}),/invalid/);
  await assert.rejects(()=>client.browse({accountId:"acct",repositoryId:"repo",ref:"latest"}),/commit/);
  assert.equal(called,false);
 }finally{globalThis.fetch=original;}
});

test("maps throttling and oversized folder responses to actionable messages",async()=>{
 const original=globalThis.fetch;
 try{
  const client=createGitHubSourceBrowserClient();
  for(const [status,expected] of [[429,/Wait and retry/],[413,/too many entries/],[403,/security check/]]){
   globalThis.fetch=async()=>({ok:false,status,json:async()=>({})});
   await assert.rejects(()=>client.browse({accountId:"acct",repositoryId:"repo"}),expected);
  }
 }finally{globalThis.fetch=original;}
});
