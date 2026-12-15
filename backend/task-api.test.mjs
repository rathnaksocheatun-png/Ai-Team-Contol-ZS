import test from "node:test";
import assert from "node:assert/strict";
import {createTaskApi} from "./task-api.mjs";
function fixture(featureAccess=async()=>true,billingMode="free_tier",authorizePaidPlanning=null){
 const account={id:"acct-1",revokedAt:null};const repository={id:"repo-1",fullName:"owner/project"};
 const tasks=[];const profiles=[{id:"profile-1",providerId:"openai",enabled:true,status:"ready",billingMode}];
 const taskStore={async createDraft(t){tasks.push(t);return t;},async listForUser(){return tasks;},async getForUser(userId,id){return tasks.find(t=>t.id===id&&t.userId===userId)||null;},async approveForUser({userId,taskId,approval}){const t=tasks.find(x=>x.id===taskId&&x.userId===userId);if(!t)throw Object.assign(Error(),{statusCode:404});if(approval.planDigest!==t.planDigest||approval.githubAccountId!==t.githubAccountId||approval.repositoryId!==t.repositoryId||approval.repositoryFullName!==t.repositoryFullName)throw Error("approval binding mismatch");const updated={...t,status:"approved",approvedAt:new Date().toISOString()};tasks[tasks.indexOf(t)]=updated;return updated;}};
 const accountStore={async getForUser(userId,id){return id==="acct-1"?account:null;}};
 const accountApi={async listRepositories(){return{status:200,body:{repositories:[repository]}};}};
 const profileStore={async list(){return profiles;}};
 let generationCalls=0;const gateway={async generate(args){generationCalls++;assert.equal(args.profileId,"profile-1");assert.equal(args.role,"planner");assert.equal(args.taskType,"website_app_bot");return{providerId:"openai",model:"test-model",content:"# Plan\n1. Inspect\n2. Implement\n3. Test"};}};
 return{api:createTaskApi({taskStore,accountStore,accountApi,profileStore,gateway,featureAccess,authorizePaidPlanning}),tasks,get generationCalls(){return generationCalls;}};
}
const auth={userId:"user-1"};
test("creates a draft only after validating account, exact repository, and verified planner",async()=>{const{api,tasks}=fixture();const r=await api.plan({auth,body:{prompt:"Add a small feature",projectType:"website",providerProfileId:"profile-1",billingMode:"free_tier",acknowledgedFreeTierRisk:true,githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});assert.equal(r.status,201);assert.equal(r.body.task.status,"draft");assert.equal(r.body.task.taskDescription,"Add a small feature");assert.equal(tasks[0].taskDescription,"Add a small feature");assert.equal(tasks.length,1);});
test("rejects repository mismatch and does not save a task",async()=>{const{api,tasks}=fixture();const r=await api.plan({auth,body:{prompt:"task",projectType:"website",providerProfileId:"profile-1",githubAccountId:"acct-1",repositoryId:"repo-other",repositoryFullName:"owner/project"}});assert.equal(r.status,403);assert.equal(tasks.length,0);});
test("rejects unready or foreign provider profile",async()=>{const{api,tasks}=fixture();const r=await api.plan({auth,body:{prompt:"task",projectType:"website",providerProfileId:"foreign",githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});assert.equal(r.status,409);assert.equal(tasks.length,0);});
test("approval requires exact task digest and destination binding",async()=>{const{api}=fixture();const made=await api.plan({auth,body:{prompt:"task",projectType:"website",providerProfileId:"profile-1",billingMode:"free_tier",acknowledgedFreeTierRisk:true,githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});const t=made.body.task;const bad=await api.approve({auth,params:{taskId:t.id},body:{githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project",planDigest:"wrong"}});assert.equal(bad.status,409);const ok=await api.approve({auth,params:{taskId:t.id},body:{githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project",planDigest:t.planDigest}});assert.equal(ok.status,200);assert.equal(ok.body.task.status,"approved");});
test("task records are owner scoped",async()=>{const{api}=fixture();const r=await api.list({auth:{userId:"other"}});assert.deepEqual(r.body.tasks,[]);});

test("Build task API denies unpaid users before provider or repository work",async()=>{const{api,tasks}=fixture(async()=>false);const r=await api.plan({auth,body:{prompt:"Build a website",projectType:"website",providerProfileId:"profile-1",githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});assert.equal(r.status,403);assert.equal(tasks.length,0);});
test("Build task API rejects unsupported project types before calling providers",async()=>{const{api,tasks}=fixture();const r=await api.plan({auth,body:{prompt:"Create a project",projectType:"design_slide",providerProfileId:"profile-1",githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});assert.equal(r.status,400);assert.equal(tasks.length,0);});


test("requires explicit free-tier risk acknowledgement before any planner call",async()=>{
 const fixtureState=fixture();
 const r=await fixtureState.api.plan({auth,body:{prompt:"task",projectType:"website",providerProfileId:"profile-1",billingMode:"free_tier",githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});
 assert.equal(r.status,400);
 assert.equal(fixtureState.generationCalls,0);
 assert.equal(fixtureState.tasks.length,0);
});

test("blocks paid planning without trusted server-side approval even when the client acknowledges cost",async()=>{
 const fixtureState=fixture(async()=>true,"paid");
 const r=await fixtureState.api.plan({auth,body:{prompt:"task",projectType:"website",providerProfileId:"profile-1",billingMode:"paid",acknowledgedPaidUsage:true,githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});
 assert.equal(r.status,403);
 assert.equal(fixtureState.generationCalls,0);
});

test("permits paid planning only when client acknowledgement and trusted server approval both pass",async()=>{
 const fixtureState=fixture(async()=>true,"paid",async()=>true);
 const r=await fixtureState.api.plan({auth,body:{prompt:"task",projectType:"website",providerProfileId:"profile-1",billingMode:"paid",acknowledgedPaidUsage:true,githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});
 assert.equal(r.status,201);
 assert.equal(fixtureState.generationCalls,1);
});

test("rejects a client-selected billing mode that differs from the stored profile",async()=>{
 const fixtureState=fixture();
 const r=await fixtureState.api.plan({auth,body:{prompt:"task",projectType:"website",providerProfileId:"profile-1",billingMode:"paid",acknowledgedPaidUsage:true,githubAccountId:"acct-1",repositoryId:"repo-1",repositoryFullName:"owner/project"}});
 assert.equal(r.status,400);
 assert.equal(fixtureState.generationCalls,0);
});

test("task API constructor fails closed without a trusted Build entitlement checker",()=>{
 assert.throws(()=>createTaskApi({taskStore:{},accountStore:{},accountApi:{},profileStore:{},gateway:{}}),/trusted Build entitlement checker/);
});
