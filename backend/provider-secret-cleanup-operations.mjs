// Admin operations are inert until an authenticated admin authorizer is injected.
export class ProviderSecretCleanupOperations {
 constructor({queue,authorizeAdmin}){
  if(!queue||typeof queue.listDeadLetter!=="function"||typeof queue.retryDeadLetter!=="function"||
     typeof authorizeAdmin!=="function") throw new TypeError("Cleanup operations require an admin authorizer and queue.");
  Object.assign(this,{queue,authorizeAdmin});
 }
 async authorize(actor){
  if(!actor||typeof actor.userId!=="string"||!actor.userId.trim()){const error=new Error("Admin authorization required.");error.code="forbidden";throw error;}
  const allowed=await this.authorizeAdmin(actor);
  if(allowed!==true){const error=new Error("Admin authorization required.");error.code="forbidden";throw error;}
  return actor.userId;
 }
 async listDeadLetter({actor,limit=50}={}){
  const userId=await this.authorize(actor);
  const rows=await this.queue.listDeadLetter({userId,limit});
  return Object.freeze(rows.map(row=>Object.freeze({
   id:row.id,providerId:row.providerId,reason:row.reason,attempts:row.attempts,
   lastErrorCode:row.lastErrorCode,availableAt:row.availableAt,createdAt:row.createdAt
  })));
 }
 async retryDeadLetter({actor,jobId}={}){
  const userId=await this.authorize(actor);
  const retried=await this.queue.retryDeadLetter({userId,jobId});
  return Object.freeze({retried});
 }
}
