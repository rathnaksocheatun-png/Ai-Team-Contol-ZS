import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createGithubBranchFileChangePlanner} from "./github-branch-file-change-planner.mjs";
import {createGithubTaskChangePlanVerifier} from "./github-task-change-plan-verifier.mjs";

const ownerId="11111111-1111-4111-8111-111111111111";
const accountId="22222222-2222-4222-8222-222222222222";
const taskId="33333333-3333-4333-8333-333333333333";
const baseSha="a".repeat(40),baseBytes=Buffer.from("existing source");
const baseDigest=createHash("sha256").update(baseBytes).digest("hex");
const planner=createGithubBranchFileChangePlanner();
function makePlan(){
 return planner.plan({taskId,selectedAccountId:accountId,
  repository:{accountId,repositoryId:"repo-293",fullName:"owner/repo"},
  expectedRepository:{accountId,repositoryId:"repo-293",fullName:"owner/repo"},
  baseRef:"main",baseSha,
  changes:[
   {operation:"update",path:"src/existing.js",contentSha256:"b".repeat(64),baseContentSha256:baseDigest,bytes:20,baseExists:true},
   {operation:"create",path:"src/new.js",contentSha256:"c".repeat(64),bytes:12,baseExists:false}
  ]});
}
function makeVerifier({branchSha=baseSha,updateBytes=baseBytes,createExists=false,revokedAt=null,repository=true,readError=null}={}){
 const plan=makePlan();
 const task={githubAccountId:accountId,repositoryId:"repo-293",repositoryFullName:"owner/repo"};
 const stored={userId:ownerId,taskId,plan};
 const client={
  async getRepositoryBranch(){return{data:{commit:{sha:branchSha}}};},
  async getRepositoryContent({path}){
   if(readError)throw readError;
   if(path==="src/existing.js")return{data:{type:"file",path,size:updateBytes.length,encoding:"base64",content:updateBytes.toString("base64")}};
   if(path==="src/new.js"){
    if(createExists)return{data:{type:"file",path,size:1,encoding:"base64",content:"eA=="}};
    const error=new Error("not found");error.status=404;throw error;
   }
  }
 };
 const verifier=createGithubTaskChangePlanVerifier({
  taskStore:{async getForUser(user,id){return user===ownerId&&id===taskId?task:null;}},
  changePlanStore:{async getForUser({userId,taskId:requestedTaskId}){return userId===ownerId&&requestedTaskId===taskId?stored:null;}},
  accountStore:{async getForUser(){return revokedAt?{revokedAt}:{revokedAt:null};}},
  accountApi:{async listRepositories(){return{status:200,body:{repositories:repository?[{id:"repo-293",fullName:"owner/repo"}]:[]}};}},
  createInstallationClient:async()=>client,
  now:()=>new Date("2026-12-17T00:00:00Z")
 });
 return{verifier,plan};
}
test("verifies branch head and exact base file state without returning file content",async()=>{
 const {verifier,plan}=makeVerifier();
 const result=await verifier.verify({userId:ownerId,taskId});
 assert.equal(result.taskId,taskId);assert.equal(result.planDigest,plan.planDigest);assert.equal(result.manifestDigest,plan.manifestDigest);
 assert.equal(result.baseSha,baseSha);assert.equal(result.expiresAt,"2026-12-17T00:10:00.000Z");
 assert.equal(Object.hasOwn(result,"files"),false);
});
test("rejects a branch that moved from the immutable planned base",async()=>{
 const {verifier}=makeVerifier({branchSha:"d".repeat(40)});
 assert.equal(await verifier.verify({userId:ownerId,taskId}),null);
});
test("rejects an updated file whose base content digest changed",async()=>{
 const {verifier}=makeVerifier({updateBytes:Buffer.from("different source")});
 assert.equal(await verifier.verify({userId:ownerId,taskId}),null);
});
test("rejects create operations when the path already exists",async()=>{
 const {verifier}=makeVerifier({createExists:true});
 assert.equal(await verifier.verify({userId:ownerId,taskId}),null);
});
test("rejects revoked accounts, repositories no longer available, and foreign owners",async()=>{
 const revoked=makeVerifier({revokedAt:"2026-12-16T00:00:00Z"}).verifier;
 const unavailable=makeVerifier({repository:false}).verifier;
 assert.equal(await revoked.verify({userId:ownerId,taskId}),null);
 assert.equal(await unavailable.verify({userId:ownerId,taskId}),null);
 assert.equal(await makeVerifier().verifier.verify({userId:"44444444-4444-4444-8444-444444444444",taskId}),null);
});
test("fails closed with a generic error when GitHub cannot verify the base file",async()=>{
 const {verifier}=makeVerifier({readError:new Error("private GitHub response details")});
 await assert.rejects(verifier.verify({userId:ownerId,taskId}),/GitHub base file verification is unavailable/);
});
