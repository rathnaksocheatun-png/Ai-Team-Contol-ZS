import {randomUUID} from "node:crypto";

const SHA=/^[a-f0-9]{64}$/i;
const COMMIT=/^[a-f0-9]{40}$/i;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCOPES=Object.freeze(["contents:write","pull_requests:write"]);
const MAX_CHALLENGE_TTL_MS=5*60*1000;
const MAX_APPROVAL_TTL_MS=15*60*1000;

function required(value,name,pattern=UUID){if(typeof value!=="string"||!pattern.test(value))throw new TypeError("A valid "+name+" is required.");return value;}
function digest(value,name,pattern=SHA){return required(value,name,pattern).toLowerCase();}
function timestamp(value,name){const result=new Date(value);if(!Number.isFinite(result.getTime()))throw new TypeError("A valid "+name+" is required.");return result;}
function exactScopes(value){return Array.isArray(value)&&value.length===2&&new Set(value).size===2&&SCOPES.every(scope=>value.includes(scope));}
function rollback(client){return client.query("ROLLBACK").catch(()=>{});}
function approvalFrom(row,scopes=SCOPES){return Object.freeze({
 id:row.id,userId:row.user_id,taskId:row.task_id,accountId:row.github_account_id,repositoryId:row.repository_id,
 baseRef:row.base_ref,baseSha:String(row.base_sha).trim(),planDigest:String(row.plan_sha256).trim(),
 manifestDigest:String(row.manifest_sha256).trim(),scopes:Object.freeze([...scopes]),status:"approved",
 createdAt:new Date(row.created_at).toISOString(),expiresAt:new Date(row.expires_at).toISOString()
});}

export class PostgresGithubApprovalConfirmationStore{
 constructor({pool}={}){if(!pool||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool with connect() is required.");this.pool=pool;}

 async createConfirmationChallenge(input={}){
  const challengeId=required(input.challengeId,"challenge id"),userId=required(input.userId,"owner id"),
   tokenHash=digest(input.tokenHash,"challenge token hash"),review=input.review??{},
   taskId=required(review.taskId,"Build task id"),accountId=required(review.accountId,"GitHub account id"),
   repositoryId=required(review.repositoryId,"repository id",/^.{1,128}$/),
   baseRef=required(review.baseRef,"base ref",/^.{1,255}$/),baseSha=digest(review.baseSha,"base SHA",COMMIT),
   planDigest=digest(review.planDigest,"plan digest"),manifestDigest=digest(review.manifestDigest,"manifest digest"),
   scopes=review.scopes;
  if(!exactScopes(scopes))throw new TypeError("The exact minimal GitHub write scopes are required.");
  const created=timestamp(input.createdAt,"challenge creation time"),expires=timestamp(input.expiresAt,"challenge expiry"),
   approvalExpires=timestamp(review.expiresAt,"approval expiry");
  if(expires<=created||expires.getTime()-created.getTime()>MAX_CHALLENGE_TTL_MS||expires>approvalExpires)throw new TypeError("Challenge expiry must be within five minutes and no later than approval expiry.");
  if(approvalExpires<=created||approvalExpires.getTime()-created.getTime()>MAX_APPROVAL_TTL_MS)throw new TypeError("Approval expiry must be within fifteen minutes.");
  const client=await this.pool.connect();
  try{
   await client.query("BEGIN");
   const account=await client.query("SELECT id FROM github_accounts WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL FOR UPDATE",[accountId,userId]);
   if(account.rowCount!==1)throw new Error("Selected GitHub account is unavailable for this owner.");
   const task=await client.query("SELECT id FROM tasks WHERE id=$1 AND user_id=$2 AND github_account_id=$3 AND repository_id=$4 FOR UPDATE",[taskId,userId,accountId,repositoryId]);
   if(task.rowCount!==1)throw new Error("Build task is unavailable or no longer matches the selected GitHub target.");
   await client.query(
    "INSERT INTO github_write_approval_confirmation_challenges(id,user_id,task_id,github_account_id,token_sha256,repository_id,base_ref,base_sha,plan_sha256,manifest_sha256,scopes,approval_expires_at,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
    [challengeId,userId,taskId,accountId,tokenHash,repositoryId,baseRef,baseSha,planDigest,manifestDigest,[...SCOPES],approvalExpires.toISOString(),created.toISOString(),expires.toISOString()]
   );
   await client.query("COMMIT");
  }catch(error){await rollback(client);throw error;}finally{client.release();}
 }

 async confirmAndCreateApproval(input={}){
  const challengeId=required(input.challengeId,"challenge id"),userId=required(input.userId,"owner id"),
   tokenHash=digest(input.tokenHash,"challenge token hash"),confirmed=timestamp(input.confirmedAt,"confirmation time"),
   client=await this.pool.connect();
  try{
   await client.query("BEGIN");
   const found=await client.query("SELECT * FROM github_write_approval_confirmation_challenges WHERE id=$1 AND user_id=$2 FOR UPDATE",[challengeId,userId]);
   const challenge=found.rows?.[0];
   if(!challenge||!UUID.test(challenge.task_id??"")||challenge.token_sha256.trim().toLowerCase()!==tokenHash||challenge.consumed_at||
      new Date(challenge.expires_at)<=confirmed||new Date(challenge.approval_expires_at)<=confirmed||
      !exactScopes(challenge.scopes)){
    await rollback(client);return null;
   }
   const account=await client.query("SELECT id FROM github_accounts WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL FOR UPDATE",[challenge.github_account_id,userId]);
   if(account.rowCount!==1){await rollback(client);return null;}
   const task=await client.query("SELECT id FROM tasks WHERE id=$1 AND user_id=$2 AND github_account_id=$3 AND repository_id=$4 FOR UPDATE",[challenge.task_id,userId,challenge.github_account_id,challenge.repository_id]);
   if(task.rowCount!==1){await rollback(client);return null;}
   // The task row lock serializes confirmations for this task, including competing challenges.
   const active=await client.query("SELECT id FROM github_write_approvals WHERE task_id=$1 AND user_id=$2 AND status='approved' AND expires_at>$3 FOR UPDATE",[challenge.task_id,userId,confirmed.toISOString()]);
   if(active.rowCount>0){await rollback(client);return null;}
   const approvalId=randomUUID();
   const inserted=await client.query(
    "INSERT INTO github_write_approvals(id,user_id,task_id,github_account_id,repository_id,base_ref,base_sha,plan_sha256,manifest_sha256,scopes,status,created_at,expires_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'approved',$11,$12,$11) RETURNING id,user_id,task_id,github_account_id,repository_id,base_ref,base_sha,plan_sha256,manifest_sha256,scopes,status,created_at,expires_at",
    [approvalId,userId,challenge.task_id,challenge.github_account_id,challenge.repository_id,challenge.base_ref,challenge.base_sha,challenge.plan_sha256,challenge.manifest_sha256,[...SCOPES],confirmed.toISOString(),new Date(challenge.approval_expires_at).toISOString()]
   );
   await client.query(
    "INSERT INTO github_write_approval_events(approval_id,user_id,event_type,safe_metadata,created_at) VALUES($1,$2,'created',$3::jsonb,$4)",
    [approvalId,userId,JSON.stringify({taskId:challenge.task_id,repositoryId:challenge.repository_id,baseRef:challenge.base_ref,baseSha:challenge.base_sha,planDigest:challenge.plan_sha256,manifestDigest:challenge.manifest_sha256,scopes:SCOPES,confirmationChallengeId:challengeId}),confirmed.toISOString()]
   );
   const consumed=await client.query(
    "UPDATE github_write_approval_confirmation_challenges SET consumed_at=$2,approval_id=$3 WHERE id=$1 AND user_id=$4 AND task_id=$5 AND consumed_at IS NULL AND expires_at>$2 AND approval_expires_at>$2 RETURNING id",
    [challengeId,confirmed.toISOString(),approvalId,userId,challenge.task_id]
   );
   if(consumed.rowCount!==1){await rollback(client);return null;}
   await client.query("COMMIT");
   return inserted.rows?.[0]?approvalFrom(inserted.rows[0]):null;
  }catch(error){await rollback(client);throw error;}finally{client.release();}
 }
}
