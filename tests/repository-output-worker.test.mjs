import test from "node:test";
import assert from "node:assert/strict";
import { createRepositoryOutputWorker } from "../backend/workers/repository-output-worker.mjs";
const taskId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",digest="c".repeat(64);
test("repository output worker only publishes private artifacts bound to an approved task version",async()=>{
 const calls=[];
 const worker=createRepositoryOutputWorker({
  taskStore:{async get(owner,id){return owner==="github:1"&&id===taskId?{status:"approved",taskVersion:5,approvalDigest:digest,githubAccountId:"1",repository:"acme/app"}:null;}},
  artifactStore:{async getForTask(input){return{...input,ownerId:input.ownerId,taskId:input.taskId,taskVersion:input.taskVersion,title:"Approved output",summary:"Reviewed",files:[{path:"index.html",content:"ok"}]};}},
  repositoryWorkflow:{async createPullRequest(input){calls.push(input);return{pullRequestNumber:3};}}
 });
 const result=await worker.publishApprovedTask({ownerId:"github:1",taskId,taskVersion:5,approvalDigest:digest});
 assert.equal(result.pullRequestNumber,3);assert.equal(calls[0].files[0].path,"index.html");
});
test("repository output worker refuses stale approvals before artifact access",async()=>{
 let artifactCalls=0;
 const worker=createRepositoryOutputWorker({
  taskStore:{async get(){return{status:"approved",taskVersion:5,approvalDigest:digest};}},
  artifactStore:{async getForTask(){artifactCalls++;return null;}},
  repositoryWorkflow:{async createPullRequest(){throw Error("must not run");}}
 });
 await assert.rejects(()=>worker.publishApprovedTask({ownerId:"github:1",taskId,taskVersion:4,approvalDigest:digest}),/approved task/);
 assert.equal(artifactCalls,0);
});
