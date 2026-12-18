import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubRepositoryWorkflow, createTaskApprovalGuard } from "../backend/github/repository-workflow.mjs";
const sha="a".repeat(40);
test("GitHub workflow creates branch, commit and draft PR only after approval",async()=>{
 const calls=[];let refCreated=false,existingPulls=[];
 const fetchImpl=async(url,options={})=>{
  const method=options.method||"GET";calls.push({url,method,body:options.body?JSON.parse(options.body):null});
  let data={};
  if(url.endsWith("/repos/acme/app"))data={default_branch:"main",permissions:{push:true}};
  else if(url.endsWith("/git/ref/heads/main"))data={object:{sha}};
  else if(url.includes("/pulls?state=open"))data=existingPulls;
  else if(url.endsWith("/git/refs")){refCreated=true;data={ref:"refs/heads/task"};}
  else if(url.endsWith("/git/blobs"))data={sha};
  else if(url.endsWith("/git/trees"))data={sha};
  else if(url.endsWith("/git/commits"))data={sha};
  else if(url.includes("/git/refs/heads/")&&method==="PATCH")data={};
  else if(url.endsWith("/pulls")){data={number:17,html_url:"https://github.com/acme/app/pull/17",head:{sha}};existingPulls=[data];}
  else throw Error("Unexpected GitHub request "+method+" "+url);
  return {ok:true,status:200,json:async()=>data};
 };
 const workflow=createGitHubRepositoryWorkflow({getAccessToken:async()=> "token",isTaskApproved:async()=>true,fetchImpl});
 const result=await workflow.createPullRequest({ownerId:"github:1",accountId:"1",repository:"acme/app",taskId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",taskVersion:3,approvalDigest:"b".repeat(64),title:"Build dashboard",summary:"Reviewed output",files:[{path:"src/app.js",content:"export const ok = true;"}]});
 assert.equal(result.pullRequestNumber,17);assert.equal(result.merged,false);assert.equal(result.deployed,false);
 assert.ok(refCreated);assert.equal(calls.at(-1).method,"POST");assert.equal(calls.at(-1).url.endsWith("/pulls"),true);assert.equal(calls.some(c=>c.url.includes("/merges")),false);
 const retried=await workflow.createPullRequest({ownerId:"github:1",accountId:"1",repository:"acme/app",taskId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",taskVersion:3,approvalDigest:"b".repeat(64),title:"Build dashboard",summary:"Reviewed output",files:[{path:"src/app.js",content:"export const ok = true;"}]});
 assert.equal(retried.idempotent,true);assert.equal(retried.pullRequestNumber,17);assert.equal(calls.filter(c=>c.method==="POST"&&c.url.endsWith("/pulls")).length,1);
});
test("GitHub workflow refuses unapproved tasks and dangerous paths before API writes",async()=>{
 let calls=0;
 const workflow=createGitHubRepositoryWorkflow({getAccessToken:async()=> "token",isTaskApproved:async()=>false,fetchImpl:async()=>{calls++;return{ok:true,json:async()=>({})};}});
 const input={ownerId:"github:1",accountId:"1",repository:"acme/app",taskId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",taskVersion:1,approvalDigest:"b".repeat(64),title:"Task",summary:"",files:[{path:"index.html",content:"x"}]};
 await assert.rejects(()=>workflow.createPullRequest(input),/not approved/);assert.equal(calls,0);
 const approved=createGitHubRepositoryWorkflow({getAccessToken:async()=> "token",isTaskApproved:async()=>true,fetchImpl:async()=>{calls++;return{ok:true,json:async()=>({})};}});
 await assert.rejects(()=>approved.createPullRequest({...input,files:[{path:".github/workflows/pwn.yml",content:"x"}]}),/Unsafe/);assert.equal(calls,0);
});

test("server-side approval guard binds owner, task version and timing-safe digest",async()=>{
 const guard=createTaskApprovalGuard({taskStore:{async get(ownerId,taskId){return ownerId==="github:1"&&taskId==="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"?{status:"approved",taskVersion:7,approvalDigest:"c".repeat(64)}:null;}}});
 const base={ownerId:"github:1",taskId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",taskVersion:7,approvalDigest:"c".repeat(64)};
 assert.equal(await guard(base),true);
 assert.equal(await guard({...base,taskVersion:6}),false);
 assert.equal(await guard({...base,approvalDigest:"d".repeat(64)}),false);
 assert.equal(await guard({...base,ownerId:"github:2"}),false);
});
