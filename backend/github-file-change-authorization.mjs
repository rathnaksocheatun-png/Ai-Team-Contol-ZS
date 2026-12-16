import {createHash} from "node:crypto";

const SHA256=/^[a-f0-9]{64}$/i,COMMIT=/^[a-f0-9]{40}$/i;
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const MAX_FILES=20,MAX_FILE_BYTES=256*1024,MAX_TOTAL_BYTES=1024*1024,MAX_PATH=240;
const RESERVED=/(^|\/)(?:\.git|\.github)(?:\/|$)|(^|\/)\.gitmodules$/i;
const ENV=/(^|\/)\.env(?:\.|$)/i;
const SCOPE="contents:write";
function fail(message){throw new Error("GitHub file-change authorization rejected: "+message);}
function validId(value,label){if(typeof value!=="string"||!ID.test(value))fail("invalid "+label);return value;}
function validDigest(value,label){if(typeof value!=="string"||!SHA256.test(value))fail("invalid "+label);return value.toLowerCase();}
function validRepo(value){if(typeof value!=="string"||!REPO.test(value)||value.startsWith(".")||value.includes(".."))fail("invalid repository identity");return value;}
function validBaseRef(value){const bad=[" ","~","^",":","?","*","[","\\"];if(typeof value!=="string"||!value||value.length>200||value.startsWith("/")||value.endsWith("/")||value.includes("//")||value.includes("..")||value.includes("@{")||value.split("").some(c=>c.charCodeAt(0)<33||c.charCodeAt(0)===127)||bad.some(c=>value.includes(c))||value.split("/").some(p=>!p||p.startsWith(".")||p.endsWith(".")||p.endsWith(".lock")))fail("invalid base ref");return value;}
function safePath(path){
 if(typeof path!=="string"||!path||path.length>MAX_PATH||path.startsWith("/")||path.endsWith("/")||path.includes("\\")||path!==path.normalize("NFC")||/[\u0000-\u001f\u007f]/.test(path))fail("invalid file path");
 const parts=path.split("/");
 if(parts.some(p=>!p||p==="."||p===".."||p.endsWith(".")||p.endsWith(" ")))fail("path traversal or ambiguous path");
 if(RESERVED.test(path)||ENV.test(path)||parts.some(p=>/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(p)))fail("protected or reserved path");
 return path;
}
function payloadBytes(content){
 if(typeof content==="string")return Buffer.from(content,"utf8");
 if(content instanceof Uint8Array)return Buffer.from(content);
 fail("file payload must be UTF-8 text or bytes");
}
function digestBytes(bytes){return createHash("sha256").update(bytes).digest("hex");}
function normalizePayloads(payloads){
 if(!Array.isArray(payloads)||payloads.length<1||payloads.length>MAX_FILES)fail("payload list is empty or exceeds file limit");
 let total=0;const seen=new Set(),folded=new Set();
 const normalized=payloads.map(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item))fail("invalid payload entry");
  if(item.operation!=="create"&&item.operation!=="update")fail("only create and update operations are allowed");
  const path=safePath(item.path),lower=path.toLowerCase();
  if(seen.has(path)||folded.has(lower))fail("duplicate or case-conflicting paths");
  seen.add(path);folded.add(lower);
  if(item.kind!==undefined&&item.kind!=="file")fail("symlinks and submodules are forbidden");
  if(item.isSymlink===true||item.isSubmodule===true||item.mode==="120000"||item.mode==="160000")fail("symlinks and submodules are forbidden");
  if(item.baseExists!==(item.operation==="update"))fail("operation does not match file existence at approved base");
  const bytes=payloadBytes(item.content);
  if(bytes.length>MAX_FILE_BYTES)fail("file exceeds per-file size limit");
  if(bytes.includes(0))fail("binary or NUL-containing payload is forbidden");
  const contentSha256=digestBytes(bytes);
  total+=bytes.length;if(total>MAX_TOTAL_BYTES)fail("total payload exceeds size limit");
  return Object.freeze({operation:item.operation,path,contentSha256,bytes:bytes.length});
 }).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return {manifest:Object.freeze(normalized),totalBytes:total};
}
function stableHash(value){return createHash("sha256").update(JSON.stringify(value),"utf8").digest("hex");}

/**
 * Exact file-change approval preflight. Requires a separate atomic, one-time
 * store and binds every approved operation to its exact content hash.
 */
export function createGithubFileChangeAuthorization({store,now=()=>Date.now()}={}){
 if(!store||typeof store.consumeOnce!=="function")throw new TypeError("An atomic one-time file approval store is required.");
 if(typeof now!=="function")throw new TypeError("A clock function is required.");
 async function authorize({approval,request,payloads}={}){
  if(!approval||typeof approval!=="object"||Array.isArray(approval)||!request||typeof request!=="object"||Array.isArray(request))fail("approval and request are required");
  if(approval.status!=="approved"||approval.action!=="write_files")fail("a separate approved write_files action is required");
  const approvalId=validId(approval.id,"approval id");
  const ownerId=validId(request.ownerId,"owner id"),accountId=validId(request.selectedAccountId,"selected account");
  const repositoryId=validId(request.repositoryId,"repository id"),repositoryFullName=validRepo(request.repositoryFullName);
  const taskId=validId(request.taskId,"task id"),baseRef=validBaseRef(request.baseRef);
  if(typeof request.baseSha!=="string"||!COMMIT.test(request.baseSha))fail("invalid immutable base commit SHA");
  const baseSha=request.baseSha.toLowerCase();
  const planDigest=validDigest(request.planDigest,"plan digest");
  const approvedManifestDigest=validDigest(request.manifestDigest,"manifest digest");
  const normalized=normalizePayloads(payloads);
  const manifestDigest=stableHash(normalized.manifest);
  if(manifestDigest!==approvedManifestDigest)fail("exact file manifest differs from approved manifest");
  const expiresAt=Date.parse(approval.expiresAt);
  if(!Number.isFinite(expiresAt)||expiresAt<=now())fail("approval expired or invalid");
  const approvalOwner=approval.ownerId??approval.userId;
  if(approvalOwner!==ownerId||approval.accountId!==accountId||approval.repositoryId!==repositoryId)fail("owner, selected account or repository mismatch");
  if(approval.repositoryFullName!==repositoryFullName||approval.taskId!==taskId||approval.baseRef!==baseRef||String(approval.baseSha).toLowerCase()!==baseSha)fail("repository, task or immutable base mismatch");
  if(String(approval.planDigest).toLowerCase()!==planDigest||String(approval.manifestDigest).toLowerCase()!==manifestDigest)fail("approved plan or manifest digest changed");
  if(!Array.isArray(approval.scopes)||approval.scopes.length!==1||approval.scopes[0]!==SCOPE)fail("approval must contain exactly contents:write scope");
  if(!Array.isArray(approval.changes)||JSON.stringify(approval.changes)!==JSON.stringify(normalized.manifest))fail("stored approved operation manifest differs from payload");
  const consumed=await store.consumeOnce({approvalId,ownerId,accountId,repositoryId,repositoryFullName,taskId,baseRef,baseSha,planDigest,manifestDigest,changes:normalized.manifest,expiresAt:new Date(expiresAt).toISOString(),consumedAt:new Date(now()).toISOString()});
  if(consumed!==true)fail("approval expired, revoked, mismatched or already consumed");
  return Object.freeze({authorizedForPreflight:true,approvalId,ownerId,accountId,repositoryId,repositoryFullName,taskId,baseRef,baseSha,planDigest,manifestDigest,changes:normalized.manifest,totalBytes:normalized.totalBytes,mode:"file-change-preflight-only",githubWritesEnabled:false,fileWritesEnabled:false,branchCreationEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false,notice:"Exact file-change approval consumed for preflight only. No repository file was written."});
 }
 return Object.freeze({authorize});
}

export function createGithubFileChangeExecutor({authorization,enabled=false,fileAdapter=null}={}){
 if(enabled!==false)throw new Error("GitHub file writes are hard-disabled in this release.");
 if(fileAdapter!==null)throw new Error("A live file-write adapter must not be attached while writes are disabled.");
 if(!authorization||typeof authorization.authorize!=="function")throw new TypeError("File-change authorization is required.");
 async function preview(args={}){
  const result=await authorization.authorize(args);
  if(result?.authorizedForPreflight!==true||result.fileWritesEnabled!==false||result.githubWritesEnabled!==false)fail("authorization did not return a safe preflight result");
  return Object.freeze({status:200,mode:"dry-run-only",approvalId:result.approvalId,ownerId:result.ownerId,accountId:result.accountId,repositoryId:result.repositoryId,repositoryFullName:result.repositoryFullName,taskId:result.taskId,baseRef:result.baseRef,baseSha:result.baseSha,planDigest:result.planDigest,manifestDigest:result.manifestDigest,changes:result.changes,totalBytes:result.totalBytes,githubWritesEnabled:false,fileWritesEnabled:false,branchCreationEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false,notice:"Preview only. No GitHub file, branch, commit, pull request, provider, merge, or deployment operation was performed."});
 }
 async function execute(){return Object.freeze({status:503,body:Object.freeze({error:"github_file_writes_disabled",githubWritesEnabled:false,fileWritesEnabled:false,providerCallsEnabled:false})});}
 return Object.freeze({preview,execute,capabilities:Object.freeze({preview:true,execute:false,githubWritesEnabled:false,fileWritesEnabled:false,branchCreationEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false})});
}
