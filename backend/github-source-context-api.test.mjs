import test from "node:test";
import assert from "node:assert/strict";
import {createGitHubSourceContextApi} from "./github-source-context-api.mjs";
const account={id:"acct-1",userId:"user-1",installationId:"77",revokedAt:null};
const repo={id:"123",fullName:"owner/project",private:true,defaultBranch:"main"};
const contentText="export const answer = 42;";const b64=Buffer.from(contentText).toString("base64");
function fixture({owner="user-1",accountRow=account,repository=repo,file={type:"file",path:"src/app.mjs",size:Buffer.byteLength(contentText),encoding:"base64",content:b64}}={}){
 const calls=[];const api=createGitHubSourceContextApi({
  accountStore:{async getForUser(userId,id){calls.push(["account",userId,id]);return userId===owner&&id==="acct-1"?accountRow:null;}},
  accountApi:{async listRepositories({auth,params}){calls.push(["repos",auth.userId,params.accountId]);return{status:200,body:{repositories:[repository]}};}},
  async createInstallationClient({userId,account:row}){calls.push(["client",userId,row.id]);return{async getRepositoryContent(args){calls.push(["file",args]);return{data:file};}};}
 });return{api,calls};
}
const request={auth:{userId:"user-1"},params:{accountId:"acct-1",repositoryId:"123"},body:{repositoryFullName:"owner/project",ref:"a".repeat(40),selectedPaths:["src/app.mjs"],acknowledgedSourceSharing:true}};
test("reads only explicitly selected files through the authenticated installation and returns a preview, never provider execution",async()=>{
 const{api,calls}=fixture();const r=await api.preview(request);assert.equal(r.status,200);assert.equal(r.body.context.files[0].content,contentText);
 assert.equal(r.body.policy.providerCallsEnabled,false);assert.equal(r.body.policy.githubWritesEnabled,false);assert.equal(r.body.policy.persisted,false);
 assert.deepEqual(calls[3],["file",{owner:"owner",repo:"project",path:"src/app.mjs",ref:"a".repeat(40)}]);
});
test("rejects a foreign or revoked account before creating an installation client",async()=>{
 const f=fixture({owner:"another-user"});assert.equal((await f.api.preview(request)).status,404);assert.equal(f.calls.some(x=>x[0]==="client"),false);
 const revoked=fixture({accountRow:{...account,revokedAt:"now"}});assert.equal((await revoked.api.preview(request)).status,404);
});
test("rejects repositories not available through the selected installation",async()=>{const f=fixture({repository:{...repo,id:"999"}});const r=await f.api.preview(request);assert.equal(r.status,403);assert.equal(f.calls.some(x=>x[0]==="file"),false);});
test("requires immutable ref and explicit source-sharing acknowledgement",async()=>{const f=fixture();assert.equal((await f.api.preview({...request,body:{...request.body,ref:"main"}})).status,400);assert.equal((await f.api.preview({...request,body:{...request.body,acknowledgedSourceSharing:false}})).status,400);});
test("rejects symlinks, oversized files, and invalid base64 responses",async()=>{
 const symlink=fixture({file:{type:"symlink",path:"src/app.mjs",size:6,encoding:"base64",content:"dGFyZ2V0"}});assert.equal((await symlink.api.preview(request)).status,400);
 const large=fixture({file:{type:"file",path:"src/app.mjs",size:32769,encoding:"base64",content:b64}});assert.equal((await large.api.preview(request)).status,413);
 const malformed=fixture({file:{type:"file",path:"src/app.mjs",size:4,encoding:"base64",content:"%%%"} });assert.equal((await malformed.api.preview(request)).status,400);
});
test("rejects unsafe paths before issuing any GitHub content request",async()=>{const f=fixture();const r=await f.api.preview({...request,body:{...request.body,selectedPaths:["../secrets.json"]}});assert.equal(r.status,400);assert.equal(f.calls.some(x=>x[0]==="file"),false);});
test("does not read more than twelve files",async()=>{const f=fixture();const paths=Array.from({length:13},(_,i)=>"src/"+i+".mjs");const r=await f.api.preview({...request,body:{...request.body,selectedPaths:paths}});assert.equal(r.status,400);assert.equal(f.calls.some(x=>x[0]==="file"),false);});
test("fails closed when installation adapter lacks read-only content method",async()=>{
 const api=createGitHubSourceContextApi({accountStore:{getForUser:async()=>account},accountApi:{listRepositories:async()=>({status:200,body:{repositories:[repo]}})},createInstallationClient:async()=>({})});
 assert.equal((await api.preview(request)).status,503);
});