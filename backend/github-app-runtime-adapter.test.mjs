import test from "node:test";
import assert from "node:assert/strict";
import {createGitHubAppRuntimeAdapter} from "./github-app-runtime-adapter.mjs";
test("uses injected GitHub App SDK clients and returns normalized installation metadata",async()=>{
 const calls=[];
 const adapter=createGitHubAppRuntimeAdapter({appSlug:"sample-app",async createAppClient(){return{async getInstallation({installationId}){calls.push(["inspect",installationId]);return{data:{id:123,account:{id:77,login:"sample-org",type:"Organization"}}};}};},async createInstallationClient({installationId}){calls.push(["installation",installationId]);return{async listRepositories({perPage}){return{data:[{id:1,full_name:"sample-org/repo",private:true,default_branch:"main"}]};}};}});
 assert.deepEqual(await adapter.inspectInstallation({installationId:"123"}),{id:"123",accountId:"77",login:"sample-org",accountType:"Organization"});
 const client=await adapter.createInstallationClient({installationId:"123"});
 assert.equal((await client.listRepositories({perPage:100}))[0].full_name,"sample-org/repo");
 assert.deepEqual(calls,[["inspect","123"],["installation","123"]]);
});
test("requires configured app identity and maintained SDK factories",()=>{assert.throws(()=>createGitHubAppRuntimeAdapter({}),/slug/);assert.throws(()=>createGitHubAppRuntimeAdapter({appSlug:"app"}),/SDK client factories/);});
