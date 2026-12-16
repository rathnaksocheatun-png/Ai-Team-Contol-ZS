import {createHash} from "node:crypto";
const SHA=/^[a-f0-9]{40}$/i,DIGEST=/^[a-f0-9]{64}$/i,ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ENV=/^[a-z][a-z0-9-]{1,31}$/;
function reject(m){throw new Error("Deployment authorization rejected: "+m);}
function id(v,n){if(typeof v!=="string"||!ID.test(v))reject("invalid "+n);return v;}
function sha(v,n){if(typeof v!=="string"||!SHA.test(v))reject("invalid "+n);return v.toLowerCase();}
function digest(v,n){if(typeof v!=="string"||!DIGEST.test(v))reject("invalid "+n);return v.toLowerCase();}
function hash(v){return createHash("sha256").update(v,"utf8").digest("hex");}
export function createDeploymentAuthorization({store,now=()=>Date.now()}={}){
 if(!store||typeof store.consumeOnce!=="function")throw new TypeError("Atomic one-time deployment approval store required.");
 async function authorize({approval,request}={}){
  if(!approval||!request)reject("approval and request required");
  if(approval.status!=="approved"||approval.action!=="deploy")reject("separate human deploy approval required");
  const approvalId=id(approval.id,"approval id"),ownerId=id(request.ownerId,"owner"),accountId=id(request.selectedAccountId,"selected account"),repositoryId=id(request.repositoryId,"repository id"),taskId=id(request.taskId,"task id"),workflowRunId=id(String(request.workflowRunId),"workflow run id");
  const sourceCommitSha=sha(request.sourceCommitSha,"source commit SHA"),artifactDigest=digest(request.artifactDigest,"artifact digest"),configurationDigest=digest(request.configurationDigest,"configuration digest"),environment=request.environment;
  if(typeof environment!=="string"||!ENV.test(environment))reject("invalid deployment environment");
  if(request.workflowConclusion!=="success"||request.artifactVerified!==true||request.securityChecksPassed!==true)reject("trusted successful workflow, artifact and security verification required");
  if(request.environmentProtected!==true||request.requiredApprovalsSatisfied!==true)reject("protected environment approvals are required");
  if(request.branch!=="main"&&request.environment==="production")reject("production deploys must originate from main");
  const expiresAt=Date.parse(approval.expiresAt);
  if(!Number.isFinite(expiresAt)||expiresAt<=now())reject("approval expired");
  const pairs=[["ownerId",ownerId],["accountId",accountId],["repositoryId",repositoryId],["taskId",taskId],["workflowRunId",workflowRunId],["sourceCommitSha",sourceCommitSha],["artifactDigest",artifactDigest],["configurationDigest",configurationDigest],["environment",environment],["branch",request.branch]];
  for(const [k,v] of pairs){if(String(approval[k]).toLowerCase()!==String(v).toLowerCase())reject(k+" mismatch");}
  if(!Array.isArray(approval.scopes)||approval.scopes.length!==1||approval.scopes[0]!=="deploy:"+environment)reject("exact environment deployment scope required");
  const consumed=await store.consumeOnce({approvalId,ownerId,accountId,repositoryId,taskId,workflowRunId,sourceCommitSha,artifactDigest,configurationDigest,environment,branch:request.branch,expiresAt:new Date(expiresAt).toISOString(),consumedAt:new Date(now()).toISOString(),scopes:["deploy:"+environment]});
  if(consumed!==true)reject("approval revoked, expired, mismatched or already consumed");
  return Object.freeze({authorizedForPreflight:true,approvalId,ownerId,accountId,repositoryId,taskId,workflowRunId,sourceCommitSha,artifactDigest,configurationDigest,environment,branch:request.branch,mode:"deployment-preflight-only",deploymentEnabled:false,githubWritesEnabled:false,mergeEnabled:false,providerCallsEnabled:false,notice:"Deployment approval consumed for preview only. No deployment was performed."});
 }
 return Object.freeze({authorize});
}
export function createDeploymentExecutor({authorization,enabled=false,deploymentAdapter=null}={}){
 if(enabled!==false)throw new Error("Deployment execution is hard-disabled.");
 if(deploymentAdapter!==null)throw new Error("Live deployment adapter cannot be attached while disabled.");
 if(!authorization||typeof authorization.authorize!=="function")throw new TypeError("Deployment authorization required.");
 async function preview(args={}){const r=await authorization.authorize(args);if(r?.authorizedForPreflight!==true||r.deploymentEnabled!==false||r.githubWritesEnabled!==false)return reject("unsafe deployment preview");return Object.freeze({...r,status:200,mode:"dry-run-only",deploymentEnabled:false,githubWritesEnabled:false,mergeEnabled:false,providerCallsEnabled:false});}
 async function execute(){return Object.freeze({status:503,body:Object.freeze({error:"deployment_execution_disabled",deploymentEnabled:false,githubWritesEnabled:false,mergeEnabled:false})});}
 return Object.freeze({preview,execute,capabilities:Object.freeze({preview:true,execute:false,deploymentEnabled:false,githubWritesEnabled:false,mergeEnabled:false,providerCallsEnabled:false})});
}
