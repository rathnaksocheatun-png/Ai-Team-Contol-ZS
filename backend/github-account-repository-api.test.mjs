import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubAccountRepositoryApi } from "./github-account-repository-api.mjs";

function fixture() {
 const calls=[]; const account={id:"acct-1",userId:"user-1",installationId:"12345",login:"sample-owner",accountType:"Organization",connectedAt:"2026-01-01T00:00:00Z",revokedAt:null};
 const api=createGitHubAccountRepositoryApi({
  accountStore:{async listForUser(userId,limit){calls.push(["list",userId,limit]);return userId==="user-1"?[account]:[];},async getForUser(userId,id){calls.push(["get",userId,id]);return userId==="user-1"&&id==="acct-1"?account:null;}},
  async createInstallationClient({userId,account:row}){calls.push(["client",userId,row.id]);return{async listRepositories({perPage}){calls.push(["repos",perPage]);return[{id:77,full_name:"sample-owner/project",private:true,default_branch:"main"}];}};}
 });return{api,calls};
}
test("lists only accounts belonging to the authenticated user and excludes installation secrets",async()=>{
 const{api,calls}=fixture();const r=await api.listAccounts({auth:{userId:"user-1"}});
 assert.equal(r.status,200);assert.equal(r.body.accounts.length,1);assert.equal(r.body.accounts[0].login,"sample-owner");
 assert.equal(JSON.stringify(r.body).includes("installationId"),false);assert.deepEqual(calls[0],["list","user-1",100]);
});
test("lists repositories only through the selected account's installation",async()=>{
 const{api,calls}=fixture();const r=await api.listRepositories({auth:{userId:"user-1"},params:{accountId:"acct-1"}});
 assert.equal(r.status,200);assert.deepEqual(r.body.repositories,[{id:"77",fullName:"sample-owner/project",private:true,defaultBranch:"main"}]);
 assert.deepEqual(calls.slice(0,2),[["get","user-1","acct-1"],["client","user-1","acct-1"]]);
});
test("does not disclose another user's GitHub account",async()=>{
 const{api,calls}=fixture();const r=await api.listRepositories({auth:{userId:"attacker"},params:{accountId:"acct-1"}});
 assert.equal(r.status,404);assert.equal(calls.some(x=>x[0]==="client"),false);
});
test("rejects revoked accounts and invalid GitHub repository records",async()=>{
 const revoked={id:"acct-1",login:"sample-owner",accountType:"User",connectedAt:"now",revokedAt:"now"};
 const api=createGitHubAccountRepositoryApi({accountStore:{async listForUser(){return[];},async getForUser(){return revoked;}},async createInstallationClient(){throw Error("must not reach GitHub");}});
 assert.equal((await api.listRepositories({auth:{userId:"user-1"},params:{accountId:"acct-1"}})).status,404);
 const malformed=createGitHubAccountRepositoryApi({accountStore:{async listForUser(){return[];},async getForUser(){return{id:"x",login:"owner",accountType:"User",connectedAt:"now"};}},async createInstallationClient(){return{async listRepositories(){return[{id:0,full_name:"bad name",default_branch:""}];}};}});
 await assert.rejects(malformed.listRepositories({auth:{userId:"user-1"},params:{accountId:"acct-1"}}),/invalid repository/);
});
test("requires verified user identity and rejects malformed identifiers",async()=>{
 const{api}=fixture();await assert.rejects(api.listAccounts({}),/Authenticated user/);
 await assert.rejects(api.listRepositories({auth:{userId:"user-1"},params:{accountId:""}}),/GitHub account id/);
});
