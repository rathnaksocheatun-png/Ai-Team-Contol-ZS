import { createHash, randomUUID } from "node:crypto";
import { deriveGithubTaskBranchName } from "./github-branch-file-change-planner.mjs";

const SHA256=/^[a-f0-9]{64}$/;
const COMMIT=/^[a-f0-9]{40}$/;
const IDENT=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const REPOSITORY=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const RESERVED=/(^|\/)(?:\.git|\.github)(?:\/|$)|(^|\/)\.gitmodules$/i;
const ENV_FILE=/(^|\/)\.env(?:\.|$)/i;
const MAX_FILES=20,MAX_FILE_BYTES=256*1024,MAX_TOTAL_BYTES=1024*1024,MAX_PATH=240;

function reject(message){throw new TypeError("Canonical GitHub change plan rejected: "+message);}
function digest(value,label){if(typeof value!=="string"||!SHA256.test(value))reject("invalid "+label);return value;}
function hash(value){return createHash("sha256").update(JSON.stringify(value),"utf8").digest("hex");}
function pathValue(value){
 if(typeof value!=="string"||!value||value.length>MAX_PATH||value.startsWith("/")||value.endsWith("/")||value.includes("\\")||/[\u0000-\u001f\u007f]/.test(value)||value!==value.normalize("NFC"))reject("invalid file path");
 const parts=value.split("/");
 if(parts.some(part=>!part||part==="."||part===".."||part.endsWith(".")||part.endsWith(" ")))reject("ambiguous file path");
 if(RESERVED.test(value)||ENV_FILE.test(value)||parts.some(part=>/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(part)))reject("protected file path");
 return value;
}

/** Rebuild the exact planner payload and independently verify both SHA-256 digests. */
export function canonicalizeGithubTaskChangePlan(input){
 if(!input||typeof input!=="object"||Array.isArray(input)||input.version!==1||input.mode!=="dry-run-only")reject("unsupported plan version or mode");
 if(input.githubWritesEnabled!==false||input.providerCallsEnabled!==false||input.workersEnabled!==false||input.mergeEnabled!==false||input.deploymentEnabled!==false)reject("plan capability flags must remain disabled");
 const taskId=input.taskId;
 if(typeof taskId!=="string"||!IDENT.test(taskId))reject("invalid task id");
 const raw=input.identity;
 if(!raw||typeof raw!=="object"||Array.isArray(raw))reject("repository identity is required");
 const identity={
  selectedAccountId:raw.selectedAccountId,
  repositoryId:raw.repositoryId,
  repositoryFullName:raw.repositoryFullName,
  baseRef:raw.baseRef,
  baseSha:raw.baseSha
 };
 if(!IDENT.test(identity.selectedAccountId??"")||!IDENT.test(identity.repositoryId??""))reject("invalid account or repository id");
 if(typeof identity.repositoryFullName!=="string"||!REPOSITORY.test(identity.repositoryFullName)||identity.repositoryFullName.includes(".."))reject("invalid repository full name");
 if(typeof identity.baseRef!=="string"||!identity.baseRef||identity.baseRef.length>200||identity.baseRef.startsWith("/")||identity.baseRef.endsWith("/")||identity.baseRef.includes("//")||identity.baseRef.includes("..")||/[\u0000-\u0020~^:?*\[\\]/.test(identity.baseRef))reject("invalid base ref");
 if(typeof identity.baseSha!=="string"||!COMMIT.test(identity.baseSha))reject("invalid immutable base SHA");
 identity.baseSha=identity.baseSha.toLowerCase();
 const branchName=deriveGithubTaskBranchName(taskId);
 if(input.branchName!==branchName)reject("derived branch name mismatch");
 if(!Array.isArray(input.changes)||input.changes.length<1||input.changes.length>MAX_FILES)reject("invalid change list");
 let totalBytes=0;const seen=new Set(),folded=new Set();
 const changes=input.changes.map(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item))reject("invalid change entry");
  if(item.operation!=="create"&&item.operation!=="update")reject("unsupported operation");
  const path=pathValue(item.path),lower=path.toLocaleLowerCase("en-US");
  if(seen.has(path)||folded.has(lower))reject("duplicate or case-conflicting paths");
  seen.add(path);folded.add(lower);
  const contentSha256=digest(item.contentSha256,"file content digest");
  const baseContentSha256=item.operation==="update"?digest(item.baseContentSha256,"base file content digest").toLowerCase():null;
  if(item.operation==="create"&&item.baseContentSha256!==null&&item.baseContentSha256!==undefined)reject("create cannot bind an existing base file digest");
  if(!Number.isSafeInteger(item.bytes)||item.bytes<0||item.bytes>MAX_FILE_BYTES)reject("invalid file size");
  totalBytes+=item.bytes;if(totalBytes>MAX_TOTAL_BYTES)reject("total file size exceeded");
  return Object.freeze({operation:item.operation,path,contentSha256:contentSha256.toLowerCase(),baseContentSha256,bytes:item.bytes});
 }).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 if(input.totalFiles!==changes.length||input.totalBytes!==totalBytes)reject("file count or byte total mismatch");
 const manifestDigest=hash(changes);
 if(input.manifestDigest!==manifestDigest)reject("manifest digest mismatch");
 const payload={version:1,taskId,identity,branchName,changes,manifestDigest,totalBytes};
 const planDigest=hash(payload);
 if(input.planDigest!==planDigest)reject("plan digest mismatch");
 return Object.freeze({...payload,mode:"dry-run-only",totalFiles:changes.length,planDigest,githubWritesEnabled:false,providerCallsEnabled:false,workersEnabled:false,mergeEnabled:false,deploymentEnabled:false});
}

function mapped(row){
 const plan=canonicalizeGithubTaskChangePlan(row.plan_payload);
 if(plan.taskId!==String(row.task_id)||plan.planDigest!==String(row.plan_sha256).trim()||plan.manifestDigest!==String(row.manifest_sha256).trim()||
    plan.identity.selectedAccountId!==String(row.github_account_id)||plan.identity.repositoryId!==String(row.repository_id)||
    plan.identity.repositoryFullName!==row.repository_full_name||plan.identity.baseRef!==row.base_ref||
    plan.identity.baseSha!==String(row.base_sha).trim().toLowerCase())throw new Error("Persisted canonical GitHub change plan failed integrity verification.");
 return Object.freeze({id:String(row.id),taskId:String(row.task_id),userId:String(row.user_id),createdAt:new Date(row.created_at).toISOString(),plan});
}

export class PostgresGithubTaskChangePlanStore{
 constructor({pool,now=()=>new Date()}={}){
  if(!pool||typeof pool.query!=="function"||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool is required.");
  if(typeof now!=="function")throw new TypeError("A trusted clock is required.");
  this.pool=pool;this.now=now;
 }
 async persistForTask({userId,taskId,plan:input}={}){
  if(typeof userId!=="string"||!IDENT.test(userId)||typeof taskId!=="string"||!IDENT.test(taskId))throw new TypeError("Valid owner and task identifiers are required.");
  const plan=canonicalizeGithubTaskChangePlan(input);
  if(plan.taskId!==taskId)throw Object.assign(new Error("Plan task binding mismatch."),{statusCode:409});
  const createdAt=new Date(this.now());if(!Number.isFinite(createdAt.getTime()))throw new Error("Canonical plan clock unavailable.");
  const client=await this.pool.connect();
  try{
   await client.query("BEGIN");
   const selected=await client.query("SELECT id,user_id,github_account_id,repository_id,repository_full_name FROM tasks WHERE id=$1 AND user_id=$2 FOR UPDATE",[taskId,userId]);
   const task=selected.rows?.[0];
   if(!task){const error=new Error("Task not found.");error.statusCode=404;throw error;}
   if(String(task.github_account_id)!==plan.identity.selectedAccountId||String(task.repository_id)!==plan.identity.repositoryId||task.repository_full_name.toLowerCase()!==plan.identity.repositoryFullName.toLowerCase()){
    throw Object.assign(new Error("Plan does not match the owner's selected task repository."),{statusCode:409});
   }
   const account=await client.query("SELECT id FROM github_accounts WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL FOR UPDATE",[plan.identity.selectedAccountId,userId]);
   if(account.rowCount!==1)throw Object.assign(new Error("Selected GitHub account is unavailable."),{statusCode:409});
   const inserted=await client.query(
    "INSERT INTO github_task_change_plans(id,task_id,user_id,github_account_id,repository_id,repository_full_name,base_ref,base_sha,plan_sha256,manifest_sha256,plan_payload,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12) ON CONFLICT(task_id) DO NOTHING RETURNING id,task_id,user_id,github_account_id,repository_id,repository_full_name,base_ref,base_sha,plan_sha256,manifest_sha256,plan_payload,created_at",
    [randomUUID(),taskId,userId,plan.identity.selectedAccountId,plan.identity.repositoryId,plan.identity.repositoryFullName,plan.identity.baseRef,plan.identity.baseSha,plan.planDigest,plan.manifestDigest,JSON.stringify(plan),createdAt.toISOString()]
   );
   let row=inserted.rows?.[0];
   if(!row){
    const existing=await client.query("SELECT id,task_id,user_id,github_account_id,repository_id,repository_full_name,base_ref,base_sha,plan_sha256,manifest_sha256,plan_payload,created_at FROM github_task_change_plans WHERE task_id=$1 AND user_id=$2 FOR UPDATE",[taskId,userId]);
    row=existing.rows?.[0];
    if(!row||String(row.plan_sha256).trim()!==plan.planDigest)throw Object.assign(new Error("An immutable canonical plan already exists for this task."),{statusCode:409});
   }
   const result=mapped(row);
   await client.query("COMMIT");
   return result;
  }catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}finally{client.release();}
 }
 async getForUser({userId,taskId}={}){
  if(typeof userId!=="string"||!IDENT.test(userId)||typeof taskId!=="string"||!IDENT.test(taskId))throw new TypeError("Valid owner and task identifiers are required.");
  const result=await this.pool.query("SELECT id,task_id,user_id,github_account_id,repository_id,repository_full_name,base_ref,base_sha,plan_sha256,manifest_sha256,plan_payload,created_at FROM github_task_change_plans WHERE user_id=$1 AND task_id=$2 LIMIT 1",[userId,taskId]);
  return result.rows?.[0]?mapped(result.rows[0]):null;
 }
}
