import {createHash,randomBytes,randomUUID} from "node:crypto";

const DIGEST=/^[a-f0-9]{64}$/i;
const COMMIT=/^[a-f0-9]{40}$/i;
const IDENT=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TASK_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCOPES=Object.freeze(["contents:write","pull_requests:write"]);
const MAX_APPROVAL_TTL_MS=15*60*1000;
const MAX_CHALLENGE_TTL_MS=5*60*1000;

function valid(value,pattern){return typeof value==="string"&&pattern.test(value);}
function response(status,body){return Object.freeze({status,body:Object.freeze(body)});}
function hashToken(token){return createHash("sha256").update(token,"utf8").digest("hex");}
function safeReview(v){return Object.freeze({taskId:v.taskId,accountId:v.accountId,repositoryId:v.repositoryId,baseRef:v.baseRef,baseSha:v.baseSha,planDigest:v.planDigest,manifestDigest:v.manifestDigest,scopes:[...SCOPES],expiresAt:v.expiresAt});}
function validateReview(v,now){
 if(!valid(v.taskId,TASK_UUID)||!valid(v.accountId,IDENT)||!valid(v.repositoryId,IDENT)||typeof v.baseRef!=="string"||!v.baseRef.trim()||v.baseRef.length>255||
 !valid(v.baseSha,COMMIT)||!valid(v.planDigest,DIGEST)||!valid(v.manifestDigest,DIGEST))return null;
 const expiry=new Date(v.expiresAt);
 if(!Number.isFinite(expiry.getTime())||expiry<=now||expiry.getTime()-now.getTime()>MAX_APPROVAL_TTL_MS)return null;
 return {taskId:v.taskId,accountId:v.accountId,repositoryId:v.repositoryId,baseRef:v.baseRef,baseSha:v.baseSha.toLowerCase(),planDigest:v.planDigest.toLowerCase(),manifestDigest:v.manifestDigest.toLowerCase(),scopes:[...SCOPES],expiresAt:expiry.toISOString()};
}
async function authenticatedOwner(authenticate,request){
 try{const identity=await authenticate(request);return valid(identity?.userId,IDENT)?identity.userId:null;}catch{return null;}
}

/**
 * The injected store must persist challenges and implement confirmAndCreateApproval
 * as one database transaction: lock challenge, verify owner/hash/expiry/unused state,
 * re-check selected account ownership and revocation, create the approval from the
 * server-stored review fields, and mark the challenge consumed atomically.
 */
export function createGithubApprovalConfirmationService({store,authenticate,verifyReview,now=()=>new Date(),randomToken=()=>randomBytes(32).toString("base64url")}={}){
 if(!store||typeof store.createConfirmationChallenge!=="function"||typeof store.confirmAndCreateApproval!=="function")throw new TypeError("An atomic GitHub approval confirmation store is required.");
 if(typeof authenticate!=="function"||typeof verifyReview!=="function"||typeof now!=="function"||typeof randomToken!=="function")throw new TypeError("Authentication, server-side review verification, clock, and token adapters are required.");
 return Object.freeze({
  async prepare(request={}){
   const userId=await authenticatedOwner(authenticate,request);if(!userId)return response(401,{error:"Authentication required."});
   const current=new Date(now());if(!Number.isFinite(current.getTime()))return response(503,{error:"Approval confirmation is unavailable."});
   // Never create a challenge from browser-supplied approval metadata alone.
   // The injected verifier must resolve the authenticated owner's current,
   // server-authoritative account/repository/base/plan/manifest review.
   let verifiedReview;
   try{verifiedReview=await verifyReview({userId,submittedReview:request.body??{},request});}catch{return response(503,{error:"Approval review verification is unavailable."});}
   if(!verifiedReview)return response(409,{error:"Approval review could not be verified against the server-side plan."});
   const review=validateReview(verifiedReview,current);if(!review)return response(400,{error:"Invalid server-verified approval review."});
   const token=randomToken();if(typeof token!=="string"||token.length<32||token.length>256)return response(503,{error:"Approval confirmation is unavailable."});
   const challengeExpiresAt=new Date(Math.min(current.getTime()+MAX_CHALLENGE_TTL_MS,new Date(review.expiresAt).getTime())).toISOString();
   const challengeId=randomUUID();
   try{
    await store.createConfirmationChallenge({challengeId,userId,tokenHash:hashToken(token),review,createdAt:current.toISOString(),expiresAt:challengeExpiresAt});
    return response(201,{challenge:{id:challengeId,token,review:safeReview(review),expiresAt:challengeExpiresAt,requiresExplicitConfirmation:true}});
   }catch{return response(503,{error:"Approval confirmation is temporarily unavailable."});}
  },
  async confirm(request={}){
   const userId=await authenticatedOwner(authenticate,request);if(!userId)return response(401,{error:"Authentication required."});
   const b=request.body??{};
   if(!valid(b.challengeId,IDENT)||typeof b.token!=="string"||b.token.length<32||b.token.length>256)return response(400,{error:"Invalid confirmation request."});
   const confirmedAt=new Date(now());if(!Number.isFinite(confirmedAt.getTime()))return response(503,{error:"Approval confirmation is unavailable."});
   try{
    const approval=await store.confirmAndCreateApproval({challengeId:b.challengeId,userId,tokenHash:hashToken(b.token),confirmedAt:confirmedAt.toISOString()});
    return approval?response(201,{approval}):response(409,{error:"Approval challenge is invalid, expired, already used, or no longer authorized."});
   }catch{return response(503,{error:"Approval confirmation is temporarily unavailable."});}
  }
 });
}
