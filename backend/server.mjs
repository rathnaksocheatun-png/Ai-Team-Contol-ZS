import { createServer } from "node:http";
const SECURITY_HEADERS = {"Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(), microphone=(), geolocation=()","Cache-Control":"no-store"};
const MAX_BODY_BYTES=16*1024;
const PROFILE_PATH=/^\/api\/providers\/([A-Za-z0-9_-]{1,128})(?:\/(credential|verify|models|model|billing-mode))?$/i;
function sendJson(response,statusCode,payload,extraHeaders={}){response.writeHead(statusCode,{...SECURITY_HEADERS,"Content-Type":"application/json; charset=utf-8",...extraHeaders});response.end(JSON.stringify(payload));}
function readJsonBody(request){return new Promise((resolve,reject)=>{const contentType=request.headers["content-type"]??"";if(!/^application\/json(?:\s*;|$)/i.test(contentType)){const e=new Error("JSON content type required.");e.statusCode=415;reject(e);return;}let size=0,settled=false;const chunks=[];request.on("data",chunk=>{if(settled)return;size+=chunk.length;if(size>MAX_BODY_BYTES){settled=true;const e=new Error("Request body too large.");e.statusCode=413;reject(e);request.resume();return;}chunks.push(chunk);});request.on("end",()=>{if(settled)return;settled=true;if(!chunks.length){resolve({});return;}try{const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));if(!body||typeof body!=="object"||Array.isArray(body))throw Error();resolve(body);}catch{const e=new Error("Invalid JSON body.");e.statusCode=400;reject(e);}});request.on("error",reject);});}
async function readBoundedBinaryBody(request,maxBytes){const declared=Number(request.headers["content-length"]);if(!Number.isSafeInteger(declared)||declared<16||declared>maxBytes){const e=new Error("Raw file body size is invalid.");e.statusCode=declared>maxBytes?413:400;throw e;}const chunks=[];let size=0;for await(const chunk of request){size+=chunk.length;if(size>maxBytes){const e=new Error("Raw file body is too large.");e.statusCode=413;throw e;}chunks.push(chunk);}if(size!==declared){const e=new Error("Raw file body length mismatch.");e.statusCode=400;throw e;}return new Uint8Array(Buffer.concat(chunks,size));}
function routeError(error){const status=error?.code==="unauthorized"?401:error?.code==="forbidden"?403:([400,401,403,404,413,415].includes(error?.statusCode)?error.statusCode:500);const code=status===401?"unauthorized":status===403?"forbidden":status===404?"not_found":status===413?"payload_too_large":status===415?"unsupported_media_type":status===400?"invalid_request":"request_failed";return{status,body:{error:code}};}
function matchProviderRoute(pathname,method){if(pathname==="/api/providers"&&method==="GET")return{action:"list"};if(pathname==="/api/providers/generate"&&method==="POST")return{action:"generate"};if(pathname==="/api/providers"&&method==="POST")return{action:"add"};const m=pathname.match(PROFILE_PATH);if(!m)return null;const[,profileId,suffix]=m;if(!suffix&&method==="DELETE")return{action:"remove",profileId};if(suffix==="credential"&&method==="PUT")return{action:"replace",profileId};if(suffix==="billing-mode"&&method==="PUT")return{action:"setBillingMode",profileId};if(suffix==="verify"&&method==="POST")return{action:"verify",profileId};if(suffix==="models"&&method==="GET")return{action:"listModels",profileId};if(suffix==="model"&&method==="PUT")return{action:"selectModel",profileId};return{action:"methodNotAllowed"};}
async function allowedByLimiter(limiter,request,action){if(typeof limiter!=="function")return true;try{return await limiter({request,action})===true;}catch{return false;}}
function browserOriginAllowed(request,allowedOrigin){if(typeof allowedOrigin!=="string"||!allowedOrigin||request.headers.origin!==allowedOrigin)return false;const site=request.headers["sec-fetch-site"];return site===undefined||site==="same-origin";}
function browserReadOriginAllowed(request,allowedOrigin){if(typeof allowedOrigin!=="string"||!allowedOrigin)return false;const origin=request.headers.origin,site=request.headers["sec-fetch-site"];if(origin!==undefined&&origin!==allowedOrigin)return false;if(site!==undefined&&site!=="same-origin")return false;return origin===allowedOrigin||site==="same-origin";}
async function csrfAllowed(request,verifyCsrfToken){if(typeof verifyCsrfToken!=="function")return false;try{return await verifyCsrfToken({request,auth:request.auth??null})===true;}catch{return false;}}
async function dispatchOidcRoute(request,response,{oidcLoginFlow,allowedOrigin,isSecureRequest,authRateLimiter,verifyCsrfToken,issueCsrfToken:optionsIssueCsrfToken}){
 const url=new URL(request.url,"http://localhost");if(!["/auth/login","/auth/callback","/auth/logout","/auth/status","/auth/csrf"].includes(url.pathname))return false;
 if(!oidcLoginFlow){sendJson(response,503,{error:"login_unavailable"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 if(url.pathname==="/auth/csrf"&&request.method!=="GET"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET"});return true;}
 if(url.pathname==="/auth/csrf"&&request.method==="GET"){if(!browserReadOriginAllowed(request,allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}if(typeof authRateLimiter!=="function"){sendJson(response,503,{error:"rate_limit_unavailable"});return true;}if(!await allowedByLimiter(authRateLimiter,request,"csrf")){sendJson(response,429,{error:"rate_limited"});return true;}if(typeof optionsIssueCsrfToken!=="function"){sendJson(response,503,{error:"csrf_unavailable"});return true;}try{const token=await optionsIssueCsrfToken({request});if(typeof token!=="string"||token.length<32||token.length>256){sendJson(response,401,{error:"unauthorized"});return true;}sendJson(response,200,{csrfToken:token});}catch{sendJson(response,401,{error:"unauthorized"});}return true;}
 if(url.pathname==="/auth/status"&&request.method==="GET"){try{const result=await oidcLoginFlow.getSessionStatus({request});sendJson(response,200,{authenticated:Boolean(result?.authenticated)});}catch{sendJson(response,200,{authenticated:false});}return true;}
 if(url.pathname==="/auth/login"&&request.method==="GET"){
  if(typeof authRateLimiter!=="function"){sendJson(response,503,{error:"rate_limit_unavailable"});return true;}
  if(!await allowedByLimiter(authRateLimiter,request,"login")){sendJson(response,429,{error:"rate_limited"});return true;}
  try{const result=await oidcLoginFlow.beginLogin({response});response.writeHead(302,{...SECURITY_HEADERS,Location:result.redirectUrl});response.end();}catch{sendJson(response,503,{error:"login_unavailable"});}return true;
 }
 if(url.pathname==="/auth/callback"&&request.method==="GET"){
  if(typeof authRateLimiter!=="function"){try{oidcLoginFlow.clearLoginStateCookie(response);}catch{}sendJson(response,503,{error:"rate_limit_unavailable"});return true;}
  if(!await allowedByLimiter(authRateLimiter,request,"callback")){try{oidcLoginFlow.clearLoginStateCookie(response);}catch{}sendJson(response,429,{error:"rate_limited"});return true;}
  try{if(url.searchParams.has("error"))throw Error("OIDC provider rejected login.");await oidcLoginFlow.completeLogin({state:url.searchParams.get("state"),code:url.searchParams.get("code"),request,response});response.writeHead(302,{...SECURITY_HEADERS,Location:allowedOrigin+"/"});response.end();}
  catch{try{oidcLoginFlow.clearLoginStateCookie(response);}catch{}sendJson(response,401,{error:"login_failed"});}return true;
 }
 if(url.pathname==="/auth/logout"&&request.method==="POST"){
  if(!browserOriginAllowed(request,allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
  if(!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
  if(typeof authRateLimiter!=="function"){sendJson(response,503,{error:"rate_limit_unavailable"});return true;}
  if(!await allowedByLimiter(authRateLimiter,request,"logout")){sendJson(response,429,{error:"rate_limited"});return true;}
  try{await oidcLoginFlow.logout({request,response});sendJson(response,200,{authenticated:false});}catch{sendJson(response,401,{error:"logout_failed"});}return true;
 }
 response.setHeader("Allow",url.pathname==="/auth/logout"?"POST":"GET");sendJson(response,405,{error:"method_not_allowed"});return true;
}
async function dispatchProviderRoute(request,response,{providerManagementApi,providerVerificationApi,authenticate,allowedOrigin,isSecureRequest,verifyCsrfToken}){
 const url=new URL(request.url,"http://localhost"),route=matchProviderRoute(url.pathname,request.method);if(!route)return false;
 if(route.action==="methodNotAllowed"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET, POST, PUT, DELETE"});return true;}
 if(!providerManagementApi||!providerVerificationApi||typeof authenticate!=="function"){sendJson(response,503,{error:"provider_routes_unavailable"});return true;}
 const origin=request.headers.origin,mutating=!["GET","HEAD","OPTIONS"].includes(request.method);
 if((mutating&&!browserOriginAllowed(request,allowedOrigin))||(!mutating&&origin&&origin!==allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{await authenticate(request);if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
 if(mutating&&!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
 const body=["add","replace","setBillingMode","selectModel","generate"].includes(route.action)?await readJsonBody(request):undefined;
 const apiRequest={auth:request.auth,params:route.profileId?{profileId:route.profileId}:{},...(body?{body}:{})};
 const controller=["verify","listModels","selectModel"].includes(route.action)?providerVerificationApi:providerManagementApi,operation=controller[route.action];
 if(typeof operation!=="function"){sendJson(response,503,{error:"provider_operation_unavailable"});return true;}
 const result=await operation(apiRequest);if(!result||!Number.isInteger(result.status)||!result.body||typeof result.body!=="object"){sendJson(response,500,{error:"request_failed"});return true;}sendJson(response,result.status,result.body);
 }catch(error){const result=routeError(error);sendJson(response,result.status,result.body);}return true;
}
const TASK_ID_PATH=/^\/api\/tasks\/([0-9a-f-]{36})(?:\/(approve))?$/i;
const EXECUTION_TASK_PATH=/^\/api\/tasks\/([0-9a-f-]{36})\/execution-preflight$/i;
const EXECUTION_RUN_PATH=/^\/api\/execution-runs(?:\/([0-9a-f-]{36})(?:\/(cancel|confirmation-challenge|confirm))?)?$/i;
async function dispatchExecutionRoute(request,response,{executionApi,authenticate,allowedOrigin,isSecureRequest,verifyCsrfToken}){
 const url=new URL(request.url,"http://localhost");let action=null,params={};
 const taskMatch=url.pathname.match(EXECUTION_TASK_PATH),runMatch=url.pathname.match(EXECUTION_RUN_PATH);
 if(url.pathname==="/api/execution-runs"&&request.method==="GET")action="list";
 if(taskMatch&&request.method==="POST"){action="prepare";params.taskId=taskMatch[1];}
 else if(runMatch&&runMatch[1]){params.runId=runMatch[1];const suffix=runMatch[2];action=request.method==="POST"&&suffix==="cancel"?"cancel":request.method==="POST"&&suffix==="confirmation-challenge"?"challenge":request.method==="POST"&&suffix==="confirm"?"confirm":!suffix&&request.method==="GET"?"get":"methodNotAllowed";}
 if(!action)return false;
 if(action==="methodNotAllowed"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET, POST"});return true;}
 if(!executionApi||typeof authenticate!=="function"){sendJson(response,503,{error:"execution_routes_unavailable"});return true;}
 const origin=request.headers.origin,mutating=request.method!=="GET";
 if((mutating&&!browserOriginAllowed(request,allowedOrigin))||(!mutating&&origin&&origin!==allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{await authenticate(request);if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
 if(mutating&&!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
 const body=mutating?await readJsonBody(request):undefined,operation=executionApi[action];
 if(typeof operation!=="function"){sendJson(response,503,{error:"execution_operation_unavailable"});return true;}
 const result=await operation({auth:request.auth,params,...(body?{body}:{})});
 if(!result||!Number.isInteger(result.status)||!result.body||typeof result.body!=="object"){sendJson(response,500,{error:"request_failed"});return true;}
 sendJson(response,result.status,result.body);
 }catch(error){const result=routeError(error);sendJson(response,result.status,result.body);}return true;
}

async function dispatchTaskRoute(request,response,{taskApi,authenticate,allowedOrigin,isSecureRequest,verifyCsrfToken}){
 const url=new URL(request.url,"http://localhost");let action=null,taskId=null;
 if(url.pathname==="/api/tasks"&&request.method==="GET")action="list";
 else if(url.pathname==="/api/tasks/plan"&&request.method==="POST")action="plan";
 else {const match=url.pathname.match(TASK_ID_PATH);if(match){taskId=match[1];action=match[2]==="approve"&&request.method==="POST"?"approve":!match[2]&&request.method==="GET"?"get":"methodNotAllowed";}}
 if(!action)return false;
 if(action==="methodNotAllowed"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET, POST"});return true;}
 if(!taskApi||typeof authenticate!=="function"){sendJson(response,503,{error:"task_routes_unavailable"});return true;}
 const origin=request.headers.origin,mutating=request.method!=="GET";
 if((mutating&&!browserOriginAllowed(request,allowedOrigin))||(!mutating&&origin&&origin!==allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{await authenticate(request);if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
 if(mutating&&!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
 const body=mutating?await readJsonBody(request):undefined;const operation=taskApi[action];
 if(typeof operation!=="function"){sendJson(response,503,{error:"task_operation_unavailable"});return true;}
 const result=await operation({auth:request.auth,params:taskId?{taskId}:{},...(body?{body}:{})});
 if(!result||!Number.isInteger(result.status)||!result.body||typeof result.body!=="object"){sendJson(response,500,{error:"request_failed"});return true;}
 sendJson(response,result.status,result.body);
 }catch(error){const result=routeError(error);sendJson(response,result.status,result.body);}return true;
}


const SOURCE_CONTEXT_PATH=/^\/api\/github\/accounts\/([A-Za-z0-9_-]{1,128})\/repositories\/([A-Za-z0-9_-]{1,128})\/source-context\/preview$/;
async function dispatchSourceContextRoute(request,response,{api,authenticate,allowedOrigin,isSecureRequest,verifyCsrfToken,authRateLimiter}){
 const url=new URL(request.url,"http://localhost"),match=url.pathname.match(SOURCE_CONTEXT_PATH);
 if(!match)return false;
 if(request.method!=="POST"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"POST"});return true;}
 if(!api||typeof api.preview!=="function"||typeof authenticate!=="function"){sendJson(response,503,{error:"source_context_unavailable"});return true;}
 if(!browserOriginAllowed(request,allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{
  await authenticate(request);
  if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
  if(!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
  if(typeof authRateLimiter!=="function"){sendJson(response,503,{error:"source_context_rate_limit_unavailable"});return true;}
  if(!await allowedByLimiter(authRateLimiter,request,"github-source-context-preview")){sendJson(response,429,{error:"rate_limited"});return true;}
  const body=await readJsonBody(request);
  const result=await api.preview({auth:request.auth,params:{accountId:match[1],repositoryId:match[2]},body});
  if(!result||!Number.isInteger(result.status)||!result.body||typeof result.body!=="object"){sendJson(response,500,{error:"request_failed"});return true;}
  sendJson(response,result.status,result.body);
 }catch(error){const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);}
 return true;
}


const SOURCE_BROWSER_PATH=/^\/api\/github\/accounts\/([A-Za-z0-9_-]{1,128})\/repositories\/([A-Za-z0-9_-]{1,128})\/source-browser$/;
async function dispatchSourceBrowserRoute(request,response,{api,authenticate,allowedOrigin,isSecureRequest,authRateLimiter}){
 const url=new URL(request.url,"http://localhost"),match=url.pathname.match(SOURCE_BROWSER_PATH);
 if(!match)return false;
 if(request.method!=="GET"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET"});return true;}
 if(!api||typeof api.browse!=="function"||typeof authenticate!=="function"){sendJson(response,503,{error:"source_browser_unavailable"});return true;}
 if(!browserReadOriginAllowed(request,allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{
  await authenticate(request);
  if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
  if(typeof authRateLimiter!=="function"){sendJson(response,503,{error:"source_browser_rate_limit_unavailable"});return true;}
  if(!await allowedByLimiter(authRateLimiter,request,"github-source-browser")){sendJson(response,429,{error:"rate_limited"});return true;}
  const result=await api.browse({auth:request.auth,params:{accountId:match[1],repositoryId:match[2]},query:{path:url.searchParams.get("path")??"",ref:url.searchParams.get("ref")??""}});
  if(!result||!Number.isInteger(result.status)||!result.body||typeof result.body!=="object"){sendJson(response,500,{error:"request_failed"});return true;}
  sendJson(response,result.status,result.body);
 }catch(error){const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);}
 return true;
}

const ADMIN_CLEANUP_BASE="/api/admin/provider-secret-cleanup/dead-letter";
const ADMIN_CLEANUP_JOB_PATH=/^\/api\/admin\/provider-secret-cleanup\/dead-letter\/([0-9a-f-]{36})\/retry$/i;
const ADMIN_MEMBERS_PATH="/api/admin/members";
async function dispatchAdminMembersRoute(request,response,{dashboard,authenticate,allowedOrigin,isSecureRequest}){
 const url=new URL(request.url,"http://localhost");if(url.pathname!==ADMIN_MEMBERS_PATH)return false;
 if(request.method!=="GET"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET"});return true;}
 if(!dashboard||typeof authenticate!=="function"){sendJson(response,503,{error:"admin_members_unavailable"});return true;}
 if(!browserReadOriginAllowed(request,allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{await authenticate(request);if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}const rawLimit=url.searchParams.get("limit"),limit=rawLimit===null?50:Number(rawLimit),cursor=url.searchParams.get("cursor")??undefined;if(!Number.isInteger(limit)||limit<1||limit>100|| (cursor!==undefined&&cursor.length>512)){sendJson(response,400,{error:"invalid_request"});return true;}const page=await dashboard.listMembers({actor:request.auth,limit,cursor});if(!page||!Array.isArray(page.members)||typeof page.hasMore!=="boolean"||!(page.nextCursor===null||typeof page.nextCursor==="string")){sendJson(response,500,{error:"request_failed"});return true;}sendJson(response,200,page);}
 catch(error){const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);}return true;
}
async function dispatchAdminCleanupRoute(request,response,{operations,authenticate,allowedOrigin,isSecureRequest,verifyCsrfToken}){
 const url=new URL(request.url,"http://localhost");
 const match=url.pathname.match(ADMIN_CLEANUP_JOB_PATH);
 const isList=url.pathname===ADMIN_CLEANUP_BASE&&request.method==="GET";
 const isRetry=Boolean(match)&&request.method==="POST";
 if(!isList&&!isRetry){
  if(url.pathname===ADMIN_CLEANUP_BASE||url.pathname.startsWith(ADMIN_CLEANUP_BASE+"/")){
   sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET, POST"});return true;
  }
  return false;
 }
 if(!operations||typeof authenticate!=="function"){sendJson(response,503,{error:"admin_cleanup_unavailable"});return true;}
 const mutating=isRetry,origin=request.headers.origin;
 if((mutating&&!browserOriginAllowed(request,allowedOrigin))||(!mutating&&origin&&origin!==allowedOrigin)){
  sendJson(response,403,{error:"origin_not_allowed"});return true;
 }
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{
  await authenticate(request);
  if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
  if(mutating&&!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
  if(isList){
   const raw=url.searchParams.get("limit"),limit=raw===null?50:Number(raw);
   if(!Number.isInteger(limit)||limit<1||limit>100){sendJson(response,400,{error:"invalid_request"});return true;}
   const jobs=await operations.listDeadLetter({actor:request.auth,limit});
   sendJson(response,200,{jobs});return true;
  }
  const result=await operations.retryDeadLetter({actor:request.auth,jobId:match[1]});
  sendJson(response,200,{retried:result.retried===true});return true;
 }catch(error){
  const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);return true;
 }
}

function readRawBody(request,maxBytes=65536){
 return new Promise((resolve,reject)=>{let size=0,done=false;const chunks=[];request.on("data",chunk=>{if(done)return;size+=chunk.length;if(size>maxBytes){done=true;const error=new Error("Webhook body too large.");error.code="payload_too_large";reject(error);request.resume();return;}chunks.push(chunk);});request.on("end",()=>{if(done)return;done=true;resolve(Buffer.concat(chunks));});request.on("error",error=>{if(!done){done=true;reject(error);}});});
}
async function dispatchPaymentWebhookRoute(request,response,{paymentWebhook,isSecureRequest}){
 const url=new URL(request.url,"http://localhost"),match=url.pathname.match(/^\/api\/webhooks\/payments\/([a-z0-9_-]{2,64})$/);
 if(!match)return false;
 if(request.method!=="POST"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"POST"});return true;}
 if(!paymentWebhook||typeof paymentWebhook.handle!=="function"){sendJson(response,503,{error:"payment_webhook_unavailable"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{
  const rawBody=await readRawBody(request,65536);
  const result=await paymentWebhook.handle({provider:match[1],headers:request.headers,rawBody});
  sendJson(response,200,{accepted:true,duplicate:result?.duplicate===true,granted:result?.granted===true});
 }catch(error){
  if(error?.code==="payload_too_large"){sendJson(response,413,{error:"payload_too_large"});return true;}
  if(error?.code==="invalid_payment_webhook"){sendJson(response,400,{error:"invalid_payment_webhook"});return true;}
  sendJson(response,500,{error:"payment_webhook_processing_failed"});
 }
 return true;
}

const OFFICE_FILE_PATH=/^\/api\/design-slide\/files(?:\/([A-Za-z0-9_-]{1,128}))?$/;
async function dispatchOfficeFileRoute(request,response,{api,authenticate,allowedOrigin,isSecureRequest,verifyCsrfToken,authRateLimiter}){
 const url=new URL(request.url,"http://localhost"),match=url.pathname.match(OFFICE_FILE_PATH);if(!match)return false;
 const fileId=match[1]??null,isUpload=request.method==="POST"&&!fileId,isRead=request.method==="GET"&&Boolean(fileId);
 if(!isUpload&&!isRead){sendJson(response,405,{error:"method_not_allowed"},{Allow:fileId?"GET":"POST"});return true;}
 if(!api||typeof authenticate!=="function"){sendJson(response,503,{error:"office_file_upload_unavailable"});return true;}
 const origin=request.headers.origin;
 if((isUpload&&!browserOriginAllowed(request,allowedOrigin))||(!isUpload&&!browserReadOriginAllowed(request,allowedOrigin))){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 if(isUpload&&!await allowedByLimiter(authRateLimiter,request,"office_upload")){sendJson(response,429,{error:"rate_limited"});return true;}
 try{
  await authenticate(request);if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
  if(isUpload){
   if(!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
   if((request.headers["content-type"]??"").split(";")[0].trim().toLowerCase()!=="application/octet-stream"){sendJson(response,415,{error:"unsupported_media_type"});return true;}
   const sourceType=String(request.headers["x-file-type"]??""),expectedSha256=String(request.headers["x-content-sha256"]??"");
   const bytes=await readBoundedBinaryBody(request,api.maxBytes??(50*1024*1024));
   const result=await api.upload({auth:request.auth,sourceType,expectedSha256,bytes});
   sendJson(response,201,result);return true;
  }
  const result=await api.getMetadata({auth:request.auth,fileId});sendJson(response,200,result);return true;
 }catch(error){const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);return true;}
}
async function dispatchSubscriptionRoute(request,response,{subscriptionApi,authenticate,allowedOrigin,isSecureRequest}){
 const url=new URL(request.url,"http://localhost");
 if(!["/api/subscription/status","/api/subscriptions/me"].includes(url.pathname))return false;
 if(request.method!=="GET"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET"});return true;}
 if(!subscriptionApi||typeof authenticate!=="function"){sendJson(response,503,{error:"subscription_unavailable"});return true;}
 if(!browserReadOriginAllowed(request,allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{
  await authenticate(request);
  if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
  const result=await subscriptionApi.listMine({auth:request.auth});
  if(!result||!Array.isArray(result.entitlements)||!result.features){sendJson(response,500,{error:"request_failed"});return true;}
  sendJson(response,200,result);
 }catch(error){const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);}
 return true;
}


const GITHUB_APPROVALS_PATH="/api/github/write-approvals";
const GITHUB_APPROVAL_PATH=/^\/api\/github\/write-approvals\/([A-Za-z0-9._:-]{1,128})$/;
const GITHUB_APPROVAL_CONFIRMATION_PATH="/api/github/write-approvals/confirmation";
const GITHUB_APPROVAL_CONFIRM_PATH="/api/github/write-approvals/confirmation/confirm";
const GITHUB_APPROVAL_REVIEW_PATH=/^\/api\/github\/write-approvals\/review\/([0-9a-f-]{36})$/i;
async function dispatchGithubApprovalConfirmationRoute(request,response,{api,authenticate,allowedOrigin,isSecureRequest,verifyCsrfToken,authRateLimiter}){
 const url=new URL(request.url,"http://localhost");
 const action=url.pathname===GITHUB_APPROVAL_CONFIRMATION_PATH&&request.method==="POST"?"prepare":url.pathname===GITHUB_APPROVAL_CONFIRM_PATH&&request.method==="POST"?"confirm":null;
 if(url.pathname!==GITHUB_APPROVAL_CONFIRMATION_PATH&&url.pathname!==GITHUB_APPROVAL_CONFIRM_PATH)return false;
 if(!action){sendJson(response,405,{error:"method_not_allowed"},{Allow:"POST"});return true;}
 if(!api||typeof api[action]!=="function"||typeof authenticate!=="function"){sendJson(response,503,{error:"github_approval_confirmation_unavailable"});return true;}
 if(!browserOriginAllowed(request,allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{
  await authenticate(request);
  if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
  if(!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
  if(typeof authRateLimiter!=="function"){sendJson(response,503,{error:"github_approval_rate_limit_unavailable"});return true;}
  if(!await allowedByLimiter(authRateLimiter,request,"github-write-approval-confirmation-"+action)){sendJson(response,429,{error:"rate_limited"});return true;}
  const body=await readJsonBody(request);
  const result=await api[action]({auth:request.auth,body});
  if(!result||!Number.isInteger(result.status)||!result.body||typeof result.body!=="object"){sendJson(response,500,{error:"request_failed"});return true;}
  sendJson(response,result.status,result.body);
 }catch(error){const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);}
 return true;
}

async function dispatchGithubApprovalReviewRoute(request,response,{api,authenticate,allowedOrigin,isSecureRequest,authRateLimiter}){
 const url=new URL(request.url,"http://localhost"),match=url.pathname.match(GITHUB_APPROVAL_REVIEW_PATH);
 if(!match)return false;
 if(request.method!=="GET"){sendJson(response,405,{error:"method_not_allowed"},{Allow:"GET"});return true;}
 if(!api||typeof api.get!=="function"||typeof authenticate!=="function"){sendJson(response,503,{error:"github_approval_review_unavailable"});return true;}
 if(!browserReadOriginAllowed(request,allowedOrigin)){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{
  await authenticate(request);
  if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
  if(typeof authRateLimiter!=="function"){sendJson(response,503,{error:"github_approval_rate_limit_unavailable"});return true;}
  if(!await allowedByLimiter(authRateLimiter,request,"github-write-approval-review")){sendJson(response,429,{error:"rate_limited"});return true;}
  const result=await api.get({auth:request.auth,params:{taskId:match[1]}});
  if(!result||!Number.isInteger(result.status)||!result.body||typeof result.body!=="object"){sendJson(response,500,{error:"request_failed"});return true;}
  sendJson(response,result.status,result.body);
 }catch(error){const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);}
 return true;
}
async function dispatchGithubApprovalRoute(request,response,{api,authenticate,allowedOrigin,isSecureRequest,verifyCsrfToken,authRateLimiter}){
 const url=new URL(request.url,"http://localhost"),match=url.pathname.match(GITHUB_APPROVAL_PATH),collection=url.pathname===GITHUB_APPROVALS_PATH;
 if(!collection&&!match)return false;
 const action=collection&&request.method==="POST"?"create":match&&request.method==="GET"?"get":match&&request.method==="DELETE"?"revoke":null;
 if(!action){sendJson(response,405,{error:"method_not_allowed"},{Allow:collection?"POST":"GET, DELETE"});return true;}
 if(!api||typeof api[action]!=="function"||typeof authenticate!=="function"){sendJson(response,503,{error:"github_approval_unavailable"});return true;}
 const mutating=action!=="get";
 if((mutating&&!browserOriginAllowed(request,allowedOrigin))||(!mutating&&!browserReadOriginAllowed(request,allowedOrigin))){sendJson(response,403,{error:"origin_not_allowed"});return true;}
 if(!isSecureRequest(request)){sendJson(response,403,{error:"secure_transport_required"});return true;}
 try{
  await authenticate(request);
  if(typeof request.auth?.userId!=="string"||!request.auth.userId.trim()){sendJson(response,401,{error:"unauthorized"});return true;}
  if(mutating&&!await csrfAllowed(request,verifyCsrfToken)){sendJson(response,403,{error:"csrf_validation_failed"});return true;}
  if(typeof authRateLimiter!=="function"){sendJson(response,503,{error:"github_approval_rate_limit_unavailable"});return true;}
  if(!await allowedByLimiter(authRateLimiter,request,"github-write-approval-"+action)){sendJson(response,429,{error:"rate_limited"});return true;}
  const body=action==="create"?await readJsonBody(request):undefined;
  const apiRequest={auth:request.auth,...(body?{body}:{}),...(match?{params:{approvalId:match[1]}}:{})};
  const result=await api[action](apiRequest);
  if(!result||!Number.isInteger(result.status)||!result.body||typeof result.body!=="object"){sendJson(response,500,{error:"request_failed"});return true;}
  sendJson(response,result.status,result.body);
 }catch(error){const mapped=routeError(error);sendJson(response,mapped.status,mapped.body);}
 return true;
}

export function createBackendServer(options={}){
 const server=createServer(async(request,response)=>{try{
  if(request.url==="/health"&&request.method==="GET")return sendJson(response,200,{status:"ok",service:"ai-team-control-center",phase:"login-ui-auth-hardening",integrations:options.providerManagementApi&&options.providerVerificationApi&&options.authenticate?"configured":"disabled"});
  if(request.url==="/health"&&request.method!=="GET"){response.setHeader("Allow","GET");return sendJson(response,405,{error:"method_not_allowed"});}
  if(request.url==="/readyz"&&request.method==="GET"){try{const ready=typeof options.checkReadiness==="function"&&await options.checkReadiness()===true;return sendJson(response,ready?200:503,{status:ready?"ready":"not_ready"});}catch{return sendJson(response,503,{status:"not_ready"});}}
  if(request.url==="/readyz"&&request.method!=="GET"){response.setHeader("Allow","GET");return sendJson(response,405,{error:"method_not_allowed"});}
  const secureCheck=options.isSecureRequest??(req=>Boolean(req.socket?.encrypted));
  if(await dispatchOidcRoute(request,response,{oidcLoginFlow:options.oidcLoginFlow,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,authRateLimiter:options.authRateLimiter,verifyCsrfToken:options.verifyCsrfToken,issueCsrfToken:options.issueCsrfToken}))return;
  if(options.githubAppApi && await options.githubAppApi.handle(request,response))return;
  if(await dispatchGithubApprovalReviewRoute(request,response,{api:options.githubApprovalReviewApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,authRateLimiter:options.authRateLimiter}))return;
   if(await dispatchGithubApprovalConfirmationRoute(request,response,{api:options.githubApprovalConfirmationApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,verifyCsrfToken:options.verifyCsrfToken,authRateLimiter:options.authRateLimiter}))return;
  if(await dispatchGithubApprovalRoute(request,response,{api:options.githubApprovalManagementApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,verifyCsrfToken:options.verifyCsrfToken,authRateLimiter:options.authRateLimiter}))return;
  if(await dispatchAdminCleanupRoute(request,response,{operations:options.providerSecretCleanupOperations,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,verifyCsrfToken:options.verifyCsrfToken}))return;
  if(await dispatchAdminMembersRoute(request,response,{dashboard:options.privateMemberDashboard,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck}))return;
  if(await dispatchPaymentWebhookRoute(request,response,{paymentWebhook:options.paymentWebhook,isSecureRequest:secureCheck}))return;
  if(await dispatchOfficeFileRoute(request,response,{api:options.officeFileUploadApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,verifyCsrfToken:options.verifyCsrfToken,authRateLimiter:options.authRateLimiter}))return;
  if(await dispatchSubscriptionRoute(request,response,{subscriptionApi:options.subscriptionEntitlementApi??options.subscriptionApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck}))return;
  if(await dispatchExecutionRoute(request,response,{executionApi:options.executionApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,verifyCsrfToken:options.verifyCsrfToken}))return;
  if(await dispatchSourceBrowserRoute(request,response,{api:options.githubSourceBrowserApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,authRateLimiter:options.authRateLimiter}))return;
  if(await dispatchSourceContextRoute(request,response,{api:options.githubSourceContextApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,verifyCsrfToken:options.verifyCsrfToken,authRateLimiter:options.authRateLimiter}))return;
  if(await dispatchTaskRoute(request,response,{taskApi:options.taskApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,verifyCsrfToken:options.verifyCsrfToken}))return;
  if(await dispatchProviderRoute(request,response,{providerManagementApi:options.providerManagementApi,providerVerificationApi:options.providerVerificationApi,authenticate:options.authenticate,allowedOrigin:options.allowedOrigin,isSecureRequest:secureCheck,verifyCsrfToken:options.verifyCsrfToken}))return;
  return sendJson(response,404,{error:"not_found"});
 }catch{if(!response.headersSent)sendJson(response,500,{error:"request_failed"});else response.destroy();}}, {maxHeaderSize:8*1024});
 server.headersTimeout=5000;server.requestTimeout=options.officeFileUploadApi?120000:15000;server.keepAliveTimeout=5000;return server;
}
export function startBackend(){const port=Number.parseInt(process.env.PORT??"3000",10),host=process.env.HOST??"0.0.0.0";if(!Number.isInteger(port)||port<1||port>65535)throw Error("PORT must be an integer from 1 to 65535.");const server=createBackendServer();server.listen(port,host,()=>{console.log("Backend listening on "+host+":"+port);console.log("Provider and login routes remain disabled until production dependencies are injected.");});const shutdown=()=>server.close(()=>process.exit(0));process.once("SIGINT",shutdown);process.once("SIGTERM",shutdown);return server;}
if(process.argv[1]&&process.argv[1]===new URL(import.meta.url).pathname)startBackend();
