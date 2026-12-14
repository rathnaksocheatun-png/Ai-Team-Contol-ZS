import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubApiClient } from "../web/github-selector-client.mjs";
test("GitHub selector requests same-origin accounts and repositories without credentials in browser", async () => {
 const calls=[];
 const client=createGitHubApiClient(async(url,options)=>{calls.push({url,options});return{ok:true,status:200,async json(){return url.endsWith("/accounts")?{accounts:[{id:"42",login:"example"}]}:{repositories:[{id:"7",fullName:"example/site"}]};}};});
 assert.equal((await client.listAccounts()).accounts[0].login,"example");
 assert.equal((await client.listRepositories("42")).repositories[0].fullName,"example/site");
 assert.equal(calls[0].options.credentials,"same-origin");
 assert.equal(calls[1].url,"/api/github/accounts/42/repositories");
 assert.equal(JSON.stringify(calls).includes("token"),false);
});
test("GitHub selector validates account identifiers and uses DELETE for disconnect", async()=>{
 const calls=[];const client=createGitHubApiClient(async(url,options)=>{calls.push({url,options});return{ok:true,status:200,async json(){return url==="/auth/csrf"?{csrfToken:"C".repeat(43)}:{disconnected:true};}};});
 assert.throws(()=>client.listRepositories("../other"),/Invalid GitHub account/);
 await client.disconnect("acct_1");
 assert.equal(calls[0].url,"/auth/csrf");
 assert.equal(calls[1].options.method,"DELETE");
 assert.equal(calls[1].url,"/api/github/accounts/acct_1");
 assert.equal(calls[1].options.headers["X-CSRF-Token"],"C".repeat(43));
});
test("GitHub selector turns unavailable server responses into safe messages",async()=>{
 const client=createGitHubApiClient(async()=>({ok:false,status:503,async json(){return{error:"secret-internal-detail"};}}));
 await assert.rejects(()=>client.listAccounts(),/not configured on the server/);
});
