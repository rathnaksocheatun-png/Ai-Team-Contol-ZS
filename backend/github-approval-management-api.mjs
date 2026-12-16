const IDENT=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
function response(status,body){return Object.freeze({status,body:Object.freeze(body)});}
function safeApproval(a){return {id:a.id,repositoryId:a.repositoryId,baseRef:a.baseRef,baseSha:a.baseSha,planDigest:a.planDigest,manifestDigest:a.manifestDigest,scopes:[...a.scopes],status:a.status,createdAt:a.createdAt,expiresAt:a.expiresAt,consumedAt:a.consumedAt??null,revokedAt:a.revokedAt??null};}
async function ownerFrom(authenticate,request){const identity=await authenticate(request);if(!identity||typeof identity.userId!=="string"||!IDENT.test(identity.userId))return null;return identity.userId;}
export function createGithubApprovalManagementApi({store,authenticate}={}){
 if(!store||typeof store.getForUser!=="function"||typeof store.revoke!=="function")throw new TypeError("A GitHub approval read/revocation store is required.");
 if(typeof authenticate!=="function")throw new TypeError("A trusted authentication function is required.");
 async function owner(request){try{return await ownerFrom(authenticate,request);}catch{return null;}}
 return Object.freeze({
  // Direct creation bypasses the explicit, one-time confirmation ceremony.
  // Keep the legacy endpoint fail-closed; approvals are created only by the
  // dedicated confirmation service using server-stored review data.
  async create(request={}){
   const userId=await owner(request);if(!userId)return response(401,{error:"Authentication required."});
   return response(409,{error:"explicit_confirmation_required"});
  },
  async get(request={}){
   const userId=await owner(request);if(!userId)return response(401,{error:"Authentication required."});
   const id=request.params?.approvalId;if(typeof id!=="string"||!IDENT.test(id))return response(400,{error:"Invalid approval id."});
   try{const a=await store.getForUser({approvalId:id,userId});return a?response(200,{approval:safeApproval(a)}):response(404,{error:"Approval not found."});}catch{return response(503,{error:"Approval status is temporarily unavailable."});}
  },
  async revoke(request={}){
   const userId=await owner(request);if(!userId)return response(401,{error:"Authentication required."});
   const id=request.params?.approvalId;if(typeof id!=="string"||!IDENT.test(id))return response(400,{error:"Invalid approval id."});
   try{const changed=await store.revoke({approvalId:id,userId});if(!changed)return response(404,{error:"Approval not found or no longer revocable."});return response(200,{revoked:true,approvalId:id});}catch{return response(503,{error:"Approval revocation is temporarily unavailable."});}
  }
 });
}
