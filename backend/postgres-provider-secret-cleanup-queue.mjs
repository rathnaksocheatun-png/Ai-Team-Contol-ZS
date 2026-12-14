import { randomUUID } from "node:crypto";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REASONS=new Set(["profile_save_failed","profile_replace_failed","replaced_secret","profile_removed"]);
const owner=v=>{if(typeof v!=="string"||!UUID.test(v))throw new TypeError("userId must be a UUID.");return v;};
const ref=v=>{if(typeof v!=="string"||!UUID.test(v))throw new TypeError("secretRef must be a UUID.");return v;};
export class PostgresProviderSecretCleanupQueue {
 constructor({pool,makeId=randomUUID}){if(!pool||typeof pool.query!=="function")throw new TypeError("A PostgreSQL-compatible query pool is required.");this.pool=pool;this.makeId=makeId;}
 async enqueue({userId,secretRef,reason}){
  const id=this.makeId(),u=owner(userId),s=ref(secretRef);
  if(!REASONS.has(reason))throw new TypeError("Cleanup reason is invalid.");
  await this.pool.query(`INSERT INTO provider_secret_cleanup_jobs (id,user_id,secret_ref,reason)
   VALUES ($1,$2,$3,$4)
   ON CONFLICT (user_id,secret_ref) DO UPDATE SET reason=EXCLUDED.reason`,[id,u,s,reason]);
  return true;
 }
 async listDue({limit=25}={}){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw new TypeError("limit must be between 1 and 100.");
  const r=await this.pool.query(`SELECT id,user_id,secret_ref,reason,attempts,available_at
   FROM provider_secret_cleanup_jobs WHERE available_at<=now()
   ORDER BY available_at,created_at LIMIT $1`,[limit]);
  return (r.rows??[]).map(x=>Object.freeze({id:x.id,userId:x.user_id,secretRef:x.secret_ref,reason:x.reason,attempts:x.attempts,availableAt:x.available_at}));
 }
 async markAttempt({jobId,availableAt,errorCode}){
  if(typeof jobId!=="string"||!UUID.test(jobId))throw new TypeError("jobId must be a UUID.");
  if(typeof availableAt!=="string"||!Number.isFinite(Date.parse(availableAt)))throw new TypeError("availableAt is invalid.");
  if(!["vault_unavailable","secret_delete_failed"].includes(errorCode))throw new TypeError("errorCode is invalid.");
  const r=await this.pool.query(`UPDATE provider_secret_cleanup_jobs SET attempts=attempts+1,available_at=$2,last_error_code=$3 WHERE id=$1 RETURNING id`,[jobId,availableAt,errorCode]);
  return Boolean(r.rows?.length);
 }
 async complete(jobId){
  if(typeof jobId!=="string"||!UUID.test(jobId))throw new TypeError("jobId must be a UUID.");
  const r=await this.pool.query("DELETE FROM provider_secret_cleanup_jobs WHERE id=$1 RETURNING id",[jobId]);
  return Boolean(r.rows?.length);
 }
}
