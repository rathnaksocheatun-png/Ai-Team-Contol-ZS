import {createHash} from "node:crypto";

const SHA256=/^[a-f0-9]{64}$/i,COMMIT=/^[a-f0-9]{40}$/i;
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH=/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const SCOPE="contents:write",MAX_FILES=20;
function fail(message){throw new Error("GitHub commit authorization rejected: "+message);}
function id(value,label){if(typeof value!=="string"||!ID.test(value))fail("invalid "+label);return value;}
function digest(value,label){if(typeof value!=="string"||!SHA256.test(value))fail("invalid "+label);return value.toLowerCase();}
function commitSha(value,label){if(typeof value!=="string"||!COMMIT.test(value))fail("invalid "+label);return value.toLowerCase();}
function repository(value){if(typeof value!=="string"||!REPO.test(value)||value.startsWith(".")||value.includes(".."))fail("invalid repository identity");return value;}
function branch(value){if(typeof value!=="string"||!BRANCH.test(value)||value.startsWith("/")||value.endsWith("/")||value.includes("//")||value.includes("..")||value.includes("@{")||value.split("/").some(p=>!p||p.startsWith(".")||p.endsWith(".")||p.endsWith(".lock"))||/[ ~^:?*\[\\\u0000-\u0020\u007f]/.test(value))fail("invalid branch ref");return value;}
function hash(value){return createHash("sha256").update(value,"utf8").digest("hex");}
function normalizeChanges(changes){
 if(!Array.isArray(changes)||changes.length<1||changes.length>MAX_FILES)fail("exact approved change list is required");
 const seen=new Set();
 const normalized=changes.map(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item))fail("invalid tree entry");
  if(item.operation!=="create"&&item.operation!=="update")fail("commit may include only approved create/update file operations");
  if(typeof item.path!=="string"||!item.path||item.path.length>240||item.path.startsWith("/")||item.path.endsWith("/")||item.path.includes("\\")||item.path!==item.path.normalize("NFC")||/[\u0000-\u001f\u007f]/.test(item.path)||item.path.split("/").some(p=>!p||p==="."||p===".."||p.endsWith(".")||p.endsWith(" ")))fail("invalid tree path");
  if(/(^|\/)(?:\.git|\.github)(?:\/|$)|(^|\/)\.gitmodules$/i.test(item.path)||/(^|\/)\.env(?:\.|$)/i.test(item.path))fail("protected tree path");
  if(seen.has(item.path))fail("duplicate tree path");seen.add(item.path);
  if(item.mode!=="100644"&&item.mode!=="100755")fail("only regular file modes are permitted");
  if(item.type!=="blob")fail("tree entries must be blobs");
  const contentSha256=digest(item.contentSha256,"content digest");
  return Object.freeze({operation:item.operation,path:item.path,mode:item.mode,type:"blob",contentSha256});
 }).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return Object.freeze(normalized);
}

/**
 * Separate one-time commit approval. This authorizes a preflight review only;
 * it cannot create a Git commit or authorize a merge or deployment.
 */
export function createGithubCommitAuthorization({store,now=()=>Date.now()}={}){
 if(!store||typeof store.consumeOnce!=="function")throw new TypeError("An atomic one-time commit approval store is required.");
 if(typeof now!=="function")throw new TypeError("A clock function is required.");
 async function authorize({approval,request,changes,commitMessage}={}){
  if(!approval||typeof approval!=="object"||Array.isArray(approval)||!request||typeof request!=="object"||Array.isArray(request))fail("approval and request are required");
  if(approval.status!=="approved"||approval.action!=="create_commit")fail("a separately approved create_commit action is required");
  const approvalId=id(approval.id,"approval id"),ownerId=id(request.ownerId,"owner id"),accountId=id(request.selectedAccountId,"selected account");
  const repositoryId=id(request.repositoryId,"repository id"),repositoryFullName=repository(request.repositoryFullName),taskId=id(request.taskId,"task id");
  const branchName=branch(request.branchName),baseSha=commitSha(request.baseSha,"base commit SHA"),parentSha=commitSha(request.parentSha,"commit parent SHA");
  if(parentSha!==baseSha)fail("commit parent must equal the immutable approved base SHA");
  const planDigest=digest(request.planDigest,"plan digest"),manifestDigest=digest(request.manifestDigest,"manifest digest");
  const tree=normalizeChanges(changes),treeDigest=hash(JSON.stringify(tree));
  if(treeDigest!==digest(request.treeDigest,"tree digest"))fail("exact commit tree differs from approved tree digest");
  if(typeof commitMessage!=="string"||!commitMessage.trim()||commitMessage.length>256||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(commitMessage))fail("invalid commit message");
  const commitMessageDigest=hash(commitMessage);
  const expiresAt=Date.parse(approval.expiresAt);
  if(!Number.isFinite(expiresAt)||expiresAt<=now())fail("approval expired or invalid");
  const approvalOwner=approval.ownerId??approval.userId;
  if(approvalOwner!==ownerId||approval.accountId!==accountId||approval.repositoryId!==repositoryId)fail("owner, selected account or repository mismatch");
  if(approval.repositoryFullName!==repositoryFullName||approval.taskId!==taskId||approval.branchName!==branchName)fail("repository, task or branch mismatch");
  if(String(approval.baseSha).toLowerCase()!==baseSha||String(approval.parentSha).toLowerCase()!==parentSha)fail("base or parent commit mismatch");
  if(String(approval.planDigest).toLowerCase()!==planDigest||String(approval.manifestDigest).toLowerCase()!==manifestDigest||String(approval.treeDigest).toLowerCase()!==treeDigest||String(approval.commitMessageDigest).toLowerCase()!==commitMessageDigest)fail("approved plan, manifest, tree or commit message changed");
  if(!Array.isArray(approval.scopes)||approval.scopes.length!==1||approval.scopes[0]!==SCOPE)fail("commit approval must contain exactly contents:write scope");
  if(!Array.isArray(approval.changes)||JSON.stringify(approval.changes)!==JSON.stringify(tree))fail("stored approved tree differs from requested tree");
  const consumed=await store.consumeOnce({approvalId,ownerId,accountId,repositoryId,repositoryFullName,taskId,branchName,baseSha,parentSha,planDigest,manifestDigest,treeDigest,commitMessageDigest,changes:tree,expiresAt:new Date(expiresAt).toISOString(),consumedAt:new Date(now()).toISOString()});
  if(consumed!==true)fail("commit approval is expired, revoked, mismatched or already consumed");
  return Object.freeze({authorizedForPreflight:true,approvalId,ownerId,accountId,repositoryId,repositoryFullName,taskId,branchName,baseSha,parentSha,planDigest,manifestDigest,treeDigest,commitMessageDigest,changes:tree,commitMessage,mode:"commit-preflight-only",githubWritesEnabled:false,commitCreationEnabled:false,fileWritesEnabled:false,branchCreationEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false,notice:"The separate commit approval was consumed for preflight review only. No Git commit was created."});
 }
 return Object.freeze({authorize});
}

export function createGithubCommitExecutor({authorization,enabled=false,commitAdapter=null}={}){
 if(enabled!==false)throw new Error("GitHub commit creation is hard-disabled in this release.");
 if(commitAdapter!==null)throw new Error("A live commit adapter must not be attached while commit creation is disabled.");
 if(!authorization||typeof authorization.authorize!=="function")throw new TypeError("Commit authorization is required.");
 async function preview(args={}){
  const result=await authorization.authorize(args);
  if(result?.authorizedForPreflight!==true||result.commitCreationEnabled!==false||result.githubWritesEnabled!==false)fail("authorization did not return a safe commit preflight result");
  return Object.freeze({status:200,mode:"dry-run-only",approvalId:result.approvalId,ownerId:result.ownerId,accountId:result.accountId,repositoryId:result.repositoryId,repositoryFullName:result.repositoryFullName,taskId:result.taskId,branchName:result.branchName,baseSha:result.baseSha,parentSha:result.parentSha,planDigest:result.planDigest,manifestDigest:result.manifestDigest,treeDigest:result.treeDigest,commitMessageDigest:result.commitMessageDigest,changes:result.changes,commitMessage:result.commitMessage,githubWritesEnabled:false,commitCreationEnabled:false,fileWritesEnabled:false,branchCreationEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false,notice:"Preview only. No Git commit, GitHub write, branch, file, pull request, provider, merge, or deployment operation was performed."});
 }
 async function execute(){return Object.freeze({status:503,body:Object.freeze({error:"github_commit_creation_disabled",githubWritesEnabled:false,commitCreationEnabled:false,providerCallsEnabled:false})});}
 return Object.freeze({preview,execute,capabilities:Object.freeze({preview:true,execute:false,githubWritesEnabled:false,commitCreationEnabled:false,fileWritesEnabled:false,branchCreationEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false})});
}
