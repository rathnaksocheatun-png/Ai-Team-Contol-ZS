import { PAID_FEATURES } from "./subscription-plans.mjs";
const invalid=()=>{const error=new Error("Payment webhook is invalid.");error.code="invalid_payment_webhook";return error;};
export function createVerifiedPaymentWebhook({store,verifyAndNormalizeWebhook,maxRawBodyBytes=65536}={}){
 if(!store||typeof store.applyVerifiedPaymentEvent!=="function"||typeof verifyAndNormalizeWebhook!=="function"||!Number.isInteger(maxRawBodyBytes)||maxRawBodyBytes<1024||maxRawBodyBytes>262144)throw new TypeError("Verified payment webhook dependencies are invalid.");
 return Object.freeze({async handle({provider,headers,rawBody}={}){
  if(!(Buffer.isBuffer(rawBody)||rawBody instanceof Uint8Array)||rawBody.byteLength===0||rawBody.byteLength>maxRawBodyBytes)throw invalid();
  if(typeof provider!=="string"||!/^[a-z0-9_-]{2,64}$/.test(provider))throw invalid();
  let event;try{event=await verifyAndNormalizeWebhook({provider,headers,rawBody});}catch{throw invalid();}
  if(!event||typeof event!=="object"||Array.isArray(event)||event.provider!==provider||!PAID_FEATURES.length)throw invalid();
  try{return await store.applyVerifiedPaymentEvent(event);}catch(error){if(error?.message==="Verified payment does not match a server-created checkout intent."||error?.message==="Verified payment amount or currency does not match checkout intent.")throw invalid();throw error;}
 }});
}
