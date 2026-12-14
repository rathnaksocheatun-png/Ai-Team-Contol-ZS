import { randomUUID } from "node:crypto";
import { createLearningMemoryProposal, selectLearningMemoryContext } from "./ai-learning-memory-policy.mjs";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS=new Set(["openai","anthropic","google","deepseek","xai"]);
function requireUuid(value,name){if(typeof value!=="string"||!UUID.test(value))throw new TypeError(name+" must be a UUID.");return value;}
function mapMemory(row){return Object.freeze({id:row.id,category:row.category,title:row.title,body:row.body,tags:Object.freeze([...(row.tags??[])]),sourceReference:row.source_reference,providerScope:Object.freeze([...(row.provider_scope??[])]),status:row.status,visibility:row.visibility,revision:row.current_revision,createdAt:new Date(row.created_at).toISOString(),updatedAt:new Date(row.updated_at).toISOString(),approvedAt:row.approved_at?new Date(row.approved_at).toISOString():null});}
export class PostgresAILearningMemoryStore{
 constructor({pool,authorizeAdmin,makeId=randomUUID}){
  if(!pool||typeof pool.query!=="function"||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool with query() and connect() is required.");
  if(typeof authorizeAdmin!=="function")throw new TypeError("A trusted Admin authorizer is required.");
  this.pool=pool;this.authorizeAdmin=authorizeAdmin;this.makeId=makeId;
 }
 async #admin(actor){
  if(!actor||typeof actor.userId!=="string"||!UUID.test(actor.userId)||await this.authorizeAdmin(actor)!==true){const error=new Error("Admin authorization required.");error.statusCode=403;throw error;}
  return actor.userId;
 }
 async createPending({actor,input}){
  const userId=await this.#admin(actor),proposal=createLearningMemoryProposal(input),id=this.makeId(),client=await this.pool.connect();
  try{
   await client.query("BEGIN");
   const inserted=await client.query("INSERT INTO ai_learning_memories(id,created_by,category,title,body,tags,source_reference,provider_scope,status,visibility,current_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'pending_admin_review','internal_ai_only',1) RETURNING *",[id,userId,proposal.category,proposal.title,proposal.body,proposal.tags,proposal.sourceTaskId,proposal.providerScope]);
   await client.query("INSERT INTO ai_learning_memory_revisions(memory_id,revision,category,title,body,tags,source_reference,status,changed_by,change_note) VALUES($1,1,$2,$3,$4,$5,$6,'pending_admin_review',$7,'Initial proposal')",[id,proposal.category,proposal.title,proposal.body,proposal.tags,proposal.sourceTaskId,userId]);
   await client.query("INSERT INTO ai_learning_memory_events(memory_id,actor_user_id,event_type,revision,safe_metadata) VALUES($1,$2,'proposed',1,$3::jsonb)",[id,userId,JSON.stringify({category:proposal.category,tagCount:proposal.tags.length})]);
   await client.query("COMMIT");return mapMemory(inserted.rows[0]);
  }catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}finally{client.release();}
 }
 async approve({actor,memoryId}){
  const userId=await this.#admin(actor),id=requireUuid(memoryId,"memoryId"),client=await this.pool.connect();
  try{
   await client.query("BEGIN");const selected=await client.query("SELECT * FROM ai_learning_memories WHERE id=$1 FOR UPDATE",[id]),row=selected.rows?.[0];
   if(!row){const error=new Error("Memory item not found.");error.statusCode=404;throw error;}
   if(row.status!=="pending_admin_review"){const error=new Error("Only pending memory can be approved.");error.statusCode=409;throw error;}
   const revision=row.current_revision+1;
   const saved=await client.query("UPDATE ai_learning_memories SET status='approved',approved_by=$2,approved_at=now(),updated_at=now(),current_revision=$3 WHERE id=$1 RETURNING *",[id,userId,revision]);
   await client.query("INSERT INTO ai_learning_memory_revisions(memory_id,revision,category,title,body,tags,source_reference,status,changed_by,change_note) VALUES($1,$2,$3,$4,$5,$6,$7,'approved',$8,'Admin approval')",[id,revision,row.category,row.title,row.body,row.tags,row.source_reference,userId]);
   await client.query("INSERT INTO ai_learning_memory_events(memory_id,actor_user_id,event_type,revision,safe_metadata) VALUES($1,$2,'approved',$3,'{}'::jsonb)",[id,userId,revision]);
   await client.query("COMMIT");return mapMemory(saved.rows[0]);
  }catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}finally{client.release();}
 }
 async proposeRevision({actor,memoryId,input,changeNote=null}){
  const userId=await this.#admin(actor),id=requireUuid(memoryId,"memoryId");
  if(changeNote!==null&&(typeof changeNote!=="string"||changeNote.length>500))throw new TypeError("changeNote is invalid.");
  const client=await this.pool.connect();
  try{
   await client.query("BEGIN");const selected=await client.query("SELECT * FROM ai_learning_memories WHERE id=$1 FOR UPDATE",[id]),row=selected.rows?.[0];
   if(!row){const error=new Error("Memory item not found.");error.statusCode=404;throw error;}
   if(row.status!=="approved"||row.current_revision>=100){const error=new Error("Memory item cannot be revised.");error.statusCode=409;throw error;}
   const proposal=createLearningMemoryProposal({...input,category:row.category,sourceTaskId:row.source_reference,tags:input.tags??row.tags}),revision=row.current_revision+1;
   await client.query("UPDATE ai_learning_memories SET title=$2,body=$3,tags=$4,status='pending_admin_review',approved_by=NULL,approved_at=NULL,current_revision=$5,updated_at=now() WHERE id=$1",[id,proposal.title,proposal.body,proposal.tags,revision]);
   await client.query("INSERT INTO ai_learning_memory_revisions(memory_id,revision,category,title,body,tags,source_reference,status,changed_by,change_note) VALUES($1,$2,$3,$4,$5,$6,$7,'pending_admin_review',$8,$9)",[id,revision,proposal.category,proposal.title,proposal.body,proposal.tags,proposal.sourceTaskId,userId,changeNote]);
   await client.query("INSERT INTO ai_learning_memory_events(memory_id,actor_user_id,event_type,revision,safe_metadata) VALUES($1,$2,'revision_proposed',$3,$4::jsonb)",[id,userId,revision,JSON.stringify({changeNote})]);
   await client.query("COMMIT");return Object.freeze({id,revision,status:"pending_admin_review"});
  }catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}finally{client.release();}
 }
 async archive({actor,memoryId}){
  const userId=await this.#admin(actor),id=requireUuid(memoryId,"memoryId"),client=await this.pool.connect();
  try{
   await client.query("BEGIN");const selected=await client.query("SELECT * FROM ai_learning_memories WHERE id=$1 FOR UPDATE",[id]),row=selected.rows?.[0];
   if(!row){const error=new Error("Memory item not found.");error.statusCode=404;throw error;}
   const saved=await client.query("UPDATE ai_learning_memories SET status='archived',approved_by=NULL,approved_at=NULL,updated_at=now() WHERE id=$1 RETURNING *",[id]);
   await client.query("INSERT INTO ai_learning_memory_events(memory_id,actor_user_id,event_type,revision,safe_metadata) VALUES($1,$2,'archived',$3,'{}'::jsonb)",[id,userId,row.current_revision]);
   await client.query("COMMIT");return mapMemory(saved.rows[0]);
  }catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}finally{client.release();}
 }
 async getApprovedContext({userId,providerId,maxEntries=20,maxChars=12000}){
  requireUuid(userId,"userId");if(!PROVIDERS.has(providerId))throw new TypeError("providerId is unsupported.");
  const boundedEntries=Math.min(Math.max(Number(maxEntries)||20,1),50);
  const result=await this.pool.query("SELECT category,title,body,tags,provider_scope,status,visibility FROM ai_learning_memories WHERE status='approved' AND visibility='internal_ai_only' AND provider_scope @> ARRAY[$2]::text[] AND EXISTS (SELECT 1 FROM app_users WHERE id=$1) ORDER BY updated_at DESC LIMIT $3",[userId,providerId,boundedEntries]);
  return selectLearningMemoryContext(result.rows.map(row=>({category:row.category,title:row.title,body:row.body,tags:row.tags,providerScope:row.provider_scope,status:row.status,visibility:row.visibility})),{providerId,maxEntries:boundedEntries,maxChars});
 }
}
