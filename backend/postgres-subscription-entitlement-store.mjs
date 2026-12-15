import { randomUUID } from "node:crypto";
import { SUBSCRIPTION_PLANS, PAID_FEATURES } from "./subscription-plans.mjs";
const invalid=()=>new TypeError("Subscription request is invalid.");
const required=(value,max=255)=>{if(typeof value!=="string"||!value.trim()||value.length>max||value!==value.trim())throw invalid();return value;};
const uuid=value=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export class PostgresSubscriptionEntitlementStore{
 constructor({pool,makeId=randomUUID}){if(!pool||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool with connect() is required.");this.pool=pool;this.makeId=makeId;}
 async createCheckoutIntent({userId,provider,planId}={}){
  if(!uuid(userId))throw invalid();required(provider,64);const plan=SUBSCRIPTION_PLANS[planId];if(!plan)throw invalid();
  const id=this.makeId();
  const result=await this.pool.query("INSERT INTO subscription_checkout_intents(id,user_id,provider,plan_id,amount_minor,currency,status,expires_at) VALUES($1,$2,$3,$4,$5,$6,'pending',now()+interval '30 minutes') RETURNING id,plan_id,amount_minor,currency,status,created_at,expires_at",[id,userId,provider,plan.id,plan.amountMinor,plan.currency]);
  return Object.freeze(result.rows?.[0]??{});
 }
 async bindProviderCheckout({userId,intentId,providerCheckoutId}={}){
  if(!uuid(userId)||!uuid(intentId))throw invalid();required(providerCheckoutId);
  const result=await this.pool.query("UPDATE subscription_checkout_intents SET provider_checkout_id=$3 WHERE id=$1 AND user_id=$2 AND status='pending' AND expires_at>now() AND provider_checkout_id IS NULL RETURNING id",[intentId,userId,providerCheckoutId]);
  return Object.freeze({bound:Boolean(result.rows?.[0])});
 }
 async applyVerifiedPaymentEvent(event={}){
  const provider=required(event.provider,64),eventId=required(event.eventId),checkoutId=required(event.providerCheckoutId),eventType=required(event.eventType,64);
  if(!/^[a-z0-9_-]{2,64}$/.test(provider))throw invalid();
  if(!["payment.succeeded","payment.refunded","payment.chargeback"].includes(eventType)||!Number.isInteger(event.amountMinor)||!["USD"].includes(event.currency))throw invalid();
  const client=await this.pool.connect();let began=false;
  try{
   await client.query("BEGIN");began=true;
   const intentResult=await client.query("SELECT id,user_id,plan_id,amount_minor,currency,status,expires_at,provider_checkout_id,(expires_at>now()) AS is_unexpired FROM subscription_checkout_intents WHERE provider=$1 AND provider_checkout_id=$2 FOR UPDATE",[provider,checkoutId]);
   const intent=intentResult.rows?.[0];if(!intent)throw new Error("Verified payment does not match a server-created checkout intent.");
   if(Number(intent.amount_minor)!==event.amountMinor||String(intent.currency).trim()!==event.currency)throw new Error("Verified payment amount or currency does not match checkout intent.");
   const inserted=await client.query("INSERT INTO subscription_payment_events(provider,provider_event_id,event_type,checkout_intent_id) VALUES($1,$2,$3,$4) ON CONFLICT(provider,provider_event_id) DO NOTHING RETURNING provider_event_id",[provider,eventId,eventType,intent.id]);
   if(!inserted.rows?.length){await client.query("COMMIT");began=false;return Object.freeze({duplicate:true,granted:false});}
   if(eventType==="payment.succeeded"){
    if(intent.status==="pending"&&(intent.is_unexpired===true||intent.is_unexpired==="t")){
     const plan=SUBSCRIPTION_PLANS[intent.plan_id];if(!plan)throw new Error("Stored subscription plan is invalid.");
     await client.query("UPDATE subscription_checkout_intents SET status='paid',paid_at=now() WHERE id=$1",[intent.id]);
     for(const feature of PAID_FEATURES)await client.query(`INSERT INTO user_feature_entitlements(user_id,feature_key,status,starts_at,expires_at,source_checkout_intent_id) VALUES($1,$2,'active',now(),now()+$3::interval,$4) ON CONFLICT(user_id,feature_key) DO UPDATE SET starts_at=CASE WHEN user_feature_entitlements.status='active' AND user_feature_entitlements.expires_at>now() THEN user_feature_entitlements.starts_at ELSE now() END,expires_at=GREATEST(user_feature_entitlements.expires_at,now())+$3::interval,status='active',source_checkout_intent_id=EXCLUDED.source_checkout_intent_id,updated_at=now()`,[intent.user_id,feature,plan.durationInterval,intent.id]);
     await client.query("COMMIT");began=false;return Object.freeze({duplicate:false,granted:true,reason:"payment_verified"});
    }
    if(intent.status==="pending")await client.query("UPDATE subscription_checkout_intents SET status='expired',closed_at=now() WHERE id=$1",[intent.id]);
    await client.query("COMMIT");began=false;return Object.freeze({duplicate:false,granted:false,reason:"intent_not_payable"});
   }
   await client.query("UPDATE subscription_checkout_intents SET status=$2,closed_at=now() WHERE id=$1",[intent.id,eventType==="payment.refunded"?"refunded":"chargeback"]);
   if(intent.status==="paid")await client.query("UPDATE user_feature_entitlements SET status='revoked',updated_at=now() WHERE user_id=$1 AND source_checkout_intent_id=$2",[intent.user_id,intent.id]);
   await client.query("COMMIT");began=false;return Object.freeze({duplicate:false,granted:false,reason:"payment_reversed"});
  }catch(error){if(began)try{await client.query("ROLLBACK");}catch{}throw error;}finally{client.release();}
 }
 async hasActiveFeature({userId,featureKey}={}){
  if(!uuid(userId)||!PAID_FEATURES.includes(featureKey))return false;
  try{const result=await this.pool.query("SELECT EXISTS(SELECT 1 FROM user_feature_entitlements WHERE user_id=$1 AND feature_key=$2 AND status='active' AND starts_at<=now() AND expires_at>now()) AS allowed",[userId,featureKey]);return result.rows?.[0]?.allowed===true||result.rows?.[0]?.allowed==="t";}catch{return false;}
 }
 async listOwnEntitlements({userId}={}){
  if(!uuid(userId))throw invalid();
  const result=await this.pool.query("SELECT feature_key,status,starts_at,expires_at,(status='active' AND starts_at<=now() AND expires_at>now()) AS is_active FROM user_feature_entitlements WHERE user_id=$1 ORDER BY feature_key",[userId]);
  return Object.freeze((result.rows??[]).map(row=>Object.freeze({featureKey:row.feature_key,status:row.status,startsAt:row.starts_at,expiresAt:row.expires_at,active:row.is_active===true||row.is_active==="t"})));
 }
}
