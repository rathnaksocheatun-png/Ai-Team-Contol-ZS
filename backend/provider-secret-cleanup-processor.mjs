// Explicitly invoked only: no timer, startup hook, or background loop.
export class ProviderSecretCleanupProcessor {
 constructor({queue,profileStore,vault,now=()=>Date.now()}){
  if(!queue||typeof queue.claimDue!=="function"||typeof queue.complete!=="function"||typeof queue.markAttempt!=="function"||
     !profileStore||typeof profileStore.isSecretReferenced!=="function"||!vault||typeof vault.delete!=="function")
    throw new TypeError("Cleanup processor dependencies are incomplete.");
  Object.assign(this,{queue,profileStore,vault,now});
 }
 retryAt(attempts){
  return new Date(this.now()+Math.min(3600000,30000*(2**Math.min(attempts??0,7)))).toISOString();
 }
 async processOne(){
  const jobs=await this.queue.claimDue({limit:1,leaseSeconds:60}),job=jobs[0];
  if(!job)return Object.freeze({processed:false,reason:"no_due_job"});
  if(!job.id||!job.userId||!job.providerId||!job.secretRef)throw new TypeError("Claimed cleanup job is invalid.");
  if(await this.profileStore.isSecretReferenced({userId:job.userId,providerId:job.providerId,secretRef:job.secretRef})){
   await this.queue.markAttempt({jobId:job.id,availableAt:this.retryAt(job.attempts),errorCode:"secret_still_referenced"});
   return Object.freeze({processed:true,deleted:false,reason:"still_referenced_retry_scheduled"});
  }
  try{
   await this.vault.delete({userId:job.userId,providerId:job.providerId,secretRef:job.secretRef});
  }catch{
   await this.queue.markAttempt({jobId:job.id,availableAt:this.retryAt(job.attempts),errorCode:"secret_delete_failed"});
   return Object.freeze({processed:true,deleted:false,reason:"retry_scheduled"});
  }
  // If completion fails, the lease expires and the idempotent vault delete may be retried.
  await this.queue.complete(job.id);
  return Object.freeze({processed:true,deleted:true});
 }
}
