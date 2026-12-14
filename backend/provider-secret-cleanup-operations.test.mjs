import test from "node:test";
import assert from "node:assert/strict";
import {ProviderSecretCleanupOperations} from "./provider-secret-cleanup-operations.mjs";
const actor={userId:"11111111-1111-4111-8111-111111111111"};
const sample={id:"22222222-2222-4222-8222-222222222222",providerId:"openai",reason:"replaced_secret",attempts:8,lastErrorCode:"secret_delete_failed",availableAt:"2026-12-14T00:00:00.000Z",createdAt:"2026-12-13T00:00:00.000Z",secretRef:"44444444-4444-4444-8444-444444444444",userId:actor.userId};
function setup(allowed=true){
 const calls={listed:[],retried:[]};
 const queue={async listDeadLetter(x){calls.listed.push(x);return [sample];},async retryDeadLetter(x){calls.retried.push(x);return true;}};
 return {ops:new ProviderSecretCleanupOperations({queue,authorizeAdmin:async()=>allowed}),calls};
}
test("requires injected admin authorization before listing",async()=>{
 const h=setup(false);await assert.rejects(()=>h.ops.listDeadLetter({actor}),/Admin authorization/);assert.equal(h.calls.listed.length,0);
});
test("lists only safe dead-letter metadata for the authenticated owner",async()=>{
 const h=setup();const rows=await h.ops.listDeadLetter({actor,limit:10});
 assert.deepEqual(h.calls.listed,[{userId:actor.userId,limit:10}]);
 assert.equal(rows[0].id,sample.id);assert.equal("secretRef" in rows[0],false);assert.equal("userId" in rows[0],false);
});
test("retries only after admin authorization and passes authenticated owner scope",async()=>{
 const h=setup();assert.deepEqual(await h.ops.retryDeadLetter({actor,jobId:sample.id}),{retried:true});
 assert.deepEqual(h.calls.retried,[{userId:actor.userId,jobId:sample.id}]);
});
test("does not allow missing actor context",async()=>{
 const h=setup();await assert.rejects(()=>h.ops.listDeadLetter({}),/Admin authorization/);assert.equal(h.calls.listed.length,0);
});
