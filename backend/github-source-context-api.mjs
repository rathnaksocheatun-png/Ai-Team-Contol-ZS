import { buildApprovedRepositorySourceContext, SOURCE_CONTEXT_LIMITS, validateRepositorySourceSelection } from "./approved-repository-source-context.mjs";
const SHA=/^[a-f0-9]{40,64}$/i;
function reject(status,code){return{status,body:{error:code}};}
function decodeGitHubFile(item){
 if(!item||item.type!=="file")throw Object.assign(Error("Only regular GitHub files can be read."),{code:"source_file_not_regular"});
 if(!Number.isSafeInteger(item.size)||item.size<1||item.size>SOURCE_CONTEXT_LIMITS.maxFileBytes)throw Object.assign(Error("Source file size is outside the allowed limit."),{code:"source_file_size_rejected"});
 if(item.encoding!=="base64"||typeof item.content!=="string")throw Object.assign(Error("GitHub did not return a bounded base64 file payload."),{code:"source_file_encoding_rejected"});
 const encoded=item.content.replace(/\s/g,"");
 if(!encoded||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))throw Object.assign(Error("GitHub file encoding is invalid."),{code:"source_file_encoding_rejected"});
 const bytes=Buffer.from(encoded,"base64");
 if(bytes.length!==item.size||bytes.length>SOURCE_CONTEXT_LIMITS.maxFileBytes)throw Object.assign(Error("GitHub file size did not match its metadata."),{code:"source_file_size_rejected"});
 return bytes;
}
function safeFailure(error){
 if(error?.code==="invalid_source_selection")return reject(400,"invalid_source_selection");
 if(error?.code==="source_file_not_regular")return reject(400,"source_file_not_regular");
 if(error?.code==="source_file_size_rejected"||error?.code==="source_context_total_size_rejected")return reject(413,error.code);
 if(error?.code==="source_file_encoding_rejected")return reject(400,"source_file_encoding_rejected");
 if(error?.statusCode===401)return reject(401,"unauthorized");if(error?.statusCode===404)return reject(404,"not_found");if(error?.statusCode===403)return reject(403,"forbidden");
 return reject(503,"source_context_unavailable");
}
export function createGitHubSourceContextApi({accountStore,accountApi,createInstallationClient}={}){
 if(!accountStore||typeof accountStore.getForUser!=="function"||!accountApi||typeof accountApi.listRepositories!=="function"||typeof createInstallationClient!=="function")throw new TypeError("Owner-scoped GitHub account and installation adapters are required.");
 return Object.freeze({preview:async request=>{
  try{
   const userId=request?.auth?.userId,accountId=request?.params?.accountId,repositoryId=request?.params?.repositoryId,input=request?.body;
   if(typeof userId!=="string"||!userId.trim()||userId.length>128)return reject(401,"unauthorized");
   if(typeof accountId!=="string"||!accountId.trim()||accountId.length>128||typeof repositoryId!=="string"||!repositoryId.trim()||repositoryId.length>128)return reject(400,"invalid_request");
   if(!input||typeof input!=="object"||Array.isArray(input))return reject(400,"invalid_request");
   if(typeof input.repositoryFullName!=="string"||!input.repositoryFullName.trim()||input.repositoryFullName.length>255||typeof input.ref!=="string"||!SHA.test(input.ref)||!Array.isArray(input.selectedPaths)||input.acknowledgedSourceSharing!==true)return reject(400,"invalid_request");
   const selectedPaths=validateRepositorySourceSelection(input.selectedPaths);
   const account=await accountStore.getForUser(userId,accountId);if(!account||account.revokedAt)return reject(404,"not_found");
   const listed=await accountApi.listRepositories({auth:{userId},params:{accountId}});
   if(listed.status!==200)return listed.status===404?reject(404,"not_found"):reject(403,"forbidden");
   const repo=(listed.body?.repositories??[]).find(item=>item.id===repositoryId&&item.fullName===input.repositoryFullName);if(!repo)return reject(403,"repository_not_authorized");
   const [owner,name]=repo.fullName.split("/");const client=await createInstallationClient({userId,account});
   if(!client||typeof client.getRepositoryContent!=="function")return reject(503,"source_reader_unavailable");
   const files=[];let totalBytes=0;
   for(const path of input.selectedPaths){const result=await client.getRepositoryContent({owner,repo:name,path,ref:input.ref});const item=result?.data??result;const content=decodeGitHubFile(item);totalBytes+=content.length;if(totalBytes>SOURCE_CONTEXT_LIMITS.maxTotalBytes)return reject(413,"source_context_total_size_rejected");files.push({path:item.path??path,type:item.type,isSymlink:item.type==="symlink",isSubmodule:item.type==="submodule",content});}
   const context=buildApprovedRepositorySourceContext({userId,githubAccountId:accountId,repositoryId,repositoryFullName:repo.fullName,ref:input.ref,selectedPaths,files,acknowledgedSourceSharing:true});
   return{status:200,body:{context:{userId:context.userId,githubAccountId:context.githubAccountId,repositoryId:context.repositoryId,repositoryFullName:context.repositoryFullName,ref:context.ref,contextDigest:context.contextDigest,totalBytes:context.totalBytes,files:context.files.map(file=>({path:file.path,byteLength:file.byteLength,sha256:file.sha256,content:file.content}))},policy:{providerCallsEnabled:false,githubWritesEnabled:false,persisted:false},notice:"Source files were read for your preview only. They were not sent to an AI provider, saved as an execution approval, or written to GitHub."}};
  }catch(error){return safeFailure(error);}
 }});
}