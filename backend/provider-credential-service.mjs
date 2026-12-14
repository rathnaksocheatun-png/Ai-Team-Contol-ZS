import { randomUUID } from "node:crypto";
const providers = new Set(["openai","anthropic","google","deepseek","xai"]);
const billingModes = new Set(["unknown","free_tier","paid"]);
const str = (v,n,max) => { if(typeof v!=="string"||!v.trim()||v.length>max) throw new TypeError(n+" is invalid."); return v.trim(); };
const credential = v => { if(typeof v!=="string"||v.length<16||v.length>4096||v.trim()!==v||/[\r\n]/.test(v)) throw new TypeError("Credential format is invalid."); return v; };
const safe = p => Object.freeze({id:p.id,providerId:p.providerId,model:p.model,billingMode:p.billingMode ?? "unknown",status:p.status,enabled:p.enabled,createdAt:p.createdAt,updatedAt:p.updatedAt});
export class ProviderCredentialService {
 constructor({vault,store,now=()=>new Date().toISOString(),makeId=randomUUID}) { if(!vault||!store) throw new TypeError("Vault and profile store required."); Object.assign(this,{vault,store,now,makeId}); }
 async add({userId,providerId,model,credential:raw,billingMode="unknown"}) {
  const owner=str(userId,"userId",128), provider=str(providerId,"providerId",32);
  if(!providers.has(provider)) throw new TypeError("Unsupported AI provider.");
  const selectedModel=str(model,"model",128), secret=credential(raw), id=this.makeId();
  if(!billingModes.has(billingMode)) throw new TypeError("Billing mode must be unknown, free_tier, or paid.");
  const secretRef=await this.vault.put({userId:owner,providerId:provider,credential:secret});
  const profile={id,providerId:provider,model:selectedModel,billingMode,secretRef,status:"configured_unverified",enabled:true,createdAt:this.now(),updatedAt:this.now()};
  try { await this.store.save(owner,profile); } catch { try{await this.vault.delete({userId:owner,secretRef});}catch{} throw new Error("Profile save failed; credential value was not returned."); }
  return safe(profile);
 }
 async replace({userId,profileId,credential:raw}) {
  const owner=str(userId,"userId",128), id=str(profileId,"profileId",128), secret=credential(raw);
  const old=await this.store.get(owner,id); if(!old) throw new Error("Provider profile not found.");
  const nextRef=await this.vault.put({userId:owner,providerId:old.providerId,credential:secret});
  const next={...old,secretRef:nextRef,status:"configured_unverified",updatedAt:this.now()};
  try { await this.store.save(owner,next); } catch { try{await this.vault.delete({userId:owner,secretRef:nextRef});}catch{} throw new Error("Replacement failed; existing profile retained."); }
  let cleanupPending=false; try{await this.vault.delete({userId:owner,secretRef:old.secretRef});}catch{cleanupPending=true;}
  return Object.freeze({...safe(next),oldSecretCleanupPending:cleanupPending});
 }
 async remove({userId,profileId}) {
  const owner=str(userId,"userId",128),id=str(profileId,"profileId",128),old=await this.store.get(owner,id);
  if(!old) return Object.freeze({removed:false});
  await this.store.save(owner,{...old,enabled:false,status:"disabled",updatedAt:this.now()});
  await this.vault.delete({userId:owner,secretRef:old.secretRef});
  await this.store.delete(owner,id);
  return Object.freeze({removed:true});
 }
 async listPublic({userId}) { const owner=str(userId,"userId",128); return (await this.store.list(owner)).map(safe); }
}
