import {createHash} from "node:crypto";

const COMMIT=/^[a-f0-9]{40}$/i;
const SHA256=/^[a-f0-9]{64}$/i;
const IDENTIFIER=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const REPOSITORY=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const CONTROL=/[\u0000-\u001f\u007f]/;
const RESERVED=/(^|\/)(?:\.git|\.github)(?:\/|$)|(^|\/)\.gitmodules$/i;
const ENV_FILE=/(^|\/)\.env(?:\.|$)/i;
const MAX_FILES=20;
const MAX_PATH=240;
const MAX_FILE_BYTES=256*1024;
const MAX_TOTAL_BYTES=1024*1024;

function reject(message){throw new TypeError("GitHub change plan rejected: "+message);}
function validId(value,label){if(typeof value!=="string"||!IDENTIFIER.test(value))reject("invalid "+label);return value;}
function validDigest(value,label){if(typeof value!=="string"||!SHA256.test(value))reject("invalid "+label);return value.toLowerCase();}
function validBaseRef(value){
 if(typeof value!=="string"||value.length>200||!value||value.startsWith("/")||value.endsWith("/")||value.endsWith(".")||value.includes("//")||value.includes("..")||value.includes("@{")||CONTROL.test(value)||/[ ~^:?*\[\\]/.test(value)||value.split("/").some(part=>!part||part.startsWith(".")||part.endsWith(".lock")))reject("invalid base ref");
 return value;
}
function branchSlug(taskId){return taskId.toLowerCase().replace(/[^a-z0-9-]+/g,"-").replace(/^-+|-+$/g,"").replace(/-+/g,"-");}
export function deriveGithubTaskBranchName(taskId){
 const id=validId(taskId,"task id");
 const slug=branchSlug(id);
 if(!slug)reject("task id cannot produce a safe branch name");
 const branch="ai-task-"+slug;
 if(branch.length>120||CONTROL.test(branch)||branch.includes("..")||branch.endsWith(".lock"))reject("derived branch name is unsafe");
 return branch;
}
function normalizePath(path){
 if(typeof path!=="string"||!path||path.length>MAX_PATH||path.startsWith("/")||path.endsWith("/")||path.includes("\\")||CONTROL.test(path)||path!==path.normalize("NFC"))reject("invalid or non-canonical file path");
 const parts=path.split("/");
 if(parts.some(part=>!part||part==="."||part===".."||part.endsWith(".")||part.endsWith(" ")))reject("path traversal or ambiguous path segment");
 if(RESERVED.test(path)||ENV_FILE.test(path))reject("protected repository path");
 if(parts.some(part=>/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(part)))reject("reserved platform path");
 return path;
}
function normalizeChanges(changes){
 if(!Array.isArray(changes)||changes.length<1||changes.length>MAX_FILES)reject("file list is empty or exceeds the limit");
 let total=0;
 const paths=new Set(),folded=new Set();
 const normalized=changes.map(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item))reject("invalid file change entry");
  if(item.operation!=="create"&&item.operation!=="update")reject("only create and update operations are permitted");
  const path=normalizePath(item.path);
  const lower=path.toLocaleLowerCase("en-US");
  if(paths.has(path)||folded.has(lower))reject("duplicate or case-conflicting paths");
  paths.add(path);folded.add(lower);
  if(item.kind!==undefined&&item.kind!=="file")reject("symlinks and submodules are not permitted");
  if(item.isSymlink===true||item.isSubmodule===true||item.mode==="120000"||item.mode==="160000")reject("symlinks and submodules are not permitted");
  if(item.contentEncoding!==undefined&&item.contentEncoding!=="utf-8")reject("only UTF-8 text content is permitted");
  const contentSha256=validDigest(item.contentSha256,"file content digest");
  const baseContentSha256=item.operation==="update"?validDigest(item.baseContentSha256,"base file content digest"):null;
  if(item.operation==="create"&&item.baseContentSha256!==undefined&&item.baseContentSha256!==null)reject("create cannot bind an existing base file digest");
  const bytes=item.bytes;
  if(!Number.isSafeInteger(bytes)||bytes<0||bytes>MAX_FILE_BYTES)reject("invalid or oversized file byte count");
  total+=bytes;if(total>MAX_TOTAL_BYTES)reject("total file payload exceeds the limit");
  if(item.operation==="create"&&item.baseExists!==false)reject("create must target a path confirmed absent at the immutable base");
  if(item.operation==="update"&&item.baseExists!==true)reject("update must target a regular file confirmed present at the immutable base");
  return Object.freeze({operation:item.operation,path,contentSha256,baseContentSha256,bytes});
 }).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return {changes:Object.freeze(normalized),totalBytes:total};
}
function hash(value){return createHash("sha256").update(JSON.stringify(value),"utf8").digest("hex");}

/**
 * Pure planning only. No GitHub client, filesystem, branch creation, commit,
 * pull request, provider, worker, merge, or deployment adapter is accepted.
 */
export function createGithubBranchFileChangePlanner(){
 function plan({taskId,selectedAccountId,repository,expectedRepository,baseRef,baseSha,changes,existingBranches=[]}={}){
  const safeTaskId=validId(taskId,"task id");
  const accountId=validId(selectedAccountId,"selected account id");
  if(!repository||typeof repository!=="object"||Array.isArray(repository))reject("repository identity is required");
  const repositoryAccountId=validId(repository.accountId,"repository account id");
  const repositoryId=validId(repository.repositoryId,"repository id");
  if(!expectedRepository||typeof expectedRepository!=="object"||Array.isArray(expectedRepository))reject("trusted expected repository identity is required");
  const expectedAccountId=validId(expectedRepository.accountId,"expected repository account id");
  const expectedRepositoryId=validId(expectedRepository.repositoryId,"expected repository id");
  const expectedFullName=expectedRepository.fullName;
  if(typeof expectedFullName!=="string"||!REPOSITORY.test(expectedFullName)||expectedFullName.startsWith(".")||expectedFullName.includes(".."))reject("invalid expected full repository identity");
  if(repositoryAccountId!==accountId||expectedAccountId!==accountId)reject("selected GitHub account does not match the trusted repository selection");
  if(typeof repository.fullName!=="string"||!REPOSITORY.test(repository.fullName)||repository.fullName.startsWith(".")||repository.fullName.includes(".."))reject("invalid full repository identity");
  if(repositoryId!==expectedRepositoryId||repository.fullName.toLowerCase()!==expectedFullName.toLowerCase())reject("repository does not match the trusted selected repository identity");
  const safeBaseRef=validBaseRef(baseRef);
  if(typeof baseSha!=="string"||!COMMIT.test(baseSha))reject("invalid immutable base commit SHA");
  const normalized=normalizeChanges(changes);
  const branchName=deriveGithubTaskBranchName(safeTaskId);
  if(!Array.isArray(existingBranches)||existingBranches.some(name=>typeof name!=="string"))reject("invalid existing branch list");
  if(existingBranches.some(name=>name.toLowerCase()===branchName.toLowerCase()))reject("derived branch already exists; a new task identifier is required");
  const identity=Object.freeze({selectedAccountId:accountId,repositoryId,repositoryFullName:repository.fullName,baseRef:safeBaseRef,baseSha:baseSha.toLowerCase()});
  const manifestDigest=hash(normalized.changes);
  const planPayload={version:1,taskId:safeTaskId,identity,branchName,changes:normalized.changes,manifestDigest,totalBytes:normalized.totalBytes};
  const planDigest=hash(planPayload);
  return Object.freeze({
   version:1,mode:"dry-run-only",taskId:safeTaskId,identity,branchName,
   changes:normalized.changes,totalFiles:normalized.changes.length,totalBytes:normalized.totalBytes,
   manifestDigest,planDigest,githubWritesEnabled:false,providerCallsEnabled:false,
   workersEnabled:false,mergeEnabled:false,deploymentEnabled:false,
   notice:"Planning only. No branch, file, commit, pull request, provider, worker, merge, or deployment operation was performed."
  });
 }
 return Object.freeze({plan,capabilities:Object.freeze({planning:true,githubWritesEnabled:false,providerCallsEnabled:false,workersEnabled:false,mergeEnabled:false,deploymentEnabled:false})});
}
