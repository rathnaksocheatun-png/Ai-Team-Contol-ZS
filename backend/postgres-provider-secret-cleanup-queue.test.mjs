import test from "node:test";
import assert from "node:assert/strict";
import {PostgresProviderSecretCleanupQueue} from "./postgres-provider-secret-cleanup-queue.mjs";
const userId="11111111-1111-4111-8111-111111111111";
const jobId="22222222-2222-4222-8222-222222222222";
const secretRef="33333333-3333-4333-8333-333333333333";
test("lists only dead-letter metadata for a validated owner",async()=>{
 let call;
 const queue=new PostgresProviderSecretCleanupQueue({pool:{async query(sql,values){call={sql,values};return {rows:[{id:jobId,provider_id:"openai",reason:"replaced_secret",attempts:8,last_error_code:"secret_delete_failed",available_at:"2026-12-14T00:00:00Z",created_at:"2026-12-13T00:00:00Z"}]};}}});
 const rows=await queue.listDeadLetter({userId,limit:20});
 assert.deepEqual(call.values,[userId,20]);assert.match(call.sql,/user_id=\$1 AND status='dead_letter'/);
 assert.equal(rows[0].providerId,"openai");assert.equal("secretRef" in rows[0],false);
});
test("rejects invalid owner and limit before database access",async()=>{
 let called=false;const queue=new PostgresProviderSecretCleanupQueue({pool:{async query(){called=true;return {rows:[]};}}});
 await assert.rejects(()=>queue.listDeadLetter({userId:"bad"}),/UUID/);
 await assert.rejects(()=>queue.listDeadLetter({userId,limit:101}),/limit/);assert.equal(called,false);
});
test("requeues only a dead-letter job owned by the authenticated user",async()=>{
 let call;const queue=new PostgresProviderSecretCleanupQueue({pool:{async query(sql,values){call={sql,values};return {rows:[{id:jobId}]};}}});
 assert.equal(await queue.retryDeadLetter({userId,jobId}),true);
 assert.deepEqual(call.values,[userId,jobId]);assert.match(call.sql,/user_id=\$1 AND id=\$2 AND status='dead_letter'/);
 assert.match(call.sql,/attempts=0/);assert.match(call.sql,/lease_until=NULL/);
});
test("rejects malformed job id before database access",async()=>{
 let called=false;const queue=new PostgresProviderSecretCleanupQueue({pool:{async query(){called=true;return {rows:[]};}}});
 await assert.rejects(()=>queue.retryDeadLetter({userId,jobId:"bad"}),/UUID/);assert.equal(called,false);
});
