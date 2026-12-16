import {createHash} from "node:crypto";
const SHA=/^[a-f0-9]{40}$/i,DIGEST=/^[a-f0-9]{64}$/i,ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SCOPE="pull_requests:write";
function reject(m){throw new Error("GitHub merge authorization rejected: "+m);}
function validId(v,n){if(typeof v!=="string"||!ID.test(v))reject("invalid "+n);return v;}
function validSha(v,n){if(typeof v!=="string"||!SHA.test(v))reject("invalid "+n);return v.toLowerCase();}
function validDigest(v,n){if(typeof v!=="string"||!DIGEST.test(v))reject("invalid "+n);return v.toLowerCase();}
function hash(v){return createHash("sha256").update(v,"utf8").digest("hex");}
export function createGithubMergeAuthorization({store,now=()=>Date.now()}={}){
 if(!store||typeof store.consumeOnce!=="function")throw new TypeError("Atomic one-time merge approval store required.");
 async function authorize({approval,request}={}){
  if(!approval||!request)reject("approval and request required");
  if(approval.status!=="approved"||approval.action!=="merge_pull_request")reject("separate human merge approval required");
  const approvalId=validId(approval.id,"approval id"),ownerId=validId(request.ownerId,"owner"),accountId=validId(request.selectedAccountId,"selected account"),repositoryId=validId(request.repositoryId,"repository id"),taskId=validId(request.taskId,"task id");
  const pullRequestNumber=request.pullRequestNumber;
  if(!Number.isSafeInteger(pullRequestNumber)||pullRequestNumber<1)reject("invalid pull request number");
  const headSha=validSha(request.headSha,"head SHA"),baseSha=validSha(request.baseSha,"base SHA"),mergeCommitSha=validSha(request.mergeCommitSha,"merge commit SHA");
  const titleDigest=validDigest(request.titleDigest,"title digest"),bodyDigest=validDigest(request.bodyDigest,"body digest"),planDigest=validDigest(request.planDigest,"plan digest"),manifestDigest=validDigest(request.manifestDigest,"manifest digest");
  if(request.state!=="open"||request.draft!==false)reject("only an open, non-draft PR can be considered for merge");
  if(request.mergeable!==true||request.requiredChecksPassed!==true||request.reviewsApproved!==true)reject("mergeability, required checks and required reviews must be verified by trusted server evidence");
  if(request.targetBaseBranch!==request.expectedBaseBranch||typeof request.expectedBaseBranch!=="string"||!request.expectedBaseBranch)reject("target base branch mismatch");
  const expiresAt=Date.parse(approval.expiresAt);
  if(!Number.isFinite(expiresAt)||expiresAt<=now())reject("approval expired");
  const pairs=[["ownerId",ownerId],["accountId",accountId],["repositoryId",repositoryId],["taskId",taskId],["pullRequestNumber",pullRequestNumber],["headSha",headSha],["baseSha",baseSha],["mergeCommitSha",mergeCommitSha],["titleDigest",titleDigest],["bodyDigest",bodyDigest],["planDigest",planDigest],["manifestDigest",manifestDigest],["expectedBaseBranch",request.expectedBaseBranch]];
  for(const [k,v] of pairs){const actual=approval[k];if((typeof v==="string"?String(actual).toLowerCase()!==v:String(actual)!==String(v)))reject(k+" mismatch");}
  if(!Array.isArray(approval.scopes)||approval.scopes.length!==1||approval.scopes[0]!==SCOPE)reject("exact pull_requests:write scope required");
  const consumed=await store.consumeOnce({approvalId,ownerId,accountId,repositoryId,taskId,pullRequestNumber,headSha,baseSha,mergeCommitSha,titleDigest,bodyDigest,planDigest,manifestDigest,expectedBaseBranch:request.expectedBaseBranch,expiresAt:new Date(expiresAt).toISOString(),consumedAt:new Date(now()).toISOString(),scopes:[SCOPE]});
  if(consumed!==true)reject("approval revoked, mismatched, expired or already consumed");
  return Object.freeze({authorizedForPreflight:true,approvalId,ownerId,accountId,repositoryId,taskId,pullRequestNumber,headSha,baseSha,mergeCommitSha,expectedBaseBranch:request.expectedBaseBranch,mode:"merge-preflight-only",mergeEnabled:false,githubWritesEnabled:false,deploymentEnabled:false,providerCallsEnabled:false,notice:"Human merge approval was consumed for preview only. No merge was performed."});
 }
 return Object.freeze({authorize});
}
export function createGithubMergeExecutor({authorization,enabled=false,mergeAdapter=null}={}){
 if(enabled!==false)throw new Error("GitHub merge execution is hard-disabled.");
 if(mergeAdapter!==null)throw new Error("Live merge adapter cannot be attached while disabled.");
 if(!authorization||typeof authorization.authorize!=="function")throw new TypeError("Merge authorization required.");
 async function preview(args={}){const r=await authorization.authorize(args);if(r?.authorizedForPreflight!==true||r.mergeEnabled!==false||r.githubWritesEnabled!==false)reject("unsafe merge preview");return Object.freeze({...r,status:200,mode:"dry-run-only",mergeEnabled:false,githubWritesEnabled:false,deploymentEnabled:false,providerCallsEnabled:false});}
 async function execute(){return Object.freeze({status:503,body:Object.freeze({error:"github_merge_disabled",mergeEnabled:false,githubWritesEnabled:false,deploymentEnabled:false})});}
 return Object.freeze({preview,execute,capabilities:Object.freeze({preview:true,execute:false,mergeEnabled:false,githubWritesEnabled:false,deploymentEnabled:false,providerCallsEnabled:false})});
}
