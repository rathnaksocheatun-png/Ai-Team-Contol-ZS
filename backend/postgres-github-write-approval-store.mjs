import {randomUUID} from "node:crypto";
const SHA=/^[a-f0-9]{64}$/i, COMMIT=/^[a-f0-9]{40}$/i, ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SCOPES=["contents:write","pull_requests:write"];
function req(v,n,p=ID){if(typeof v!=="string"||!p.test(v))throw new TypeError("A valid "+n+" is required.");return v;}
function date(v,n){const d=new Date(v);if(!Number.isFinite(d.getTime()))throw new TypeError("A valid "+n+" is required.");return d;}
function dig(v,n,p=SHA){return req(v,n,p).toLowerCase();}
export class PostgresGithubWriteApprovalStore{
 constructor({pool,now=()=>new Date()}={}){if(!pool||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool with connect() is required.");if(typeof now!=="function")throw new TypeError("A clock function is required.");this.pool=pool;this.now=now;}
 async createApproval(v={}){
  const userId=req(v.userId,"owner id"),accountId=req(v.accountId,"account id"),repositoryId=req(v.repositoryId,"repository id"),baseRef=req(v.baseRef,"base ref",/^.{1,255}$/),baseSha=dig(v.baseSha,"base SHA",COMMIT),planDigest=dig(v.planDigest,"plan digest"),manifestDigest=dig(v.manifestDigest,"manifest digest"),id=v.id?req(v.id,"approval id"):randomUUID();
  if(!Array.isArray(v.scopes)||v.scopes.length!==2||new Set(v.scopes).size!==2||SCOPES.some(s=>!v.scopes.includes(s))||v.scopes.some(s=>!SCOPES.includes(s)))throw new TypeError("The exact minimal GitHub write scopes are required.");
  const created=date(v.createdAt??this.now(),"creation time"),expires=date(v.expiresAt,"expiry");if(expires<=created)throw new TypeError("Approval expiry must follow creation.");
  const c=await this.pool.connect();try{await c.query("BEGIN");
   const a=await c.query("SELECT id FROM github_accounts WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL FOR UPDATE",[accountId,userId]);if(a.rowCount!==1)throw new Error("Selected GitHub account is unavailable for this owner.");
   await c.query("INSERT INTO github_write_approvals(id,user_id,github_account_id,repository_id,base_ref,base_sha,plan_sha256,manifest_sha256,scopes,status,created_at,expires_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'approved',$10,$11,$10)",[id,userId,accountId,repositoryId,baseRef,baseSha,planDigest,manifestDigest,v.scopes,created.toISOString(),expires.toISOString()]);
   await c.query("INSERT INTO github_write_approval_events(approval_id,user_id,event_type,safe_metadata,created_at) VALUES($1,$2,'created',$3::jsonb,$4)",[id,userId,JSON.stringify({repositoryId,baseRef,baseSha,planDigest,manifestDigest,scopes:v.scopes}),created.toISOString()]);
   await c.query("COMMIT");return Object.freeze({id,userId,accountId,repositoryId,baseRef,baseSha,planDigest,manifestDigest,scopes:Object.freeze([...v.scopes]),status:"approved",createdAt:created.toISOString(),expiresAt:expires.toISOString()});
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }
 async consumeOnce(v={}){
  const id=req(v.approvalId,"approval id"),userId=req(v.ownerId,"owner id"),accountId=req(v.accountId,"account id"),repositoryId=req(v.repositoryId,"repository id"),baseRef=req(v.baseRef,"base ref",/^.{1,255}$/),baseSha=dig(v.baseSha,"base SHA",COMMIT),planDigest=dig(v.planDigest,"plan digest"),manifestDigest=dig(v.manifestDigest,"manifest digest"),now=date(v.consumedAt??this.now(),"consumption time"),c=await this.pool.connect();
  try{await c.query("BEGIN");const r=await c.query("SELECT * FROM github_write_approvals WHERE id=$1 AND user_id=$2 FOR UPDATE",[id,userId]),x=r.rows[0];
   if(x&&x.status==="approved"&&new Date(x.expires_at)<=now){
    await c.query("UPDATE github_write_approvals SET status='expired',updated_at=$2 WHERE id=$1 AND status='approved'",[id,now.toISOString()]);
    await c.query("INSERT INTO github_write_approval_events(approval_id,user_id,event_type,safe_metadata,created_at) VALUES($1,$2,'expired','{}'::jsonb,$3)",[id,userId,now.toISOString()]);
    await c.query("COMMIT");return false;
   }
   if(!x||x.status!=="approved"||x.revoked_at||x.github_account_id!==accountId||x.repository_id!==repositoryId||x.base_ref!==baseRef||String(x.base_sha).trim().toLowerCase()!==baseSha||String(x.plan_sha256).trim().toLowerCase()!==planDigest||String(x.manifest_sha256).trim().toLowerCase()!==manifestDigest||!Array.isArray(x.scopes)||SCOPES.some(s=>!x.scopes.includes(s))){await c.query("ROLLBACK");return false;}
   const a=await c.query("SELECT id FROM github_accounts WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL FOR UPDATE",[accountId,userId]);if(a.rowCount!==1){await c.query("ROLLBACK");return false;}
   const u=await c.query("UPDATE github_write_approvals SET status='consumed',consumed_at=$2,updated_at=$2 WHERE id=$1 AND status='approved' RETURNING id",[id,now.toISOString()]);if(u.rowCount!==1){await c.query("ROLLBACK");return false;}
   await c.query("INSERT INTO github_write_approval_events(approval_id,user_id,event_type,safe_metadata,created_at) VALUES($1,$2,'consumed',$3::jsonb,$4)",[id,userId,JSON.stringify({accountId,repositoryId,baseSha,planDigest,manifestDigest}),now.toISOString()]);await c.query("COMMIT");return true;
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }
 async revoke({approvalId,userId}={}){approvalId=req(approvalId,"approval id");userId=req(userId,"owner id");const now=date(this.now(),"revocation time"),c=await this.pool.connect();try{await c.query("BEGIN");const r=await c.query("SELECT id,status FROM github_write_approvals WHERE id=$1 AND user_id=$2 FOR UPDATE",[approvalId,userId]);if(!r.rows[0]||r.rows[0].status==="revoked"){await c.query("ROLLBACK");return false;}await c.query("UPDATE github_write_approvals SET status='revoked',revoked_at=$2,updated_at=$2 WHERE id=$1",[approvalId,now.toISOString()]);await c.query("INSERT INTO github_write_approval_events(approval_id,user_id,event_type,safe_metadata,created_at) VALUES($1,$2,'revoked','{}'::jsonb,$3)",[approvalId,userId,now.toISOString()]);await c.query("COMMIT");return true;}catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}}
 async getForUser({approvalId,userId}={}){approvalId=req(approvalId,"approval id");userId=req(userId,"owner id");const r=await this.pool.query("SELECT id,user_id,github_account_id,repository_id,base_ref,base_sha,plan_sha256,manifest_sha256,scopes,status,created_at,expires_at,consumed_at,revoked_at FROM github_write_approvals WHERE id=$1 AND user_id=$2",[approvalId,userId]);const x=r.rows[0];return x?Object.freeze({id:x.id,userId:x.user_id,accountId:x.github_account_id,repositoryId:x.repository_id,baseRef:x.base_ref,baseSha:String(x.base_sha).trim(),planDigest:String(x.plan_sha256).trim(),manifestDigest:String(x.manifest_sha256).trim(),scopes:Object.freeze([...x.scopes]),status:x.status,createdAt:x.created_at,expiresAt:x.expires_at,consumedAt:x.consumed_at,revokedAt:x.revoked_at}):null;}
}