import {createHash} from "node:crypto";
const MAX_FILES=20;
const MAX_FILE_BYTES=256*1024;
const MAX_TOTAL_BYTES=1024*1024;
const CONTROL=/[\u0000-\u001f\u007f]/;
function unavailable(){return Object.freeze({status:503,body:Object.freeze({error:"github_write_executor_disabled",githubWritesEnabled:false,providerCallsEnabled:false})});}
function safeText(value,label,max){if(typeof value!=="string"||!value.trim()||value.length>max||CONTROL.test(value))throw new TypeError("Invalid "+label+".");return value;}
function validatePayload(changes,payloads){
 if(!Array.isArray(changes)||!Array.isArray(payloads)||changes.length!==payloads.length||changes.length<1||changes.length>MAX_FILES)throw new TypeError("The exact approved file payload set is required.");
 const byPath=new Map();
 for(const item of payloads){if(!item||typeof item!=="object"||Array.isArray(item))throw new TypeError("Invalid file payload.");const path=safeText(item.path,"file path",512);if(byPath.has(path))throw new TypeError("Duplicate file payload path.");if(typeof item.content!=="string")throw new TypeError("File content must be UTF-8 text.");const bytes=Buffer.byteLength(item.content,"utf8");const contentSha256=createHash("sha256").update(item.content,"utf8").digest("hex");if(bytes>MAX_FILE_BYTES)throw new TypeError("A file exceeds the per-file size limit.");byPath.set(path,{content:item.content,bytes,contentSha256});}
 let total=0;
 const files=changes.map(change=>{const payload=byPath.get(change.path);if(!payload)throw new TypeError("A payload is missing for an approved path.");total+=payload.bytes;if(total>MAX_TOTAL_BYTES)throw new TypeError("The total payload exceeds the size limit.");if(payload.contentSha256!==change.contentSha256)throw new TypeError("File content does not match the approved SHA-256 digest.");return Object.freeze({operation:change.operation,path:change.path,content:payload.content,contentSha256:payload.contentSha256,bytes:payload.bytes});});
 if(byPath.size!==files.length)throw new TypeError("Unapproved extra file payload detected.");
 return Object.freeze(files);
}
/**
 * Phase 223 is intentionally a dry-run boundary. It can verify and preview an
 * already-approved exact manifest, but cannot call a GitHub SDK, provider, worker,
 * merge, or deployment adapter. A future phase must replace this disabled executor
 * only after independent security review and explicit human authorization.
 */
export function createGithubWriteExecutor({approvalGate,enabled=false,writeAdapter=null}={}){
 if(enabled!==false)throw new Error("GitHub write execution is hard-disabled in this release.");
 if(writeAdapter!==null)throw new Error("A GitHub write adapter must not be attached while execution is disabled.");
 if(!approvalGate||typeof approvalGate.authorize!=="function")throw new TypeError("The GitHub approval gate is required.");
 async function preview({approval,request,payloads}={}){
  const result=await approvalGate.authorize({approval,request});
  if(result?.authorizedForPreflight!==true||result.githubWritesEnabled!==false||result.providerCallsEnabled!==false)throw new Error("The approval gate did not return a safe preflight-only result.");
  const files=validatePayload(result.changes,payloads);
  return Object.freeze({status:200,mode:"dry-run-only",approvalId:result.approvalId,ownerId:result.ownerId,accountId:result.accountId,repositoryId:result.repositoryId,baseRef:result.baseRef,baseSha:result.baseSha,planDigest:result.planDigest,manifestDigest:result.manifestDigest,files,operations:Object.freeze(files.map(file=>Object.freeze({operation:file.operation,path:file.path,bytes:file.bytes}))),githubWritesEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false,notice:"Preview only. The one-time approval was consumed by the security preflight. No branch, file, pull request, provider, merge, or deployment operation was performed."});
 }
 async function execute(){return unavailable();}
 return Object.freeze({preview,execute,capabilities:Object.freeze({preview:true,execute:false,githubWritesEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false})});
}
