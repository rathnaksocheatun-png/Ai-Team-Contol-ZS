import test from "node:test";
import assert from "node:assert/strict";
import {PostgresGithubApprovalConfirmationStore} from "./postgres-github-approval-confirmation-store.mjs";

const owner="10000000-0000-4000-8000-000000000001";
const account="20000000-0000-4000-8000-000000000001";
const taskId="50000000-0000-4000-8000-000000000001";
const challengeId="30000000-0000-4000-8000-000000000001";
const approvalId="40000000-0000-4000-8000-000000000001";
const hash="a".repeat(64),sha="b".repeat(40),manifest="c".repeat(64);
const review={taskId,accountId:account,repositoryId:"repo-1",baseRef:"main",baseSha:sha,planDigest:hash,manifestDigest:manifest,scopes:["contents:write","pull_requests:write"],expiresAt:"2030-01-01T00:15:00.000Z"};
const challenge={challengeId,userId:owner,tokenHash:hash,review,createdAt:"2030-01-01T00:00:00.000Z",expiresAt:"2030-01-01T00:05:00.000Z"};
const confirmation={challengeId,userId:owner,tokenHash:hash,confirmedAt:"2030-01-01T00:01:00.000Z"};

function fixture({accountExists=true,taskExists=true,taskMatches=true,challengeExists=true,tokenHash=hash,expiresAt=challenge.expiresAt,approvalExpiresAt=review.expiresAt,consumed=false,activeApproval=false}={}){
 const state={queries:[],released:0,committed:0,rolledBack:0,approval:null,challenge:challengeExists?{
  id:challengeId,user_id:owner,task_id:taskId,github_account_id:account,token_sha256:tokenHash,repository_id:review.repositoryId,
  base_ref:review.baseRef,base_sha:review.baseSha,plan_sha256:review.planDigest,manifest_sha256:review.manifestDigest,
  scopes:[...review.scopes],approval_expires_at:approvalExpiresAt,created_at:challenge.createdAt,expires_at:expiresAt,
  consumed_at:consumed?"2030-01-01T00:00:30.000Z":null,approval_id:consumed?approvalId:null
 }:null};
 const client={async query(sql,params=[]){
  state.queries.push({sql,params});
  if(sql==="BEGIN")return{rowCount:0,rows:[]};
  if(sql==="COMMIT"){state.committed++;return{rowCount:0,rows:[]};}
  if(sql==="ROLLBACK"){state.rolledBack++;return{rowCount:0,rows:[]};}
  if(sql.includes("FROM github_accounts"))return{rowCount:accountExists?1:0,rows:accountExists?[{id:account}]:[]};
  if(sql.includes("FROM tasks WHERE id=$1 AND user_id=$2"))return{rowCount:taskExists&&taskMatches?1:0,rows:taskExists&&taskMatches?[{id:taskId}]:[]};
  if(sql.includes("FROM github_write_approvals WHERE task_id="))return{rowCount:activeApproval?1:0,rows:activeApproval?[{id:approvalId}]:[]};
  if(sql.includes("FROM github_write_approval_confirmation_challenges WHERE id=")){const match=Boolean(state.challenge&&state.challenge.id===params[0]&&state.challenge.user_id===params[1]);return{rowCount:match?1:0,rows:match?[state.challenge]:[]};}
  if(sql.startsWith("INSERT INTO github_write_approval_confirmation_challenges"))return{rowCount:1,rows:[]};
  if(sql.startsWith("INSERT INTO github_write_approvals")){state.approval={id:params[0],user_id:params[1],task_id:params[2],github_account_id:params[3],repository_id:params[4],base_ref:params[5],base_sha:params[6],plan_sha256:params[7],manifest_sha256:params[8],scopes:params[9],status:"approved",created_at:params[10],expires_at:params[11]};return{rowCount:1,rows:[state.approval]};}
  if(sql.startsWith("INSERT INTO github_write_approval_events"))return{rowCount:1,rows:[]};
  if(sql.startsWith("UPDATE github_write_approval_confirmation_challenges")){if(!state.challenge||state.challenge.consumed_at||new Date(state.challenge.expires_at)<=new Date(params[1])||new Date(state.challenge.approval_expires_at)<=new Date(params[1])||state.challenge.task_id!==params[4])return{rowCount:0,rows:[]};state.challenge.consumed_at=params[1];state.challenge.approval_id=params[2];return{rowCount:1,rows:[{id:challengeId}]};}
  throw new Error("Unexpected SQL: "+sql);
 },release(){state.released++;}};
 return{state,store:new PostgresGithubApprovalConfirmationStore({pool:{connect:async()=>client}})};
}

test("stores only the token hash and locks the selected active owner account and task",async()=>{
 const f=fixture();await f.store.createConfirmationChallenge(challenge);
 const insert=f.state.queries.find(q=>q.sql.startsWith("INSERT INTO github_write_approval_confirmation_challenges"));
 assert.ok(insert);assert.equal(insert.params[4],hash);assert.equal(insert.params[2],taskId);assert.ok(!insert.params.includes("raw-token"));
 assert.ok(f.state.queries.some(q=>q.sql.includes("FROM github_accounts")&&q.sql.endsWith("FOR UPDATE")));
 assert.ok(f.state.queries.some(q=>q.sql.includes("FROM tasks")&&q.sql.endsWith("FOR UPDATE")));
 assert.equal(f.state.committed,1);assert.equal(f.state.rolledBack,0);assert.equal(f.state.released,1);
});

test("confirmation creates task-bound approval, audit event, and challenge consumption in one transaction",async()=>{
 const f=fixture();const result=await f.store.confirmAndCreateApproval(confirmation);
 assert.equal(result.status,"approved");assert.equal(result.repositoryId,"repo-1");assert.equal(result.baseSha,sha);assert.equal(result.taskId,taskId);
 assert.equal(f.state.committed,1);assert.equal(f.state.rolledBack,0);
 const insert=f.state.queries.find(q=>q.sql.startsWith("INSERT INTO github_write_approvals"));
 const audit=f.state.queries.find(q=>q.sql.startsWith("INSERT INTO github_write_approval_events"));
 const consume=f.state.queries.find(q=>q.sql.startsWith("UPDATE github_write_approval_confirmation_challenges"));
 assert.ok(insert&&audit&&consume);assert.ok(consume.sql.includes("task_id=$5"));assert.ok(consume.sql.includes("consumed_at IS NULL"));
 assert.deepEqual(insert.params[9],review.scopes);assert.equal(insert.params[2],taskId);assert.equal(audit.params[2].includes("raw-token"),false);
});

test("does not create an approval for an unknown, wrong-token, expired, or consumed challenge",async()=>{
 for(const options of [{challengeExists:false},{tokenHash:"d".repeat(64)},{expiresAt:"2030-01-01T00:00:30.000Z"},{consumed:true}]){
  const f=fixture(options);assert.equal(await f.store.confirmAndCreateApproval(confirmation),null);
  assert.equal(f.state.queries.some(q=>q.sql.startsWith("INSERT INTO github_write_approvals")),false);
  assert.equal(f.state.committed,0);assert.equal(f.state.rolledBack,1);
 }
});

test("rechecks account revocation and task ownership/target before inserting approval",async()=>{
 const revoked=fixture({accountExists:false});assert.equal(await revoked.store.confirmAndCreateApproval(confirmation),null);
 assert.equal(revoked.state.queries.some(q=>q.sql.startsWith("INSERT INTO github_write_approvals")),false);
 assert.equal(revoked.state.rolledBack,1);
 const changedTask=fixture({taskMatches:false});assert.equal(await changedTask.store.confirmAndCreateApproval(confirmation),null);
 assert.equal(changedTask.state.queries.some(q=>q.sql.startsWith("INSERT INTO github_write_approvals")),false);
 assert.equal(changedTask.state.rolledBack,1);
});

test("refuses to persist a challenge for a foreign or revoked account or mismatched task",async()=>{
 const f=fixture({accountExists:false});await assert.rejects(f.store.createConfirmationChallenge(challenge),/Selected GitHub account/);
 assert.equal(f.state.rolledBack,1);assert.equal(f.state.queries.some(q=>q.sql.startsWith("INSERT INTO github_write_approval_confirmation_challenges")),false);
 const mismatch=fixture({taskMatches:false});await assert.rejects(mismatch.store.createConfirmationChallenge(challenge),/Build task is unavailable/);
 assert.equal(mismatch.state.queries.some(q=>q.sql.startsWith("INSERT INTO github_write_approval_confirmation_challenges")),false);
});

test("enforces bounded challenge and approval expiry, UUID task binding, and exact scopes before SQL",async()=>{
 const f=fixture();
 await assert.rejects(f.store.createConfirmationChallenge({...challenge,review:{...review,taskId:"not-a-uuid"}}),/Build task id/);
 await assert.rejects(f.store.createConfirmationChallenge({...challenge,expiresAt:"2030-01-01T00:10:00.000Z"}),/five minutes/);
 await assert.rejects(f.store.createConfirmationChallenge({...challenge,review:{...review,expiresAt:"2030-01-01T00:30:00.000Z"}}),/fifteen minutes/);
 await assert.rejects(f.store.createConfirmationChallenge({...challenge,review:{...review,scopes:["contents:write","admin:write"]}}),/exact minimal/);
 assert.equal(f.state.queries.length,0);
});

test("confirmation is owner-bound and rechecks task identity in the final atomic update",async()=>{
 const f=fixture();assert.equal(await f.store.confirmAndCreateApproval({...confirmation,userId:"10000000-0000-4000-8000-000000000002"}),null);
 const lookup=f.state.queries.find(q=>q.sql.includes("FROM github_write_approval_confirmation_challenges WHERE id="));
 assert.deepEqual(lookup.params,[challengeId,"10000000-0000-4000-8000-000000000002"]);
});


test("does not create a second active approval for the same task",async()=>{
 const f=fixture({activeApproval:true});
 assert.equal(await f.store.confirmAndCreateApproval(confirmation),null);
 assert.equal(f.state.queries.some(q=>q.sql.startsWith("INSERT INTO github_write_approvals")),false);
 assert.equal(f.state.rolledBack,1);
});
