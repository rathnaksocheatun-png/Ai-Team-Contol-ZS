import test from "node:test";
import assert from "node:assert/strict";
import {ProviderSecretCleanupProcessor} from "./provider-secret-cleanup-processor.mjs";
function setup({referenced=false,failDelete=false}={}){
 const calls={deleted:[],completed:[],attempts:[]},job={id:"job-1",userId:"user-1",providerId:"openai",secretRef:"secret-1",attempts:0};
 const queue={async claimDue(){return [job];},async complete(id){calls.completed.push(id);},async markAttempt(x){calls.attempts.push(x);}};
 const profileStore={async isSecretReferenced(){return referenced;}};
 const vault={async delete(x){if(failDelete)throw Error("private vault error");calls.deleted.push(x);}};
 return {processor:new ProviderSecretCleanupProcessor({queue,profileStore,vault,now:()=>100000}),calls};
}
test("does not delete a secret still referenced and keeps a retry record",async()=>{
 const h=setup({referenced:true});
 assert.deepEqual(await h.processor.processOne(),{processed:true,deleted:false,reason:"still_referenced_retry_scheduled"});
 assert.equal(h.calls.deleted.length,0);
 assert.equal(h.calls.completed.length,0);
 assert.deepEqual(h.calls.attempts[0],{jobId:"job-1",availableAt:"1970-01-01T00:02:10.000Z",errorCode:"secret_still_referenced"});
});
test("passes owner and provider binding to vault deletion",async()=>{const h=setup();assert.deepEqual(await h.processor.processOne(),{processed:true,deleted:true});assert.deepEqual(h.calls.deleted,[{userId:"user-1",providerId:"openai",secretRef:"secret-1"}]);assert.deepEqual(h.calls.completed,["job-1"]);});
test("uses bounded exponential retry and safe error code",async()=>{const h=setup({failDelete:true});assert.deepEqual(await h.processor.processOne(),{processed:true,deleted:false,reason:"retry_scheduled"});assert.equal(h.calls.attempts[0].errorCode,"secret_delete_failed");assert.equal(Date.parse(h.calls.attempts[0].availableAt),130000);});
test("returns safely when no work is due",async()=>{const h=setup();h.processor.queue.claimDue=async()=>[];assert.deepEqual(await h.processor.processOne(),{processed:false,reason:"no_due_job"});});
