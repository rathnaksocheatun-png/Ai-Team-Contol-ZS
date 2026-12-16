import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import pg from "pg";
import {PostgresGithubWriteApprovalStore} from "../postgres-github-write-approval-store.mjs";
import {createGithubWriteApprovalGate,computeGithubChangeManifestDigest} from "../github-write-approval-gate.mjs";
const {Pool}=pg;
const pool=new Pool({host:process.env.PGHOST,port:Number(process.env.PGPORT||5432),user:process.env.PGUSER,password:process.env.PGPASSWORD,database:process.env.PGDATABASE,max:8,connectionTimeoutMillis:5000,idleTimeoutMillis:5000});
const ownerId="10000000-0000-4000-8000-000000000001",accountId="20000000-0000-4000-8000-000000000001";
const scopes=["contents:write","pull_requests:write"],store=new PostgresGithubWriteApprovalStore({pool});
const changes=[{operation:"update",path:"src/app.mjs",contentSha256:"d".repeat(64)}],manifestDigest=computeGithubChangeManifestDigest(changes);
function approvalInput(){const now=Date.now();return{id:randomUUID(),userId:ownerId,accountId,repositoryId:"repo-ci-gate-"+randomUUID(),baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest,scopes,createdAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+5*60_000).toISOString()};}
function request(v){return{ownerId,accountId,repositoryId:v.repositoryId,baseRef:v.baseRef,baseSha:v.baseSha,planDigest:v.planDigest,manifestDigest:v.manifestDigest,changes};}
try{
 const v=approvalInput();await store.createApproval(v);const approval=await store.getForUser({approvalId:v.id,userId:ownerId});
 const gate=createGithubWriteApprovalGate({store,now:()=>Date.now()});
 const forged={...request(v),changes:[{...changes[0],contentSha256:"e".repeat(64)}]};
 await assert.rejects(gate.authorize({approval,request:forged}),/manifest/);
 const result=await gate.authorize({approval,request:request(v)});
 assert.equal(result.authorizedForPreflight,true);assert.equal(result.githubWritesEnabled,false);assert.equal(result.providerCallsEnabled,false);
 await assert.rejects(gate.authorize({approval,request:request(v)}),/already consumed/);
 assert.equal((await store.getForUser({approvalId:v.id,userId:ownerId})).status,"consumed");
 const revoked=approvalInput();await store.createApproval(revoked);const revokedApproval=await store.getForUser({approvalId:revoked.id,userId:ownerId});
 await pool.query("UPDATE github_accounts SET revoked_at=now() WHERE id=$1 AND user_id=$2",[accountId,ownerId]);
 try{await assert.rejects(gate.authorize({approval:revokedApproval,request:request(revoked)}));}
 finally{await pool.query("UPDATE github_accounts SET revoked_at=NULL WHERE id=$1 AND user_id=$2",[accountId,ownerId]);}
 assert.equal((await store.getForUser({approvalId:revoked.id,userId:ownerId})).status,"approved");
 process.stdout.write("Actual PostgreSQL GitHub write authorization gate: canonical manifest binding, preflight-only behavior, one-time consumption, replay refusal, and revoked-account refusal passed.\\n");
}finally{await pool.end();}
