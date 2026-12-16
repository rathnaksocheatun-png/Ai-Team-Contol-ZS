import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import pg from "pg";
import {createGithubBranchFileChangePlanner} from "../github-branch-file-change-planner.mjs";
import {PostgresGithubTaskChangePlanStore} from "../github-task-change-plan-store.mjs";

const {Pool}=pg;
const pool=new Pool({host:process.env.PGHOST,port:Number(process.env.PGPORT||5432),user:process.env.PGUSER,password:process.env.PGPASSWORD,database:process.env.PGDATABASE,max:6,connectionTimeoutMillis:5000,idleTimeoutMillis:5000});
const ownerId=randomUUID(),accountId=randomUUID(),taskId=randomUUID();
const planner=createGithubBranchFileChangePlanner();
const store=new PostgresGithubTaskChangePlanStore({pool});
try{
 await pool.query("INSERT INTO app_users(id,auth_subject) VALUES($1,$2)",[ownerId,"phase293-"+ownerId]);
 await pool.query("INSERT INTO github_accounts(id,user_id,provider_account_id,login) VALUES($1,$2,$3,$4)",[accountId,ownerId,"provider-"+accountId,"phase293"]);
 await pool.query("INSERT INTO tasks(id,user_id,github_account_id,repository_id,repository_full_name,project_type,task_description,plan_text,plan_sha256,status,created_at,approved_at) VALUES($1,$2,$3,$4,$5,'website','test task','test plan',$6,'draft',now(),NULL)",[taskId,ownerId,accountId,"repo-"+taskId,"owner/repo", "d".repeat(64)]);
 const plan=planner.plan({taskId,selectedAccountId:accountId,repository:{accountId,repositoryId:"repo-"+taskId,fullName:"owner/repo"},expectedRepository:{accountId,repositoryId:"repo-"+taskId,fullName:"owner/repo"},baseRef:"main",baseSha:"a".repeat(40),changes:[{operation:"create",path:"src/app.js",contentSha256:"b".repeat(64),bytes:12,baseExists:false}]});
 const saved=await store.persistForTask({userId:ownerId,taskId,plan});
 assert.equal(saved.plan.planDigest,plan.planDigest);
 assert.equal((await store.getForUser({userId:ownerId,taskId})).plan.manifestDigest,plan.manifestDigest);
 assert.equal(await store.getForUser({userId:randomUUID(),taskId}),null,"another owner cannot read the plan");
 await assert.rejects(pool.query("UPDATE github_task_change_plans SET plan_sha256=$2 WHERE task_id=$1",[taskId,"e".repeat(64)]),/immutable/);
 const changed=planner.plan({taskId,selectedAccountId:accountId,repository:{accountId,repositoryId:"repo-"+taskId,fullName:"owner/repo"},expectedRepository:{accountId,repositoryId:"repo-"+taskId,fullName:"owner/repo"},baseRef:"main",baseSha:"a".repeat(40),changes:[{operation:"create",path:"src/other.js",contentSha256:"c".repeat(64),bytes:14,baseExists:false}]});
 await assert.rejects(store.persistForTask({userId:ownerId,taskId,plan:changed}),{statusCode:409});
 process.stdout.write("Actual PostgreSQL canonical GitHub task change plans: owner binding, digest verification, immutable persistence, and replacement rejection passed.\n");
}finally{
 await pool.query("DELETE FROM app_users WHERE id=$1",[ownerId]).catch(()=>{});
 await pool.end();
}
