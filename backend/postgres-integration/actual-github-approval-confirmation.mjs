import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import pg from "pg";
import {PostgresGithubApprovalConfirmationStore} from "../postgres-github-approval-confirmation-store.mjs";

const {Pool}=pg;
const pool=new Pool({host:process.env.PGHOST,port:Number(process.env.PGPORT||5432),user:process.env.PGUSER,password:process.env.PGPASSWORD,database:process.env.PGDATABASE,max:8,connectionTimeoutMillis:5000,idleTimeoutMillis:5000});
const ownerId="10000000-0000-4000-8000-000000000001";
const accountId="20000000-0000-4000-8000-000000000001";
const store=new PostgresGithubApprovalConfirmationStore({pool});
const taskIds=[];
const hash=value=>createHash("sha256").update(value,"utf8").digest("hex");
function review(){const taskId=randomUUID();taskIds.push(taskId);return{taskId,accountId,repositoryId:"repo-ci-confirm-"+randomUUID(),baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64),scopes:["contents:write","pull_requests:write"],expiresAt:new Date(Date.now()+10*60_000).toISOString()};}
async function prepare(){const rawToken=randomUUID()+randomUUID(),createdAt=new Date(),r=review(),challengeId=randomUUID();
 await pool.query("INSERT INTO tasks(id,user_id,github_account_id,repository_id,repository_full_name,project_type,task_description,plan_text,plan_sha256,status,created_at,approved_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now(),NULL)",[r.taskId,ownerId,accountId,r.repositoryId,"owner/repo","website","phase 295 test","phase 295 plan","b".repeat(64),"draft"]);
 await store.createConfirmationChallenge({challengeId,userId:ownerId,tokenHash:hash(rawToken),review:r,createdAt:createdAt.toISOString(),expiresAt:new Date(createdAt.getTime()+4*60_000).toISOString()});
 return{challengeId,userId:ownerId,tokenHash:hash(rawToken),confirmedAt:new Date().toISOString(),review:r};
}
async function counts(repositoryId){const r=await pool.query("SELECT count(*)::int AS approvals FROM github_write_approvals WHERE user_id=$1 AND repository_id=$2",[ownerId,repositoryId]);return r.rows[0].approvals;}
try{
 const once=await prepare();
 const [a,b]=await Promise.all([store.confirmAndCreateApproval(once),store.confirmAndCreateApproval(once)]);
 assert.equal([a,b].filter(Boolean).length,1,"one challenge must create exactly one approval");
 assert.equal(a?.taskId??b?.taskId,once.review.taskId,"approval must retain the exact Build task identity");
 assert.equal(await counts(once.review.repositoryId),1,"exactly one durable approval row must exist");
 const replay=await store.confirmAndCreateApproval(once);assert.equal(replay,null,"a consumed challenge cannot be replayed");

 const expired=await prepare();const expiredResult=await store.confirmAndCreateApproval({...expired,confirmedAt:new Date(Date.now()+6*60_000).toISOString()});
 assert.equal(expiredResult,null,"an expired challenge must not create an approval");
 assert.equal(await counts(expired.review.repositoryId),0);

 const foreign=await prepare();const foreignResult=await store.confirmAndCreateApproval({...foreign,userId:"10000000-0000-4000-8000-000000000002"});
 assert.equal(foreignResult,null,"another owner cannot confirm a challenge");
 assert.equal(await counts(foreign.review.repositoryId),0);

 const revoked=await prepare();
 await pool.query("UPDATE github_accounts SET revoked_at=now() WHERE id=$1 AND user_id=$2",[accountId,ownerId]);
 try{
  assert.equal(await store.confirmAndCreateApproval(revoked),null,"a revoked GitHub account must block approval creation");
  assert.equal(await counts(revoked.review.repositoryId),0);
 }finally{
  await pool.query("UPDATE github_accounts SET revoked_at=NULL WHERE id=$1 AND user_id=$2",[accountId,ownerId]);
 }
 process.stdout.write("Actual PostgreSQL GitHub approval confirmation: task binding, one-time concurrent confirmation, replay, expiry, owner isolation, and account revocation passed.\\n");
}finally{await pool.query("DELETE FROM tasks WHERE id = ANY($1::uuid[])",[taskIds]).catch(()=>{});await pool.end();}
