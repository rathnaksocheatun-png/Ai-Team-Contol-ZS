import {createHash} from "node:crypto";

const SHA256=/^[a-f0-9]{64}$/i;
const COMMIT=/^[a-f0-9]{40}$/i;
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ALLOWED_SCOPES=new Set(["contents:write","pull_requests:write"]);
const ALLOWED_OPERATIONS=new Set(["create","update"]);
const BLOCKED_PATH=/(^|\/)(?:\.git|\.github)(?:\/|$)|(^|\/)\.gitmodules$/i;
const CONTROL=/[\u0000-\u001f\u007f]/;
function fail(message){throw new Error("GitHub write approval rejected: "+message);}
function required(value,label,pattern=ID){if(typeof value!=="string"||!pattern.test(value))fail("invalid "+label);return value;}
function digest(value,label){if(typeof value!=="string"||!SHA256.test(value))fail("invalid "+label);return value.toLowerCase();}
function timestamp(value,label){const n=Date.parse(value);if(!Number.isFinite(n))fail("invalid "+label);return n;}
function normalizeChanges(changes){
 if(!Array.isArray(changes)||changes.length<1||changes.length>20)fail("change manifest is empty or exceeds the file limit");
 const normalized=changes.map(change=>{
  if(!change||typeof change!=="object"||Array.isArray(change))fail("invalid change entry");
  const operation=change.operation;
  if(!ALLOWED_OPERATIONS.has(operation))fail("operation is not permitted");
  const path=change.path;
  if(typeof path!=="string"||!path||path.length>512||path.startsWith("/")||path.includes("\\")||CONTROL.test(path)||path.split("/").some(part=>!part||part==="."||part==="..")||BLOCKED_PATH.test(path))fail("change manifest contains a protected or invalid path");
  const contentSha256=digest(change.contentSha256,"file content digest");
  return Object.freeze({operation,path,contentSha256});
 });
 const paths=new Set();
 for(const change of normalized){if(paths.has(change.path))fail("change manifest contains duplicate paths");paths.add(change.path);}
 return normalized.sort((a,b)=>a.path.localeCompare(b.path,"en"));
}
export function computeGithubChangeManifestDigest(changes){
 const normalized=normalizeChanges(changes);
 return createHash("sha256").update(JSON.stringify(normalized),"utf8").digest("hex");
}
export function createGithubWriteApprovalGate({store,now=()=>Date.now()}={}){
 if(!store||typeof store.consumeOnce!=="function")throw new TypeError("An atomic one-time GitHub approval store is required.");
 if(typeof now!=="function")throw new TypeError("A clock function is required.");
 async function authorize({approval,request}={}){
  if(!approval||typeof approval!=="object"||Array.isArray(approval)||!request||typeof request!=="object"||Array.isArray(request))fail("approval and request are required");
  if(approval.status!=="approved")fail("approval is not in approved state");
  const approvalId=required(approval.id,"approval id");
  const ownerId=required(request.ownerId,"owner id");
  const accountId=required(request.accountId,"selected account id");
  const repositoryId=required(request.repositoryId,"repository id");
  const baseRef=required(request.baseRef,"base ref");
  const baseSha=required(request.baseSha,"immutable base SHA",COMMIT).toLowerCase();
  const planDigest=digest(request.planDigest,"plan digest");
  const manifestDigest=digest(request.manifestDigest,"change manifest digest");
  const changes=normalizeChanges(request.changes);
  const computedManifestDigest=createHash("sha256").update(JSON.stringify(changes),"utf8").digest("hex");
  if(computedManifestDigest!==manifestDigest)fail("actual change manifest does not match its digest");
  const expiresAt=timestamp(approval.expiresAt,"approval expiry");
  if(expiresAt<=now())fail("approval expired");
  const approvalOwnerId=approval.ownerId??approval.userId;\n  if(approvalOwnerId!==ownerId||approval.accountId!==accountId||approval.repositoryId!==repositoryId)fail("owner, selected account, or repository mismatch");
  if(approval.baseRef!==baseRef||String(approval.baseSha).toLowerCase()!==baseSha)fail("base ref or immutable commit mismatch");
  if(String(approval.planDigest).toLowerCase()!==planDigest||String(approval.manifestDigest).toLowerCase()!==manifestDigest)fail("approved plan or file manifest changed");
  if(!Array.isArray(approval.scopes)||approval.scopes.length!==2||new Set(approval.scopes).size!==2||approval.scopes.some(scope=>!ALLOWED_SCOPES.has(scope))||!ALLOWED_SCOPES.has("contents:write")||!ALLOWED_SCOPES.has("pull_requests:write"))fail("approval scopes are not the exact permitted set");
  const consumed=await store.consumeOnce({approvalId,ownerId,accountId,repositoryId,baseRef,baseSha,planDigest,manifestDigest,expiresAt:new Date(expiresAt).toISOString(),consumedAt:new Date(now()).toISOString()});
  if(consumed!==true)fail("approval is expired, revoked, mismatched, or already consumed");
  return Object.freeze({
   authorizedForPreflight:true,
   approvalId,
   ownerId,
   accountId,
   repositoryId,
   baseRef,
   baseSha,
   planDigest,
   manifestDigest,
   changes:Object.freeze(changes),
   scopes:Object.freeze([...approval.scopes]),
   githubWritesEnabled:false,
   providerCallsEnabled:false,
   mode:"authorization-preflight-only",
   notice:"The approval was consumed for a security preflight only. No GitHub write or provider execution is enabled."
  });
 }
 return Object.freeze({authorize});
}
