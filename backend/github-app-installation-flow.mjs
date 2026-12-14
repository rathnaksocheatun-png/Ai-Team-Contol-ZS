import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
const digest=value=>createHash("sha256").update(value,"utf8").digest("hex");
const fail=()=>Object.assign(new Error("GitHub installation request is invalid or expired."),{code:"unauthorized"});
function same(a,b){if(typeof a!=="string"||typeof b!=="string")return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
function userId(value){if(typeof value!=="string"||!value.trim()||value.length>128)throw new TypeError("Authenticated user is required.");return value.trim();}
export function createGitHubAppInstallationFlow({appSlug,stateStore,accountStore,inspectInstallation,now=()=>Date.now(),ttlMs=5*60*1000}){
 if(typeof appSlug!=="string"||!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(appSlug))throw new TypeError("A valid GitHub App slug is required.");
 if(!stateStore||typeof stateStore.put!=="function"||typeof stateStore.consume!=="function")throw new TypeError("Atomic GitHub installation state storage is required.");
 if(!accountStore||typeof accountStore.upsertInstallationForUser!=="function"||typeof accountStore.revokeForUser!=="function")throw new TypeError("GitHub account persistence is required.");
 if(typeof inspectInstallation!=="function")throw new TypeError("A verified GitHub App installation inspector is required.");
 if(!Number.isInteger(ttlMs)||ttlMs<60000||ttlMs>600000)throw new RangeError("GitHub installation state lifetime is invalid.");
 async function begin({userId:owner,browserBinding}){
  const ownerId=userId(owner);if(typeof browserBinding!=="string"||browserBinding.length<32||browserBinding.length>256)throw new TypeError("A browser-bound installation cookie is required.");
  const state=randomBytes(32).toString("base64url"),createdAt=now();if(!Number.isSafeInteger(createdAt))throw new Error("Clock unavailable.");
  await stateStore.put({stateHash:digest(state),userId:ownerId,browserBindingHash:digest(browserBinding),createdAt,expiresAt:createdAt+ttlMs});
  return Object.freeze({state,redirectUrl:"https://github.com/apps/"+appSlug+"/installations/new?state="+encodeURIComponent(state)});
 }
 async function complete({userId:owner,state,browserBinding,installationId,setupAction}){
  const ownerId=userId(owner);
  if(typeof state!=="string"||state.length<32||state.length>256||typeof browserBinding!=="string"||browserBinding.length<32||browserBinding.length>256||
    typeof installationId!=="string"||!/^\d{1,20}$/.test(installationId)||setupAction!=="install")throw fail();
  const transaction=await stateStore.consume({stateHash:digest(state),userId:ownerId,browserBindingHash:digest(browserBinding),now:now()});
  if(!transaction||transaction.expiresAt<=now())throw fail();
  const installation=await inspectInstallation({installationId});
  if(!installation||String(installation.id)!==installationId||!/^\d+$/.test(String(installation.accountId))||
    typeof installation.login!=="string"||!/^[A-Za-z0-9-]{1,39}$/.test(installation.login)||
    !["User","Organization"].includes(installation.accountType))throw fail();
  const saved=await accountStore.upsertInstallationForUser({userId:ownerId,installationId,providerAccountId:String(installation.accountId),login:installation.login,accountType:installation.accountType});
  if(!saved||typeof saved.id!=="string")throw new Error("GitHub account could not be saved.");
  return Object.freeze({account:{id:saved.id,login:installation.login,accountType:installation.accountType}});
 }
 async function disconnect({userId:owner,accountId}){const ownerId=userId(owner);if(typeof accountId!=="string"||!accountId.trim()||accountId.length>128)throw new TypeError("GitHub account id is invalid.");const changed=await accountStore.revokeForUser({userId:ownerId,accountId:accountId.trim()});return Object.freeze({disconnected:changed===true});}
 return Object.freeze({begin,complete,disconnect});
}
