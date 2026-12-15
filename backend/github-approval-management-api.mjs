const DIGEST=/^[a-f0-9]{64}$/i;
const COMMIT=/^[a-f0-9]{40}$/i;
const IDENT=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SCOPES=Object.freeze(["contents:write","pull_requests:write"]);
const MAX_TTL_MS=15*60*1000;
function valid(value,pattern){return typeof value==="string"&&pattern.test(value);}
function response(status,body){return Object.freeze({status,body:Object.freeze(body)});}
function safeApproval(a){return {id:a.id,repositoryId:a.repositoryId,baseRef:a.baseRef,baseSha:a.baseSha,planDigest:a.planDigest,manifestDigest:a.manifestDigest,scopes:[...a.scopes],status:a.status,createdAt:a.createdAt,expiresAt:a.expiresAt,consumedAt:a.consumedAt??null,revokedAt:a.revokedAt??null};}
async function ownerFrom(authenticate,request){const identity=await authenticate(request);if(!identity||!valid(identity.userId,IDENT))return null;return identity.userId;}
export function createGithubApprovalManagementApi({store,authenticate,now=()=>new Date()}={}){
 if(!store||typeof store.createApproval!=="function"||typeof store.getForUser!=="function"||typeof store.revoke!=="function")throw new TypeError("A GitHub approval store is required.");
 if(typeof authenticate!=="function")throw new TypeError("A trusted authentication function is required.");
 if(typeof now!=="function")throw new TypeError("A clock function is required.");
 async function owner(request){try{return await ownerFrom(authenticate,request);}catch{return null;}}
 return Object.freeze({
  async create(request={}){
   const userId=await owner(request);if(!userId)return response(401,{error:"Authentication required."});
   const b=request.body??{};
   if(!valid(b.accountId,IDENT)||!valid(b.repositoryId,IDENT)||typeof b.baseRef!=="string"||b.baseRef.length<1||b.baseRef.length>255||!valid(b.baseSha,COMMIT)||!valid(b.planDigest,DIGEST)||!valid(b.manifestDigest,DIGEST)||!Array.isArray(b.scopes)||b.scopes.length!==2||new Set(b.scopes).size!==2||SCOPES.some(s=>!b.scopes.includes(s))||b.scopes.some(s=>!SCOPES.includes(s)))return response(400,{error:"Invalid approval request."});
   const current=new Date(now());const expiry=new Date(b.expiresAt);if(!Number.isFinite(current.getTime())||!Number.isFinite(expiry.getTime())||expiry<=current||expiry.getTime()-current.getTime()>MAX_TTL_MS)return response(400,{error:"Approval expiry must be within 15 minutes."});
   try{const a=await store.createApproval({userId,accountId:b.accountId,repositoryId:b.repositoryId,baseRef:b.baseRef,baseSha:b.baseSha,planDigest:b.planDigest,manifestDigest:b.manifestDigest,scopes:[...b.scopes],expiresAt:expiry.toISOString()});return response(201,{approval:safeApproval(a)});}catch{return response(409,{error:"Approval could not be created for the selected account."});}
  },
  async get(request={}){
   const userId=await owner(request);if(!userId)return response(401,{error:"Authentication required."});
   const id=request.params?.approvalId;if(!valid(id,IDENT))return response(400,{error:"Invalid approval id."});
   try{const a=await store.getForUser({approvalId:id,userId});return a?response(200,{approval:safeApproval(a)}):response(404,{error:"Approval not found."});}catch{return response(503,{error:"Approval status is temporarily unavailable."});}
  },
  async revoke(request={}){
   const userId=await owner(request);if(!userId)return response(401,{error:"Authentication required."});
   const id=request.params?.approvalId;if(!valid(id,IDENT))return response(400,{error:"Invalid approval id."});
   try{const changed=await store.revoke({approvalId:id,userId});if(!changed)return response(404,{error:"Approval not found or no longer revocable."});return response(200,{revoked:true,approvalId:id});}catch{return response(503,{error:"Approval revocation is temporarily unavailable."});}
  }
 });
}
