import { randomUUID } from "node:crypto";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REASONS=new Set(["profile_save_failed","profile_replace_failed","replaced_secret","profile_removed"]);
const PROVIDERS=new Set(["openai","anthropic","google","deepseek","xai"]);
const owner=v=>{if(typeof v!=="string"||!UUID.test(v))throw new TypeError("userId must be a UUID.");return v;};
const ref=v=>{if(typeof v!=="string"||!UUID.test(v))throw new TypeError("secretRef must be a UUID.");return v;};
export class PostgresProviderSecretCleanupQueue {
 constructor({pool,makeId=randomUUID}){if(!pool||typeof pool.query!=="function")throw new TypeError("A PostgreSQL-compatible query pool is required.");this.pool=pool;this.makeId=makeId;}
 async enqueue({userId,providerId,secretRef,reason}){
  const id=this.makeId(),u=owner(userId),s=ref(secretRef);
  if(!PROVIDERS.has(providerId))throw new TypeError("providerId is invalid.");
  if(!REASONS.has(reason))throw new TypeError("Cleanup reason is invalid.");
  await this.pool.query(`INSERT INTO provider_secret_cleanup_jobs (id,user_id,provider_id,secret_ref,reason)
   VALUES ($1,$2,$3,$4,$5)
   ON CONFLICT (user_id,secret_ref) DO UPDATE SET reason=EXCLUDED.reason,provider_id=EXCLUDED.provider_id`,
   [id,u,providerId,s,reason]);
  return true;
 }
 async claimDue({limit=1,leaseSeconds=60}={}){
  if(!Number.isInteger(limit)||limit<1||limit>25)throw new TypeError("limit must be between 1 and 25.");
  if(!Number.isInteger(leaseSeconds)||leaseSeconds<15||leaseSeconds>300)throw new TypeError("leaseSeconds must be between 15 and 300.");
  const r=await this.pool.query(`WITH due AS (
    SELECT id FROM provider_secret_cleanup_jobs
    WHERE (status='pending' AND available_at<=now())
       OR (status='processing' AND lease_until<=now())
    ORDER BY available_at,created_at FOR UPDATE SKIP LOCKED LIMIT $1
   ) UPDATE provider_secret_cleanup_jobs j
   SET status='processing',lease_until=now()+($2::int * interval '1 second')
   FROM due WHERE j.id=due.id
   RETURNING j.id,j.user_id,j.provider_id,j.secret_ref,j.reason,j.attempts,j.available_at`,
   [limit,leaseSeconds]);
  return (r.rows??[]).map(x=>Object.freeze({id:x.id,userId:x.user_id,providerId:x.provider_id,secretRef:x.secret_ref,reason:x.reason,attempts:x.attempts,availableAt:x.available_at}));
 }
 async markAttempt({jobId,availableAt,errorCode}){
  if(typeof jobId!=="string"||!UUID.test(jobId))throw new TypeError("jobId must be a UUID.");
  if(typeof availableAt!=="string"||!Number.isFinite(Date.parse(availableAt)))throw new TypeError("availableAt is invalid.");
  if(!["vault_unavailable","secret_delete_failed","secret_still_referenced"].includes(errorCode))throw new TypeError("errorCode is invalid.");
  const r=await this.pool.query(`UPDATE provider_secret_cleanup_jobs
   SET attempts=attempts+1,available_at=$2,last_error_code=$3,
       status=CASE WHEN attempts+1>=8 THEN 'dead_letter' ELSE 'pending' END,lease_until=NULL
   WHERE id=$1 AND status='processing' RETURNING id`,[jobId,availableAt,errorCode]);
  return Boolean(r.rows?.length);
 }
 async complete(jobId){
  if(typeof jobId!=="string"||!UUID.test(jobId))throw new TypeError("jobId must be a UUID.");
  const r=await this.pool.query("DELETE FROM provider_secret_cleanup_jobs WHERE id=$1 AND status='processing' RETURNING id",[jobId]);
  return Boolean(r.rows?.length);
 }

 async listDeadLetter({userId,limit=50}={}){
  const u=owner(userId);
  if(!Number.isInteger(limit)||limit<1||limit>100)throw new TypeError("limit must be between 1 and 100.");
  const r=await this.pool.query(`SELECT id,provider_id,reason,attempts,last_error_code,available_at,created_at
   FROM provider_secret_cleanup_jobs
   WHERE user_id=$1 AND status='dead_letter'
   ORDER BY created_at DESC LIMIT $2`,[u,limit]);
  return (r.rows??[]).map(x=>Object.freeze({id:x.id,providerId:x.provider_id,reason:x.reason,attempts:x.attempts,lastErrorCode:x.last_error_code,availableAt:x.available_at,createdAt:x.created_at}));
 }
 async retryDeadLetter({userId,jobId}={}){
  const u=owner(userId);
  if(typeof jobId!=="string"||!UUID.test(jobId))throw new TypeError("jobId must be a UUID.");
  const r=await this.pool.query(`UPDATE provider_secret_cleanup_jobs
   SET status='pending',attempts=0,available_at=now(),lease_until=NULL
   WHERE user_id=$1 AND id=$2 AND status='dead_letter' RETURNING id`,[u,jobId]);
  return Boolean(r.rows?.length);
 }
}
