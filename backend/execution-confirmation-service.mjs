import {randomBytes,createHash} from "node:crypto";
const sha=value=>createHash("sha256").update(value,"utf8").digest("hex");
const iso=value=>{const n=new Date(value).getTime();if(!Number.isFinite(n))throw new TypeError("A valid timestamp is required.");return new Date(n).toISOString();};
function required(value,label,max=128){if(typeof value!=="string"||!value.trim()||value.length>max)throw new TypeError(label+" is invalid.");return value.trim();}
export function createExecutionConfirmationService({store,now=()=>Date.now(),challengeTtlMs=5*60*1000}={}){
 if(!store||typeof store.create!=="function"||typeof store.consume!=="function")throw new TypeError("A confirmation store is required.");
 if(!Number.isInteger(challengeTtlMs)||challengeTtlMs<30000||challengeTtlMs>300000)throw new RangeError("Challenge lifetime must be 30 to 300 seconds.");
 async function issue({userId,run}){
  userId=required(userId,"userId");if(!run||run.userId!==userId||run.status!=="awaiting_execution_confirmation")throw new Error("Run is not available for confirmation.");
  if(typeof run.planDigest!=="string"||!/^[a-f0-9]{64}$/i.test(run.planDigest))throw new TypeError("Plan digest is invalid.");
  const token=randomBytes(32).toString("base64url"),createdAt=now(),expiresAt=Math.min(createdAt+challengeTtlMs,Date.parse(run.expiresAt));
  if(!Number.isFinite(expiresAt)||expiresAt<=createdAt)throw new Error("Run has expired.");
  const assignmentDigest=sha(JSON.stringify(run.assignments));
  await store.create({tokenHash:sha(token),userId,runId:required(run.id,"runId"),planDigest:run.planDigest,assignmentDigest,createdAt:new Date(createdAt).toISOString(),expiresAt:new Date(expiresAt).toISOString()});
  return Object.freeze({challenge:token,expiresAt:new Date(expiresAt).toISOString(),policy:Object.freeze({providerCallsEnabled:false,githubWritesEnabled:false,mode:"confirmation_only"})});
 }
 async function confirm({userId,runId,challenge,planDigest,assignments,acknowledgedNoProviderCalls,acknowledgedNoGithubWrites}){
  userId=required(userId,"userId");runId=required(runId,"runId");if(typeof challenge!=="string"||challenge.length<32||challenge.length>128)throw new TypeError("Challenge is invalid.");
  if(acknowledgedNoProviderCalls!==true||acknowledgedNoGithubWrites!==true)throw new Error("Both safety acknowledgements are required.");
  if(typeof planDigest!=="string"||!/^[a-f0-9]{64}$/i.test(planDigest))throw new TypeError("Plan digest is invalid.");
  const consumed=await store.consume({tokenHash:sha(challenge),userId,runId,planDigest,assignmentDigest:sha(JSON.stringify(assignments)),now:new Date(now()).toISOString()});
  if(!consumed)throw new Error("Confirmation challenge is invalid, expired, already used, or does not match this run.");
  return Object.freeze({confirmed:true,runId,confirmedAt:iso(consumed.confirmedAt??new Date(now()).toISOString()),policy:Object.freeze({providerCallsEnabled:false,githubWritesEnabled:false,mode:"confirmation_only"}),notice:"Confirmation recorded. This does not start AI providers, create charges, or write to GitHub."});
 }
 return Object.freeze({issue,confirm});
}
