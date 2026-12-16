import {createHash} from "node:crypto";

const SHA256=/^[a-f0-9]{64}$/i;
const COMMIT=/^[a-f0-9]{40}$/i;
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const BRANCH=/^ai-task-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REPOSITORY=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const REQUIRED_SCOPE="contents:write";
function fail(message){throw new Error("GitHub branch creation authorization rejected: "+message);}
function id(value,label){if(typeof value!=="string"||!ID.test(value))fail("invalid "+label);return value;}
function digest(value,label){if(typeof value!=="string"||!SHA256.test(value))fail("invalid "+label);return value.toLowerCase();}
function expiry(value){const parsed=Date.parse(value);if(!Number.isFinite(parsed))fail("invalid approval expiry");return parsed;}
function baseRef(value){const invalidChars=[" ","~","^",":","?","*","[","\\\\"];if(typeof value!=="string"||!value||value.length>200||value.startsWith("/")||value.endsWith("/")||value.includes("//")||value.includes("..")||value.includes("@{")||value.split("").some(char=>char.charCodeAt(0)<33||char.charCodeAt(0)===127)||invalidChars.some(char=>value.includes(char))||value.split("/").some(part=>!part||part.startsWith(".")||part.endsWith(".")||part.endsWith(".lock")))fail("invalid base ref");return value;}
function branchName(value){if(typeof value!=="string"||value.length>120||!BRANCH.test(value)||value.includes("..")||value.endsWith(".lock"))fail("invalid planned branch name");return value;}
function repoName(value){if(typeof value!=="string"||!REPOSITORY.test(value)||value.startsWith(".")||value.includes(".."))fail("invalid repository full name");return value;}

/**
 * This service consumes a branch-specific approval for preflight review only.
 * It never creates a Git ref and cannot authorize file writes, PRs, merges or deploys.
 */
export function createGithubBranchCreationAuthorization({store,now=()=>Date.now()}={}){
 if(!store||typeof store.consumeOnce!=="function")throw new TypeError("An atomic one-time branch approval store is required.");
 if(typeof now!=="function")throw new TypeError("A clock function is required.");
 async function authorize({approval,request}={}){
  if(!approval||typeof approval!=="object"||Array.isArray(approval)||!request||typeof request!=="object"||Array.isArray(request))fail("approval and request are required");
  if(approval.status!=="approved"||approval.action!=="create_branch")fail("a separately approved create-branch action is required");
  const approvalId=id(approval.id,"approval id");
  const ownerId=id(request.ownerId,"owner id");
  const accountId=id(request.selectedAccountId,"selected GitHub account id");
  const repositoryId=id(request.repositoryId,"repository id");
  const fullName=repoName(request.repositoryFullName);
  const safeBaseRef=baseRef(request.baseRef);
  if(typeof request.baseSha!=="string"||!COMMIT.test(request.baseSha))fail("invalid immutable base commit SHA");
  const baseSha=request.baseSha.toLowerCase();
  const taskId=id(request.taskId,"task id");
  const branch=branchName(request.branchName);
  const planDigest=digest(request.planDigest,"plan digest");
  const manifestDigest=digest(request.manifestDigest,"manifest digest");
  const expiresAt=expiry(approval.expiresAt);
  if(expiresAt<=now())fail("approval expired");
  const approvalOwnerId=approval.ownerId??approval.userId;
  if(approvalOwnerId!==ownerId||approval.accountId!==accountId||approval.repositoryId!==repositoryId)fail("owner, selected account or repository mismatch");
  if(approval.repositoryFullName!==fullName||approval.baseRef!==safeBaseRef||String(approval.baseSha).toLowerCase()!==baseSha)fail("repository or immutable base mismatch");
  if(approval.taskId!==taskId||approval.branchName!==branch)fail("task or exact branch name mismatch");
  if(String(approval.planDigest).toLowerCase()!==planDigest||String(approval.manifestDigest).toLowerCase()!==manifestDigest)fail("approved plan or manifest changed");
  if(!Array.isArray(approval.scopes)||approval.scopes.length!==1||approval.scopes[0]!==REQUIRED_SCOPE)fail("branch approval must contain exactly contents:write scope");
  const consumed=await store.consumeOnce({approvalId,ownerId,accountId,repositoryId,repositoryFullName:fullName,taskId,branchName:branch,baseRef:safeBaseRef,baseSha,planDigest,manifestDigest,expiresAt:new Date(expiresAt).toISOString(),consumedAt:new Date(now()).toISOString()});
  if(consumed!==true)fail("branch approval is expired, revoked, mismatched, or already consumed");
  return Object.freeze({authorizedForPreflight:true,approvalId,ownerId,accountId,repositoryId,repositoryFullName:fullName,taskId,branchName:branch,baseRef:safeBaseRef,baseSha,planDigest,manifestDigest,scopes:Object.freeze([REQUIRED_SCOPE]),mode:"branch-creation-preflight-only",githubWritesEnabled:false,branchCreationEnabled:false,fileWritesEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false,notice:"The separate branch approval was consumed for preflight review only. No Git branch or other GitHub resource was created."});
 }
 return Object.freeze({authorize});
}

function unavailable(){return Object.freeze({status:503,body:Object.freeze({error:"github_branch_creation_disabled",branchCreationEnabled:false,githubWritesEnabled:false,providerCallsEnabled:false})});}

/** Hard-off executor: preview only, no GitHub adapter can be attached. */
export function createGithubBranchCreationExecutor({authorization,enabled=false,branchAdapter=null}={}){
 if(enabled!==false)throw new Error("GitHub branch creation is hard-disabled in this release.");
 if(branchAdapter!==null)throw new Error("A live branch adapter must not be attached while creation is disabled.");
 if(!authorization||typeof authorization.authorize!=="function")throw new TypeError("Branch creation authorization is required.");
 async function preview({approval,request}={}){
  const result=await authorization.authorize({approval,request});
  if(result?.authorizedForPreflight!==true||result.branchCreationEnabled!==false||result.githubWritesEnabled!==false)throw new Error("Authorization did not return a safe branch preflight result.");
  return Object.freeze({status:200,mode:"dry-run-only",approvalId:result.approvalId,ownerId:result.ownerId,accountId:result.accountId,repositoryId:result.repositoryId,repositoryFullName:result.repositoryFullName,taskId:result.taskId,branchName:result.branchName,baseRef:result.baseRef,baseSha:result.baseSha,planDigest:result.planDigest,manifestDigest:result.manifestDigest,branchCreationEnabled:false,githubWritesEnabled:false,fileWritesEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false,notice:"Preview only. No GitHub branch, file, commit, pull request, provider, merge, or deployment operation was performed."});
 }
 async function execute(){return unavailable();}
 return Object.freeze({preview,execute,capabilities:Object.freeze({preview:true,execute:false,branchCreationEnabled:false,githubWritesEnabled:false,fileWritesEnabled:false,providerCallsEnabled:false,mergeEnabled:false,deploymentEnabled:false})});
}
