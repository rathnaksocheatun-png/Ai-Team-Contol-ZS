import test from "node:test";
import assert from "node:assert/strict";
import {createExecutionPreflightApi} from "./execution-preflight-api.mjs";
import {createHash} from "node:crypto";
const task={id:"11111111-1111-4111-8111-111111111111",userId:"user-1",status:"approved",plan:"Approved plan",planDigest:createHash("sha256").update("Approved plan").digest("hex"),githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/repo"};
const profiles=["openai","anthropic","google","deepseek"].map((providerId,i)=>({id:"p"+i,providerId,model:"test-model",status:"ready",enabled:true,billingMode:"free_tier"}));
const assignments=["planner","developer","reviewer","coordinator"].map((role,i)=>({role,profileId:"p"+i}));
function fixture(overrides={}){const runs=[];const deps={taskStore:{async getForUser(uid,id){return uid==="user-1"&&id===task.id?task:null;}},runStore:{async createAwaitingRun(run){const saved={...run,status:"awaiting_execution_confirmation",cancelledAt:null};runs.push(saved);return saved;},async getForUser(){return null;},async cancelForUser(){return null;}},accountStore:{async getForUser(){return{id:"acct-1",revokedAt:null};}},accountApi:{async listRepositories(){return{status:200,body:{repositories:[{id:"repo-1",fullName:"owner/repo"}]}};}},profileStore:{async list(){return profiles;}},featureAccess:async()=>true,now:()=>1000,...overrides};return{api:createExecutionPreflightApi(deps),runs};}
const request=(body={})=>({auth:{userId:"user-1"},params:{taskId:task.id},body:{planDigest:task.planDigest,githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/repo",assignments,billingMode:"free_tier",acknowledgedFreeTierRisk:true,...body}});
test("preflight validates approval, exact target and four verified unique profiles without running AI",async()=>{const{api,runs}=fixture();const result=await api.prepare(request());assert.equal(result.status,201);assert.equal(result.body.run.status,"awaiting_execution_confirmation");assert.equal(result.body.executionStarted,false);assert.equal(runs.length,1);assert.equal(new Date(result.body.run.expiresAt).getTime(),1801000);});
test("rejects unapproved tasks, altered plan digest and changed destination",async()=>{let f=fixture({taskStore:{async getForUser(){return{...task,status:"draft"};}}});assert.equal((await f.api.prepare(request())).status,409);f=fixture();assert.equal((await f.api.prepare(request({planDigest:"wrong"}))).status,409);assert.equal((await f.api.prepare(request({repositoryId:"repo-evil"}))).status,403);});
test("rejects revoked accounts, inaccessible repositories and invalid provider assignments",async()=>{let f=fixture({accountStore:{async getForUser(){return{revokedAt:"now"};}}});assert.equal((await f.api.prepare(request())).status,404);f=fixture({accountApi:{async listRepositories(){return{status:200,body:{repositories:[]}};}}});assert.equal((await f.api.prepare(request())).status,403);f=fixture();assert.equal((await f.api.prepare(request({assignments:assignments.slice(0,2)}))).status,400);});
test("preflight does not expose or copy profile secrets",async()=>{const f=fixture({profileStore:{async list(){return profiles.map((p,i)=>({...p,secretRef:"secret-"+i}));}}});const r=await f.api.prepare(request());assert.equal(JSON.stringify(r).includes("secret-"),false);});
test("run reads and cancellation are owner-scoped by store contract",async()=>{const f=fixture({runStore:{async createAwaitingRun(x){return x;},async getForUser(uid){return uid==="user-1"?{id:"run-1",status:"awaiting_execution_confirmation"}:null;},async cancelForUser({userId}){return userId==="user-1"?{id:"run-1",status:"cancelled"}:null;}}});assert.equal((await f.api.get({auth:{userId:"user-1"},params:{runId:"run-1"}})).status,200);assert.equal((await f.api.cancel({auth:{userId:"user-1"},params:{runId:"run-1"}})).body.run.status,"cancelled");});

test("lists only the authenticated user's own execution review records and exposes the disabled policy",async()=>{const f=fixture({runStore:{async createAwaitingRun(x){return x;},async listForUser(uid){return uid==="user-1"?[{id:"run-1",taskId:task.id,githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/repo",planDigest:task.planDigest,assignments,status:"awaiting_execution_confirmation",createdAt:new Date(1000).toISOString(),expiresAt:new Date(1801000).toISOString(),cancelledAt:null}]:[];}}});const result=await f.api.list({auth:{userId:"user-1"}});assert.equal(result.status,200);assert.equal(result.body.runs.length,1);assert.equal(result.body.executionPolicy.providerCallsEnabled,false);assert.equal(result.body.executionPolicy.githubWritesEnabled,false);assert.equal(JSON.stringify(result).includes("userId"),false);});

test("Build execution preflight denies users without an active entitlement",async()=>{const f=fixture({featureAccess:async()=>false});const r=await f.api.prepare(request());assert.equal(r.status,403);assert.equal(f.runs.length,0);});
test("preflight constructor fails closed without a trusted Build entitlement checker",()=>{
 assert.throws(()=>createExecutionPreflightApi({
  taskStore:{},runStore:{},accountStore:{},accountApi:{},profileStore:{}
 }),/trusted Build entitlement checker/);
});


test("preflight rejects missing Free tier billing-risk acknowledgement before saving a run",async()=>{
 const f=fixture();
 const r=await f.api.prepare(request({acknowledgedFreeTierRisk:false}));
 assert.equal(r.status,400);
 assert.equal(f.runs.length,0);
});

test("preflight rejects Paid AI team execution even when the client acknowledges cost",async()=>{
 const paidProfiles=profiles.map(p=>({...p,billingMode:"paid"}));
 const f=fixture({profileStore:{async list(){return paidProfiles;}}});
 const r=await f.api.prepare(request({billingMode:"paid",acknowledgedPaidUsage:true}));
 assert.equal(r.status,403);
 assert.equal(f.runs.length,0);
});

test("preflight rejects a billing mode that differs from selected provider profiles",async()=>{
 const f=fixture();
 const r=await f.api.prepare(request({billingMode:"paid",acknowledgedPaidUsage:true}));
 assert.equal(r.status,400);
 assert.equal(f.runs.length,0);
});

test("persisted run assignments bind Free tier billing-risk acknowledgement",async()=>{
 const f=fixture();
 const r=await f.api.prepare(request());
 assert.equal(r.status,201);
 assert.ok(f.runs[0].assignments.every(a=>a.billingMode==="free_tier"&&a.billingRiskAcknowledged===true));
});
