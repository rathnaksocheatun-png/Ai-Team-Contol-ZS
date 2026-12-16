import {createHash} from "node:crypto";

const SHA=/^[a-f0-9]{40}$/i;
const SHA256=/^[a-f0-9]{64}$/i;
const IDENT=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_FILE_BYTES=256*1024;

function validId(value){return typeof value==="string"&&IDENT.test(value);}
function decodeRegularFile(item,path){
 if(!item||item.type!=="file"||item.path!==path||!Number.isSafeInteger(item.size)||item.size<0||item.size>MAX_FILE_BYTES||item.encoding!=="base64"||typeof item.content!=="string")return null;
 const encoded=item.content.replace(/\s/g,"");
 if(encoded!==""&&!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))return null;
 const bytes=Buffer.from(encoded,"base64");
 if(bytes.length!==item.size||bytes.length>MAX_FILE_BYTES)return null;
 return bytes;
}
function isNotFound(error){return error?.status===404||error?.statusCode===404||error?.response?.status===404;}
function sha256(bytes){return createHash("sha256").update(bytes).digest("hex");}

/**
 * Resolves a stored dry-run plan against the selected owner's live, read-only
 * GitHub installation. It never accepts browser-supplied plan fields as truth.
 */
export function createGithubTaskChangePlanVerifier({taskStore,changePlanStore,accountStore,accountApi,createInstallationClient,now=()=>new Date()}={}){
 if(!taskStore||typeof taskStore.getForUser!=="function"||!changePlanStore||typeof changePlanStore.getForUser!=="function"||
    !accountStore||typeof accountStore.getForUser!=="function"||!accountApi||typeof accountApi.listRepositories!=="function"||
    typeof createInstallationClient!=="function"||typeof now!=="function")throw new TypeError("Owner-scoped task, canonical plan, GitHub account and read-only installation adapters are required.");
 return Object.freeze({
  async verify({userId,taskId}={}){
   if(!validId(userId)||!validId(taskId))return null;
   const [task,stored]=await Promise.all([taskStore.getForUser(userId,taskId),changePlanStore.getForUser({userId,taskId})]);
   if(!task||!stored||stored.userId!==userId||stored.taskId!==taskId||stored.plan.taskId!==taskId)return null;
   const plan=stored.plan,identity=plan.identity;
   if(task.githubAccountId!==identity.selectedAccountId||task.repositoryId!==identity.repositoryId||
      task.repositoryFullName!==identity.repositoryFullName)return null;
   const account=await accountStore.getForUser(userId,identity.selectedAccountId);
   if(!account||account.revokedAt)return null;
   const listed=await accountApi.listRepositories({auth:{userId},params:{accountId:identity.selectedAccountId}});
   if(listed?.status!==200)return null;
   const repository=(listed.body?.repositories??[]).find(item=>item.id===identity.repositoryId&&item.fullName===identity.repositoryFullName);
   if(!repository)return null;
   const [owner,repo]=identity.repositoryFullName.split("/");
   const client=await createInstallationClient({userId,account});
   if(!client||typeof client.getRepositoryBranch!=="function"||typeof client.getRepositoryContent!=="function")throw new Error("Read-only GitHub source adapter is unavailable.");
   let branchResult;
   try{branchResult=await client.getRepositoryBranch({owner,repo,branch:identity.baseRef});}
   catch{throw new Error("GitHub base ref verification is unavailable.");}
   const branchData=branchResult?.data??branchResult;
   const branchSha=branchData?.commit?.sha;
   if(typeof branchSha!=="string"||!SHA.test(branchSha)||branchSha.toLowerCase()!==identity.baseSha.toLowerCase())return null;
   for(const change of plan.changes){
    let result;
    try{result=await client.getRepositoryContent({owner,repo,path:change.path,ref:identity.baseSha});}
    catch(error){
     if(change.operation==="create"&&isNotFound(error))continue;
     if(change.operation==="update"&&isNotFound(error))return null;
     throw new Error("GitHub base file verification is unavailable.");
    }
    if(result?.status===404){
     if(change.operation==="create")continue;
     return null;
    }
    const item=result?.data??result;
    if(change.operation==="create")return null;
    const bytes=decodeRegularFile(item,change.path);
    if(!bytes||!SHA256.test(change.baseContentSha256)||sha256(bytes)!==change.baseContentSha256)return null;
   }
   const current=new Date(now());
   if(!Number.isFinite(current.getTime()))throw new Error("Approval review clock is unavailable.");
   return Object.freeze({
    taskId,
    accountId:identity.selectedAccountId,
    repositoryId:identity.repositoryId,
    baseRef:identity.baseRef,
    baseSha:identity.baseSha,
    planDigest:plan.planDigest,
    manifestDigest:plan.manifestDigest,
    changes:plan.changes,
    totalFiles:plan.totalFiles,
    totalBytes:plan.totalBytes,
    expiresAt:new Date(current.getTime()+10*60*1000).toISOString()
   });
  }
 });
}
