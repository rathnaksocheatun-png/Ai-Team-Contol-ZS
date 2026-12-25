import { randomUUID } from "node:crypto";
import { MAX_MONTHLY_BUDGET_MICROS } from "../providers/cost-policy.mjs";
const PROVIDERS=new Set(["openai","anthropic","google","deepseek","xai"]);
function money(value,name,{zero=false}={}) {
 if(!Number.isSafeInteger(value)||value<(zero?0:1)||value>Number.MAX_SAFE_INTEGER) throw new TypeError(name+" must be a safe integer in micro-units.");
 return value;
}
function provider(value){if(!PROVIDERS.has(value))throw new TypeError("Unsupported provider.");return value;}
function period(value){if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(value+"T00:00:00Z"))||new Date(value+"T00:00:00Z").toISOString().slice(0,10)!==value)throw new TypeError("periodStart must be a valid ISO calendar date.");return value;}
function normalizePeriodValue(value){
 if(typeof value==="string") return value.slice(0,10);
 if(value instanceof Date && !Number.isNaN(value.getTime())){
  return value.getFullYear()+"-"+String(value.getMonth()+1).padStart(2,"0")+"-"+String(value.getDate()).padStart(2,"0");
 }
 return "";
}
async function tx(pool,fn){const c=await pool.connect();try{await c.query("BEGIN");const v=await fn(c);await c.query("COMMIT");return v;}catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}}
export function createPostgresUsageStore({pool}){
 if(!pool||typeof pool.connect!=="function")throw new TypeError("A transactional PostgreSQL pool is required.");
 return Object.freeze({
  async reserve({ownerId,providerId,periodStart,budgetMicros,amountMicros,reservationId=randomUUID(),maxConcurrent=1}){
   if(typeof ownerId!=="string"||!ownerId.trim()||ownerId.length>256)throw new TypeError("ownerId is required.");
   provider(providerId);period(periodStart);money(budgetMicros,"budgetMicros",{zero:true});money(amountMicros,"amountMicros");
   if(budgetMicros>MAX_MONTHLY_BUDGET_MICROS)throw new RangeError("budgetMicros cannot exceed the $1.00 (1000000 micro-USD) monthly aggregate ceiling.");
   if(!Number.isSafeInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>20)throw new TypeError("maxConcurrent must be an integer between 1 and 20.");
   if(typeof reservationId!=="string"||!/^[a-f0-9-]{36}$/i.test(reservationId))throw new TypeError("A UUID reservationId is required.");
   return tx(pool,async c=>{
    // Serialize every provider reservation for this owner/month on one aggregate row.
    await c.query("INSERT INTO aitcc_ai_usage_owner_budgets (owner_id,period_start,budget_micros) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",[ownerId,periodStart,budgetMicros]);
    const globalResult=await c.query("SELECT * FROM aitcc_ai_usage_owner_budgets WHERE owner_id=$1 AND period_start=$2 FOR UPDATE",[ownerId,periodStart]);
    const globalRow=globalResult.rows[0];
    await c.query("UPDATE aitcc_ai_usage_owner_budgets SET budget_micros=LEAST(budget_micros,$3),updated_at=now() WHERE owner_id=$1 AND period_start=$2",[ownerId,periodStart,budgetMicros]);
    await c.query("INSERT INTO aitcc_ai_usage_budgets (owner_id,provider_id,period_start,budget_micros) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",[ownerId,providerId,periodStart,budgetMicros]);
    const b=await c.query("SELECT * FROM aitcc_ai_usage_budgets WHERE owner_id=$1 AND provider_id=$2 AND period_start=$3 FOR UPDATE",[ownerId,providerId,periodStart]);
    const row=b.rows[0];
    void row;
    await c.query("UPDATE aitcc_ai_usage_budgets SET budget_micros=LEAST(budget_micros,$4),updated_at=now() WHERE owner_id=$1 AND provider_id=$2 AND period_start=$3",[ownerId,providerId,periodStart,budgetMicros]);
    const existing=await c.query("SELECT reservation_id,owner_id,provider_id,period_start::text AS period_start,reserved_micros,actual_micros,status FROM aitcc_ai_usage_reservations WHERE reservation_id=$1 FOR UPDATE",[reservationId]);
    if(existing.rows[0]){
      const r=existing.rows[0];
      if(r.owner_id!==ownerId||r.provider_id!==providerId||normalizePeriodValue(r.period_start)!==periodStart||BigInt(r.reserved_micros)!==BigInt(amountMicros))throw new Error("Reservation ID was already used for different usage.");
      return Object.freeze({reservationId,status:r.status,reservedMicros:Number(r.reserved_micros),idempotent:true});
    }
    const active=await c.query("SELECT COUNT(*)::int AS active_count FROM aitcc_ai_usage_reservations WHERE owner_id=$1 AND period_start=$2 AND status='reserved'",[ownerId,periodStart]);
    if(Number(active.rows[0]?.active_count??0)>=maxConcurrent)return null;
    const effectiveCap=BigInt(globalRow.budget_micros)<BigInt(budgetMicros)?BigInt(globalRow.budget_micros):BigInt(budgetMicros);
    const hardCap=BigInt(MAX_MONTHLY_BUDGET_MICROS);
    const ceiling=effectiveCap<hardCap?effectiveCap:hardCap;
    if(BigInt(globalRow.spent_micros)+BigInt(globalRow.reserved_micros)+BigInt(amountMicros)>ceiling)return null;
    await c.query("INSERT INTO aitcc_ai_usage_reservations (reservation_id,owner_id,provider_id,period_start,reserved_micros,status) VALUES ($1,$2,$3,$4,$5,'reserved')",[reservationId,ownerId,providerId,periodStart,amountMicros]);
    await c.query("UPDATE aitcc_ai_usage_budgets SET reserved_micros=reserved_micros+$4,updated_at=now() WHERE owner_id=$1 AND provider_id=$2 AND period_start=$3",[ownerId,providerId,periodStart,amountMicros]);
    await c.query("UPDATE aitcc_ai_usage_owner_budgets SET reserved_micros=reserved_micros+$3,updated_at=now() WHERE owner_id=$1 AND period_start=$2",[ownerId,periodStart,amountMicros]);
    return Object.freeze({reservationId,status:"reserved",reservedMicros:amountMicros,idempotent:false});
   });
  },
  async settle({reservationId,actualMicros}){
   money(actualMicros,"actualMicros",{zero:true});
   return tx(pool,async c=>{
    const peek=await c.query("SELECT owner_id,period_start::text AS period_start FROM aitcc_ai_usage_reservations WHERE reservation_id=$1",[reservationId]);if(!peek.rows[0])return null;
    await c.query("SELECT owner_id FROM aitcc_ai_usage_owner_budgets WHERE owner_id=$1 AND period_start=$2 FOR UPDATE",[peek.rows[0].owner_id,peek.rows[0].period_start]);
    const q=await c.query("SELECT reservation_id,owner_id,provider_id,period_start::text AS period_start,reserved_micros,actual_micros,status FROM aitcc_ai_usage_reservations WHERE reservation_id=$1 FOR UPDATE",[reservationId]);const r=q.rows[0];if(!r)return null;
    if(r.status==="settled")return Object.freeze({status:"settled",actualMicros:Number(r.actual_micros),idempotent:true});
    if(r.status!=="reserved")throw new Error("Only a reserved usage record can be settled.");
    if(BigInt(actualMicros)>BigInt(r.reserved_micros))throw new Error("Actual usage cannot exceed the reserved cost ceiling.");
    const reservedText=String(r.reserved_micros);
    await c.query("UPDATE aitcc_ai_usage_budgets SET reserved_micros=reserved_micros-$4,spent_micros=spent_micros+$5,updated_at=now() WHERE owner_id=$1 AND provider_id=$2 AND period_start=$3",[r.owner_id,r.provider_id,r.period_start,reservedText,actualMicros]);
    await c.query("UPDATE aitcc_ai_usage_owner_budgets SET reserved_micros=reserved_micros-$3,spent_micros=spent_micros+$4,updated_at=now() WHERE owner_id=$1 AND period_start=$2",[r.owner_id,r.period_start,reservedText,actualMicros]);
    await c.query("UPDATE aitcc_ai_usage_reservations SET status='settled',actual_micros=$2,updated_at=now() WHERE reservation_id=$1",[reservationId,actualMicros]);
    return Object.freeze({status:"settled",actualMicros,idempotent:false});
   });
  },
  async release({reservationId}){
   return tx(pool,async c=>{
    const peek=await c.query("SELECT owner_id,period_start::text AS period_start FROM aitcc_ai_usage_reservations WHERE reservation_id=$1",[reservationId]);if(!peek.rows[0])return false;
    await c.query("SELECT owner_id FROM aitcc_ai_usage_owner_budgets WHERE owner_id=$1 AND period_start=$2 FOR UPDATE",[peek.rows[0].owner_id,peek.rows[0].period_start]);
    const q=await c.query("SELECT reservation_id,owner_id,provider_id,period_start::text AS period_start,reserved_micros,actual_micros,status FROM aitcc_ai_usage_reservations WHERE reservation_id=$1 FOR UPDATE",[reservationId]);const r=q.rows[0];if(!r)return false;
    if(r.status==="released")return true;
    if(r.status!=="reserved")return false;
    const reservedText=String(r.reserved_micros);
    await c.query("UPDATE aitcc_ai_usage_budgets SET reserved_micros=reserved_micros-$4,updated_at=now() WHERE owner_id=$1 AND provider_id=$2 AND period_start=$3",[r.owner_id,r.provider_id,r.period_start,reservedText]);
    await c.query("UPDATE aitcc_ai_usage_owner_budgets SET reserved_micros=reserved_micros-$3,updated_at=now() WHERE owner_id=$1 AND period_start=$2",[r.owner_id,r.period_start,reservedText]);
    await c.query("UPDATE aitcc_ai_usage_reservations SET status='released',updated_at=now() WHERE reservation_id=$1",[reservationId]);
    return true;
   });
  },
  async summary({ownerId,providerId,periodStart}){
   if(typeof ownerId!=="string"||!ownerId.trim()||ownerId.length>256)throw new TypeError("ownerId is required.");
   provider(providerId);period(periodStart);
   const r=await pool.query("SELECT budget_micros,reserved_micros,spent_micros FROM aitcc_ai_usage_budgets WHERE owner_id=$1 AND provider_id=$2 AND period_start=$3",[ownerId,providerId,periodStart]);
   const row=r.rows[0];return row?Object.freeze({budgetMicros:Number(row.budget_micros),reservedMicros:Number(row.reserved_micros),spentMicros:Number(row.spent_micros)}):null;
  },
  async ownerSummary({ownerId,periodStart}){
   if(typeof ownerId!=="string"||!ownerId.trim()||ownerId.length>256)throw new TypeError("ownerId is required.");
   period(periodStart);
   const r=await pool.query("SELECT budget_micros,reserved_micros,spent_micros FROM aitcc_ai_usage_owner_budgets WHERE owner_id=$1 AND period_start=$2",[ownerId,periodStart]);
   const row=r.rows[0];return row?Object.freeze({budgetMicros:Number(row.budget_micros),reservedMicros:Number(row.reserved_micros),spentMicros:Number(row.spent_micros)}):null;
  }
 });
}
