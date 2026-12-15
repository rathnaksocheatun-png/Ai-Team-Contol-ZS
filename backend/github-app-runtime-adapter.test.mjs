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
test("exposes only read-only repository content access using an immutable commit ref",async()=>{
 let called;const adapter=createGitHubAppRuntimeAdapter({appSlug:"sample-app",async createAppClient(){return{async getInstallation(){return{data:{id:1,account:{id:2,login:"owner",type:"User"}}};}};},async createInstallationClient(){return{rest:{repos:{async getContent(args){called=args;return{data:{type:"file",path:"src/a.mjs",size:1,encoding:"base64",content:"eA=="}};}}},async listRepositories(){return{data:[]};}};}});
 const client=await adapter.createInstallationClient({installationId:"77"});const result=await client.getRepositoryContent({owner:"owner",repo:"repo",path:"src/a.mjs",ref:"a".repeat(40)});
 assert.equal(result.data.content,"eA==");assert.deepEqual(called,{owner:"owner",repo:"repo",path:"src/a.mjs",ref:"a".repeat(40)});
 await assert.rejects(()=>client.getRepositoryContent({owner:"owner",repo:"repo",path:"src/a.mjs",ref:"main"}),/invalid/);
});
test("requires configured app identity and maintained SDK factories",()=>{assert.throws(()=>createGitHubAppRuntimeAdapter({}),/slug/);assert.throws(()=>createGitHubAppRuntimeAdapter({appSlug:"app"}),/SDK client factories/);});

test("exposes bounded read-only branch resolution and directory listing at immutable commits", async () => {
 const calls=[];
 const adapter=createGitHubAppRuntimeAdapter({appSlug:"sample-app",async createAppClient(){return{async getInstallation(){return{data:{id:1,account:{id:2,login:"owner",type:"User"}}};}};},async createInstallationClient(){return{
  rest:{repos:{
   async getBranch(args){calls.push(["branch",args]);return{data:{commit:{sha:"b".repeat(40)}}};},
   async getContent(args){calls.push(["directory",args]);return{data:[{type:"dir",path:"src/components"},{type:"file",path:"src/app.mjs"}]};}
  }},
  async listRepositories(){return{data:[]};}
 };}});
 const client=await adapter.createInstallationClient({installationId:"77"});
 const branch=await client.getRepositoryBranch({owner:"owner",repo:"repo",branch:"main"});
 assert.equal(branch.data.commit.sha,"b".repeat(40));
 const directory=await client.getRepositoryDirectory({owner:"owner",repo:"repo",path:"src",ref:"b".repeat(40)});
 assert.equal(directory.data.length,2);
 assert.deepEqual(calls,[["branch",{owner:"owner",repo:"repo",branch:"main"}],["directory",{owner:"owner",repo:"repo",path:"src",ref:"b".repeat(40)}]]);
 await assert.rejects(()=>client.getRepositoryDirectory({owner:"owner",repo:"repo",path:"../private",ref:"b".repeat(40)}),/invalid/);
});

test("uses an explicit empty path for the repository root contents request", async () => {
 let called;
 const adapter=createGitHubAppRuntimeAdapter({appSlug:"sample-app",async createAppClient(){return{async getInstallation(){return{data:{id:1,account:{id:2,login:"owner",type:"User"}}};}};},async createInstallationClient(){return{rest:{repos:{async getContent(args){called=args;return{data:[]};}}},async listRepositories(){return{data:[]};}};}});
 const client=await adapter.createInstallationClient({installationId:"77"});
 await client.getRepositoryDirectory({owner:"owner",repo:"repo",path:"",ref:"c".repeat(40)});
 assert.deepEqual(called,{owner:"owner",repo:"repo",path:"",ref:"c".repeat(40)});
});
