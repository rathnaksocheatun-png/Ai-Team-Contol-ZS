import {createHash} from "node:crypto";

const SHA256=/^[a-f0-9]{64}$/i,COMMIT=/^[a-f0-9]{40}$/i;
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SCOPE="pull_requests:write";
function fail(message){throw new Error("GitHub pull-request authorization rejected: "+message);}
function id(value,label){if(typeof value!=="string"||!ID.test(value))fail("invalid "+label);return value;}
function digest(value,label){if(typeof value!=="string"||!SHA256.test(value))fail("invalid "+label);return value.toLowerCase();}
function sha(value,label){if(typeof value!=="string"||!COMMIT.test(value))fail("invalid "+label);return value.toLowerCase();}
function repo(value){if(typeof value!=="string"||!REPO.test(value)||value.startsWith(".")||value.includes(".."))fail("invalid repository identity");return value;}
function ref(value,label){
 if(typeof value!=="string"||!value||value.length>240||value.startsWith("/")||value.endsWith("/")||value.includes("//")||value.includes("..")||value.includes("@{")||/[ ~^:?*\[\\\u0000-\u0020\u007f]/.test(value)||value.split("/").some(p=>!p||p.startsWith(".")||p.endsWith(".")||p.endsWith(".lock")))fail("invalid "+label);
 return value;
}
function hash(value){return createHash("sha256").update(value,"utf8").digest("hex");}
function textField(value,label,max){
 if(typeof value!=="string"||!value.trim()||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))fail("invalid "+label);
 return value;
}

/**
 * Separate, one-time human approval for opening a draft PR.
 * Authorization produces a preview receipt only; no PR API is called.
 */
export function createGithubPullRequestAuthorization({store,now=()=>Date.now()}={}){
 if(!store||typeof store.consumeOnce!=="function")throw new TypeError("An atomic one-time pull-request approval store is required.");
 if(typeof now!=="function")throw new TypeError("A clock function is required.");
 async function authorize({approval,request}={}){
  if(!approval||typeof approval!=="object"||Array.isArray(approval)||!request||typeof request!=="object"||Array.isArray(request))fail("approval and request are required");
  if(approval.status!=="approved"||approval.action!=="create_pull_request")fail("a separate approved create_pull_request action is required");
  const approvalId=id(approval.id,"approval id"),ownerId=id(request.ownerId,"owner id"),accountId=id(request.selectedAccountId,"selected account");
  const repositoryId=id(request.repositoryId,"repository id"),repositoryFullName=repo(request.repositoryFullName),taskId=id(request.taskId,"task id");
  const headBranch=ref(request.headBranch,"head branch"),baseBranch=ref(request.baseBranch,"base branch");
  if(headBranch===baseBranch)fail("head and base branches must differ");
  const headSha=sha(request.headSha,"immutable head SHA"),baseSha=sha(request.baseSha,"immutable base SHA");
  const title=textField(request.title,"pull-request title",200),body=textField(request.body,"pull-request body",12000);
  if(request.draft!==true)fail("pull requests must be created as drafts");
  if(request.maintainerCanModify!==false)fail("maintainer write access must remain disabled");
  const titleDigest=hash(title),bodyDigest=hash(body);
  const planDigest=digest(request.planDigest,"plan digest"),manifestDigest=digest(request.manifestDigest,"manifest digest");
  const expiresAt=Date.parse(approval.expiresAt);
  if(!Number.isFinite(expiresAt)||expiresAt<=now())fail("approval expired or invalid");
  const approvalOwner=approval.ownerId??approval.userId;
  if(approvalOwner!==ownerId||approval.accountId!==accountId||approval.repositoryId!==repositoryId)fail("owner, selected account or repository mismatch");
  if(approval.repositoryFullName!==repositoryFullName||approval.taskId!==taskId)fail("repository or task mismatch");
  if(approval.headBranch!==headBranch||approval.baseBranch!==baseBranch||String(approval.headSha).toLowerCase()!==headSha||String(approval.baseSha).toLowerCase()!==baseSha)fail("head or base ref/SHA changed");
  if(String(approval.planDigest).toLowerCase()!==planDigest||String(approval.manifestDigest).toLowerCase()!==manifestDigest)fail("approved plan or manifest changed");
  if(String(approval.titleDigest).toLowerCase()!==titleDigest||String(approval.bodyDigest).toLowerCase()!==bodyDigest)fail("approved PR title or body changed");
  if(approval.draft!==true||approval.maintainerCanModify!==false)fail("stored PR safety options differ");
  if(!Array.isArray(approval.scopes)||approval.scopes.length!==1||approval.scopes[0]!==SCOPE)fail("approval must contain exactly pull_requests:write scope");
  const consumed=await store.consumeOnce({approvalId,ownerId,accountId,repositoryId,repositoryFullName,taskId,headBranch,baseBranch,headSha,baseSha,planDigest,manifestDigest,titleDigest,bodyDigest,draft:true,maintainerCanModify:false,scopes:[SCOPE],expiresAt:new Date(expiresAt).toISOString(),consumedAt:new Date(now()).toISOString()});
  if(consumed!==true)fail("approval is expired, revoked, mismatched or already consumed");
  return Object.freeze({authorizedForPreflight:true,approvalId,ownerId,accountId,repositoryId,repositoryFullName,taskId,headBranch,baseBranch,headSha,baseSha,planDigest,manifestDigest,title,body,titleDigest,bodyDigest,draft:true,maintainerCanModify:false,mode:"pull-request-preflight-only",githubWritesEnabled:false,pullRequestCreationEnabled:false,mergeEnabled:false,deploymentEnabled:false,providerCallsEnabled:false,notice:"The separate pull-request approval was consumed for preview only. No pull request was opened."});
 }
 return Object.freeze({authorize});
}

export function createGithubPullRequestExecutor({authorization,enabled=false,pullRequestAdapter=null}={}){
 if(enabled!==false)throw new Error("GitHub pull-request creation is hard-disabled in this release.");
 if(pullRequestAdapter!==null)throw new Error("A live pull-request adapter must not be attached while creation is disabled.");
 if(!authorization||typeof authorization.authorize!=="function")throw new TypeError("Pull-request authorization is required.");
 async function preview(args={}){
  const result=await authorization.authorize(args);
  if(result?.authorizedForPreflight!==true||result.pullRequestCreationEnabled!==false||result.githubWritesEnabled!==false||result.draft!==true||result.maintainerCanModify!==false)fail("authorization did not return a safe draft PR preview");
  return Object.freeze({status:200,mode:"dry-run-only",approvalId:result.approvalId,ownerId:result.ownerId,accountId:result.accountId,repositoryId:result.repositoryId,repositoryFullName:result.repositoryFullName,taskId:result.taskId,headBranch:result.headBranch,baseBranch:result.baseBranch,headSha:result.headSha,baseSha:result.baseSha,planDigest:result.planDigest,manifestDigest:result.manifestDigest,title:result.title,body:result.body,draft:true,maintainerCanModify:false,githubWritesEnabled:false,pullRequestCreationEnabled:false,mergeEnabled:false,deploymentEnabled:false,providerCallsEnabled:false,notice:"Preview only. No GitHub pull request, merge, deployment, provider, or repository write operation was performed."});
 }
 async function execute(){return Object.freeze({status:503,body:Object.freeze({error:"github_pull_request_creation_disabled",githubWritesEnabled:false,pullRequestCreationEnabled:false,mergeEnabled:false,deploymentEnabled:false})});}
 return Object.freeze({preview,execute,capabilities:Object.freeze({preview:true,execute:false,githubWritesEnabled:false,pullRequestCreationEnabled:false,mergeEnabled:false,deploymentEnabled:false,providerCallsEnabled:false})});
}
