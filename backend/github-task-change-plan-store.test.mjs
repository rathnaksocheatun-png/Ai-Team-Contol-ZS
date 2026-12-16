import test from "node:test";
import assert from "node:assert/strict";
import {createGithubBranchFileChangePlanner} from "./github-branch-file-change-planner.mjs";
import {canonicalizeGithubTaskChangePlan,PostgresGithubTaskChangePlanStore} from "./github-task-change-plan-store.mjs";

const planner=createGithubBranchFileChangePlanner();
function makePlan(overrides={}){
 const base=planner.plan({taskId:"11111111-1111-4111-8111-111111111111",selectedAccountId:"22222222-2222-4222-8222-222222222222",
  repository:{accountId:"22222222-2222-4222-8222-222222222222",repositoryId:"repo-1",fullName:"owner/repo"},
  expectedRepository:{accountId:"22222222-2222-4222-8222-222222222222",repositoryId:"repo-1",fullName:"owner/repo"},
  baseRef:"main",baseSha:"a".repeat(40),changes:[{operation:"create",path:"src/app.js",contentSha256:"b".repeat(64),bytes:10,baseExists:false}]});
 return {...base,...overrides};
}
test("rebuilds the canonical manifest and full plan digest from persisted plan fields",()=>{
 const plan=makePlan(),verified=canonicalizeGithubTaskChangePlan(plan);
 assert.equal(verified.planDigest,plan.planDigest);assert.equal(verified.manifestDigest,plan.manifestDigest);
 assert.equal(verified.changes[0].path,"src/app.js");
});
test("rejects a changed manifest even when submitted digest fields are retained",()=>{
 const plan=makePlan();const changed={...plan,changes:plan.changes.map(item=>({...item,contentSha256:"c".repeat(64)}))};
 assert.throws(()=>canonicalizeGithubTaskChangePlan(changed),/manifest digest mismatch|plan digest mismatch/);
});
test("rejects unsafe paths and any enabled execution capability",()=>{
 const unsafe=makePlan();const changedPath={...unsafe,changes:unsafe.changes.map(item=>({...item,path:"../secrets.txt"}))};
 assert.throws(()=>canonicalizeGithubTaskChangePlan(changedPath),/path/);
 assert.throws(()=>canonicalizeGithubTaskChangePlan(makePlan({githubWritesEnabled:true})),/capability flags/);
});
test("persists a canonical plan only after owner task and active account checks",async()=>{
 const plan=makePlan();let committed=false,insertParams;
 const client={async query(sql,params=[]){
  if(sql==="BEGIN"||sql==="COMMIT"||sql==="ROLLBACK") {if(sql==="COMMIT")committed=true;return{rowCount:0,rows:[]};}
  if(sql.includes("FROM tasks"))return{rowCount:1,rows:[{id:plan.taskId,user_id:"33333333-3333-4333-8333-333333333333",github_account_id:plan.identity.selectedAccountId,repository_id:plan.identity.repositoryId,repository_full_name:plan.identity.repositoryFullName}]};
  if(sql.includes("FROM github_accounts"))return{rowCount:1,rows:[{id:plan.identity.selectedAccountId}]};
  if(sql.includes("INSERT INTO github_task_change_plans")){insertParams=params;return{rowCount:1,rows:[{id:"44444444-4444-4444-8444-444444444444",task_id:plan.taskId,user_id:"33333333-3333-4333-8333-333333333333",github_account_id:plan.identity.selectedAccountId,repository_id:plan.identity.repositoryId,repository_full_name:plan.identity.repositoryFullName,base_ref:plan.identity.baseRef,base_sha:plan.identity.baseSha,plan_sha256:plan.planDigest,manifest_sha256:plan.manifestDigest,plan_payload:JSON.parse(params[10]),created_at:new Date("2026-01-01T00:00:00Z")}]};}
  throw new Error("Unexpected query: "+sql);
 },release(){}};
 const pool={query:client.query.bind(client),connect:async()=>client};
 const store=new PostgresGithubTaskChangePlanStore({pool,now:()=>new Date("2026-01-01T00:00:00Z")});
 const result=await store.persistForTask({userId:"33333333-3333-4333-8333-333333333333",taskId:plan.taskId,plan});
 assert.equal(result.plan.planDigest,plan.planDigest);assert.equal(committed,true);assert.equal(insertParams[2],"33333333-3333-4333-8333-333333333333");
});
test("rejects task/repository mismatch before inserting a plan",async()=>{
 const plan=makePlan();let inserted=false;
 const client={async query(sql){if(["BEGIN","ROLLBACK"].includes(sql))return{rows:[]};if(sql.includes("FROM tasks"))return{rows:[{id:plan.taskId,user_id:"33333333-3333-4333-8333-333333333333",github_account_id:"other-account",repository_id:plan.identity.repositoryId,repository_full_name:plan.identity.repositoryFullName}]};if(sql.includes("INSERT INTO github_task_change_plans"))inserted=true;throw new Error("Unexpected query");},release(){}};
 const store=new PostgresGithubTaskChangePlanStore({pool:{query:client.query.bind(client),connect:async()=>client}});
 await assert.rejects(store.persistForTask({userId:"33333333-3333-4333-8333-333333333333",taskId:plan.taskId,plan}),{statusCode:409});
 assert.equal(inserted,false);
});

test("rejects a persisted payload whose task identity differs from its database row",async()=>{
 const plan=makePlan();
 const row={id:"44444444-4444-4444-8444-444444444444",task_id:"99999999-9999-4999-8999-999999999999",user_id:"33333333-3333-4333-8333-333333333333",github_account_id:plan.identity.selectedAccountId,repository_id:plan.identity.repositoryId,repository_full_name:plan.identity.repositoryFullName,base_ref:plan.identity.baseRef,base_sha:plan.identity.baseSha,plan_sha256:plan.planDigest,manifest_sha256:plan.manifestDigest,plan_payload:plan,created_at:new Date("2026-01-01T00:00:00Z")};
 const store=new PostgresGithubTaskChangePlanStore({pool:{async query(){return{rows:[row]};},async connect(){throw new Error("not used");}}});
 await assert.rejects(store.getForUser({userId:row.user_id,taskId:row.task_id}),/integrity verification/);
});
