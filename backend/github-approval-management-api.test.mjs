import test from "node:test";
import assert from "node:assert/strict";
import {createGithubApprovalManagementApi} from "./github-approval-management-api.mjs";
const digest="a".repeat(64),sha="b".repeat(40),expiresAt="2030-01-01T00:10:00.000Z";
function setup({identity={userId:"owner-1"},failAuth=false}={}){
 const calls=[];const record={id:"approval-1",userId:"owner-1",accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:sha,planDigest:digest,manifestDigest:digest,scopes:["contents:write","pull_requests:write"],status:"approved",createdAt:"2030-01-01T00:00:00.000Z",expiresAt};
 const store={async createApproval(v){calls.push(["create",v]);return record;},async getForUser(v){calls.push(["get",v]);return v.userId==="owner-1"?record:null;},async revoke(v){calls.push(["revoke",v]);return v.userId==="owner-1";}};
 const api=createGithubApprovalManagementApi({store,authenticate:async()=>{if(failAuth)throw Error("no auth");return identity;}});
 return{api,calls};
}
const body={accountId:"account-1",repositoryId:"repo-1",baseRef:"main",baseSha:sha,planDigest:digest,manifestDigest:digest,scopes:["contents:write","pull_requests:write"],expiresAt};
test("legacy direct create is disabled and cannot bypass explicit confirmation",async()=>{
 const{api,calls}=setup();const r=await api.create({body:{...body,userId:"attacker"}});
 assert.equal(r.status,409);assert.equal(r.body.error,"explicit_confirmation_required");
 assert.equal(calls.some(x=>x[0]==="create"),false);
});
test("rejects unauthenticated callers",async()=>{
 const{api,calls}=setup({failAuth:true});
 assert.equal((await api.create({body})).status,401);
 assert.equal((await api.get({params:{approvalId:"approval-1"}})).status,401);
 assert.equal((await api.revoke({params:{approvalId:"approval-1"}})).status,401);
 assert.equal(calls.length,0);
});
test("returns owner-scoped status and hides another owner's record",async()=>{
 const{api,calls}=setup();assert.equal((await api.get({params:{approvalId:"approval-1"}})).status,200);
 assert.equal(calls[0][1].userId,"owner-1");
 const other=setup({identity:{userId:"owner-2"}});
 assert.equal((await other.api.get({params:{approvalId:"approval-1"}})).status,404);
});
test("revokes only within authenticated owner scope",async()=>{
 const{api,calls}=setup();const r=await api.revoke({params:{approvalId:"approval-1"}});
 assert.equal(r.status,200);assert.deepEqual(calls[0],["revoke",{approvalId:"approval-1",userId:"owner-1"}]);
 const other=setup({identity:{userId:"owner-2"}});
 assert.equal((await other.api.revoke({params:{approvalId:"approval-1"}})).status,404);
});
test("fails closed on invalid ids",async()=>{
 const{api,calls}=setup();assert.equal((await api.get({params:{approvalId:"../other"}})).status,400);
 assert.equal(calls.length,0);
});
