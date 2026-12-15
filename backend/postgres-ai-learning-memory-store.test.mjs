import test from "node:test";
import assert from "node:assert/strict";
import {PostgresAILearningMemoryStore} from "./postgres-ai-learning-memory-store.mjs";
const adminId="11111111-1111-4111-8111-111111111111",memoryId="22222222-2222-4222-8222-222222222222",actor={userId:adminId},now="2026-12-15T00:00:00.000Z";
const row={id:memoryId,created_by:adminId,approved_by:null,category:"lesson",title:"Verified build fix",body:"Use the stable fixture and rerun CI.",tags:["ci"],source_reference:"task_123",provider_scope:["openai","anthropic","google","deepseek","xai"],status:"pending_admin_review",visibility:"internal_ai_only",current_revision:1,created_at:now,updated_at:now,approved_at:null};
const input={category:"lesson",title:"Verified build fix",body:"Use the stable fixture and rerun CI.",tags:["ci"],sourceTaskId:"task_123"};
function poolFor(handler){const calls=[],client={async query(sql,values){calls.push({sql,values});return handler(sql,values,calls);},release(){calls.push({sql:"RELEASE"});}};return{calls,pool:{async connect(){return client;},async query(sql,values){calls.push({sql,values});return handler(sql,values,calls);}}};}
test("creates pending Admin-reviewed memory with atomic revision and audit event",async()=>{
 const {pool,calls}=poolFor(sql=>sql.includes("INSERT INTO ai_learning_memories")?{rows:[row]}:{rows:[]});
 const store=new PostgresAILearningMemoryStore({pool,authorizeAdmin:async()=>true,makeId:()=>memoryId});
 const saved=await store.createPending({actor,input});assert.equal(saved.status,"pending_admin_review");assert.equal(calls[0].sql,"BEGIN");
 assert.ok(calls.some(x=>x.sql.includes("INSERT INTO ai_learning_memory_revisions")));assert.ok(calls.some(x=>x.sql.includes("INSERT INTO ai_learning_memory_events")));assert.equal(calls.at(-2).sql,"COMMIT");
});
test("rejects non-admin before opening a database connection",async()=>{
 let connected=false;const store=new PostgresAILearningMemoryStore({pool:{async connect(){connected=true;return{};},async query(){}},authorizeAdmin:async()=>false});
 await assert.rejects(()=>store.createPending({actor,input}),e=>e.statusCode===403);assert.equal(connected,false);
});
test("approval is row-locked and creates an immutable approved revision",async()=>{
 const approved={...row,status:"approved",approved_by:adminId,current_revision:2,approved_at:now};
 const {pool,calls}=poolFor(sql=>sql.startsWith("SELECT * FROM ai_learning_memories")?{rows:[row]}:sql.startsWith("UPDATE ai_learning_memories")?{rows:[approved]}:{rows:[]});
 const store=new PostgresAILearningMemoryStore({pool,authorizeAdmin:async()=>true});const saved=await store.approve({actor,memoryId});
 assert.equal(saved.status,"approved");assert.ok(calls.some(x=>x.sql.includes("FOR UPDATE")));assert.ok(calls.some(x=>x.sql.includes("approved_by=$2")));assert.ok(calls.some(x=>x.sql.includes("'approved'")));assert.equal(calls.at(-2).sql,"COMMIT");
});
test("rolls back approval when item is not found",async()=>{
 const {pool,calls}=poolFor(()=>({rows:[]})),store=new PostgresAILearningMemoryStore({pool,authorizeAdmin:async()=>true});
 await assert.rejects(()=>store.approve({actor,memoryId}),e=>e.statusCode===404);assert.equal(calls.at(-2).sql,"ROLLBACK");
});
test("approved context retrieval is authenticated, provider-scoped, and bounded",async()=>{
 let call;const {pool}=poolFor((sql,values)=>{call={sql,values};return{rows:[{category:"lesson",title:"Verified build fix",body:"Use stable fixtures.",tags:["ci"],provider_scope:["openai"],status:"approved",visibility:"internal_ai_only"}]};});
 const store=new PostgresAILearningMemoryStore({pool,authorizeAdmin:async()=>true}),context=await store.getApprovedContext({userId:adminId,providerId:"openai"});
 assert.equal(call.values[0],adminId);assert.match(call.sql,/status='approved'/);assert.match(call.sql,/EXISTS \(SELECT 1 FROM app_users/);assert.equal(context.entries.length,1);
});
test("archives a lesson so future retrieval excludes it",async()=>{
 const archived={...row,status:"archived"};
 const {pool,calls}=poolFor(sql=>sql.startsWith("SELECT * FROM ai_learning_memories")?{rows:[row]}:sql.startsWith("UPDATE ai_learning_memories")?{rows:[archived]}:{rows:[]});
 const store=new PostgresAILearningMemoryStore({pool,authorizeAdmin:async()=>true});assert.equal((await store.archive({actor,memoryId})).status,"archived");assert.ok(calls.some(x=>x.sql.includes("SET status='archived'")));
});
