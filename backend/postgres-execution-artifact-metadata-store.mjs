const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS=new Set(["openai","anthropic","google","deepseek","xai"]);
const MODES=new Set(["free_tier","paid"]);
const required=(v,n,max=128)=>{if(typeof v!=="string"||!v.trim()||v.length>max)throw new TypeError(n+" is invalid.");return v.trim();};
const uuid=(v,n)=>{const x=required(v,n,36);if(!UUID.test(x))throw new TypeError(n+" must be a UUID.");return x;};
const digest=v=>{const x=required(v,"sha256",64).toLowerCase();if(!/^[a-f0-9]{64}$/.test(x))throw new TypeError("sha256 must be a SHA-256 digest.");return x;};
const map=r=>Object.freeze({artifactId:r.id,userId:r.owner_user_id,executionRunId:r.execution_run_id,stageId:r.stage_id,
 attemptId:r.attempt_id,providerProfileId:r.provider_profile_id,providerId:r.provider_id,model:r.model_id,
 billingMode:r.billing_mode,objectKey:r.object_key,sha256:r.sha256.trim(),byteLength:Number(r.byte_length),
 keyVersion:r.key_version,algorithm:r.algorithm,createdAt:new Date(r.created_at).toISOString()});

export class PostgresExecutionArtifactMetadataStore{
 constructor({pool}){if(!pool||typeof pool.connect!=="function")throw new TypeError("A transactional PostgreSQL pool is required.");this.pool=pool;}
 async put(record){
  const owner=uuid(record?.userId,"userId"),run=uuid(record.executionRunId,"executionRunId"),
   stage=required(record.stageId,"stageId"),attempt=uuid(record.attemptId,"attemptId"),
   profile=uuid(record.providerProfileId,"providerProfileId"),artifact=uuid(record.artifactId,"artifactId"),
   provider=required(record.providerId,"providerId",32),model=required(record.model,"model",128),
   mode=required(record.billingMode,"billingMode",16),objectKey=required(record.objectKey,"objectKey",256),
   hash=digest(record.sha256),keyVersion=required(record.keyVersion,"keyVersion",128),algorithm=required(record.algorithm,"algorithm",64);
  if(!PROVIDERS.has(provider)||!MODES.has(mode)||!/^execution-artifacts\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(objectKey)||
     !Number.isSafeInteger(record.byteLength)||record.byteLength<1||record.byteLength>409600)throw new TypeError("Execution artifact metadata is invalid.");
  const c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   await c.query("SELECT set_config('app.authenticated_user_id',$1,true)",[owner]);
   const active=await c.query(`SELECT 1 FROM task_execution_runs r
    JOIN task_execution_stages s ON s.execution_run_id=r.id AND s.user_id=r.user_id AND s.stage_id=$4
    JOIN task_execution_stage_attempts a ON a.execution_run_id=s.execution_run_id AND a.user_id=s.user_id AND a.stage_id=s.stage_id
    WHERE r.id=$2 AND r.user_id=$1 AND r.status='running' AND r.expires_at>now()
     AND s.status='running' AND a.id=$3 AND a.status='running'
     AND a.provider_profile_id=$5 AND a.billing_mode=$6
     AND a.lease_expires_at>now() AND s.lease_expires_at>now()
    LIMIT 1`,[owner,run,attempt,stage,profile,mode]);
   if(!active.rows?.length)throw new Error("Execution artifact must belong to the exact active owner-scoped attempt and billing mode.");
   const saved=await c.query(`INSERT INTO task_execution_artifacts
    (id,owner_user_id,execution_run_id,stage_id,attempt_id,provider_profile_id,provider_id,model_id,billing_mode,object_key,sha256,byte_length,key_version,algorithm)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [artifact,owner,run,stage,attempt,profile,provider,model,mode,objectKey,hash,record.byteLength,keyVersion,algorithm]);
   await c.query("COMMIT");
   return map(saved.rows[0]);
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }
 async get({userId,artifactId}){
  const owner=uuid(userId,"userId"),id=uuid(artifactId,"artifactId"),c=await this.pool.connect();
  try{
   await c.query("BEGIN");
   await c.query("SELECT set_config('app.authenticated_user_id',$1,true)",[owner]);
   const r=await c.query("SELECT * FROM task_execution_artifacts WHERE owner_user_id=$1 AND id=$2 LIMIT 1",[owner,id]);
   await c.query("COMMIT");
   return r.rows?.[0]?map(r.rows[0]):null;
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
 }
}
