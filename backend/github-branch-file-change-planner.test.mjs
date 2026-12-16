import test from "node:test";
import assert from "node:assert/strict";
import {createGithubBranchFileChangePlanner,deriveGithubTaskBranchName} from "./github-branch-file-change-planner.mjs";

const sha="a".repeat(64),baseSha="b".repeat(40);
const repo={accountId:"account-1",repositoryId:"repo-42",fullName:"rathnaksocheatun-png/Ai-Team-Contol-ZS"};
const changes=[
 {operation:"update",path:"backend/app.mjs",contentSha256:sha,baseContentSha256:"d".repeat(64),bytes:120,baseExists:true,kind:"file",contentEncoding:"utf-8"},
 {operation:"create",path:"backend/new-module.mjs",contentSha256:"c".repeat(64),bytes:80,baseExists:false,kind:"file"}
];
function input(patch={}){return{taskId:"task-224",selectedAccountId:"account-1",repository:repo,expectedRepository:repo,baseRef:"phase-223-github-write-executor-safety-layer",baseSha,changes,...patch};}
const planner=createGithubBranchFileChangePlanner();

test("derives deterministic, normalized branch names from safe task identifiers",()=>{
 assert.equal(deriveGithubTaskBranchName("Task_224:Build"),"ai-task-task-224-build");
 assert.equal(deriveGithubTaskBranchName("task-224"),"ai-task-task-224");
 assert.throws(()=>deriveGithubTaskBranchName("../inject"),/invalid task id/);
 assert.throws(()=>deriveGithubTaskBranchName("bad task"),/invalid task id/);
});
test("creates a deterministic dry-run plan bound to selected account, repository and immutable base",()=>{
 const first=planner.plan(input()),second=planner.plan(input());
 assert.equal(first.branchName,"ai-task-task-224");
 assert.equal(first.planDigest,second.planDigest);
 assert.equal(first.manifestDigest,second.manifestDigest);
 assert.equal(first.identity.repositoryId,"repo-42");
 assert.equal(first.identity.baseSha,baseSha);
 assert.equal(first.totalFiles,2);assert.equal(first.totalBytes,200);
 assert.equal(first.mode,"dry-run-only");
 assert.equal(first.githubWritesEnabled,false);assert.equal(first.providerCallsEnabled,false);
 assert.equal(first.workersEnabled,false);assert.equal(first.mergeEnabled,false);assert.equal(first.deploymentEnabled,false);
});
test("rejects account, repository and base identity mismatches",()=>{
 for(const patch of [
  {selectedAccountId:"account-evil"},
  {repository:{...repo,accountId:"account-evil"}},
  {repository:{...repo,repositoryId:"repo-other"}},
  {expectedRepository:{...repo,repositoryId:"repo-other"}},
  {expectedRepository:{...repo,fullName:"someone-else/private-repo"}},
  {expectedRepository:{...repo,accountId:"account-evil"}},
  {repository:{...repo,fullName:"../attacker/repo"}},
  {baseRef:"main..evil"},
  {baseRef:"refs/heads/../main"},
  {baseRef:"feature@{1}"},
  {baseSha:"not-a-commit"}
 ])assert.throws(()=>planner.plan(input(patch)));
});
test("requires a trusted expected repository identity instead of trusting caller repository data",()=>{
 const {expectedRepository,...withoutTrustedSelection}=input();
 assert.throws(()=>planner.plan(withoutTrustedSelection),/trusted expected repository identity/);
});
test("rejects branch collisions without silently selecting another branch",()=>{
 assert.throws(()=>planner.plan(input({existingBranches:["AI-TASK-TASK-224"]})),/already exists/);
});
test("rejects traversal, absolute, ambiguous, protected and platform-reserved paths",()=>{
 const paths=["../secret","/etc/passwd","src//file.mjs","src/./file.mjs","src\\file.mjs",".git/config","src/.github/workflows/a.yml",".env","config/.env.production","src/CON.txt","src/file. "];
 for(const path of paths)assert.throws(()=>planner.plan(input({changes:[{...changes[0],path}]})),undefined,path);
});
test("rejects duplicate and case-conflicting paths",()=>{
 assert.throws(()=>planner.plan(input({changes:[changes[0],{...changes[1],operation:"update",path:"BACKEND/APP.MJS",baseExists:true}]})),/case-conflicting/);
 assert.throws(()=>planner.plan(input({changes:[changes[0],{...changes[0]}]})),/case-conflicting/);
});
test("permits only create and update with correct immutable base existence",()=>{
 for(const patch of [
  {operation:"delete"},
  {operation:"rename"},
  {baseExists:false},
  {operation:"create",baseExists:true},
  {operation:"update",baseExists:false},
  {operation:"update",baseContentSha256:undefined},
  {operation:"create",baseExists:false,baseContentSha256:"d".repeat(64)}
 ])assert.throws(()=>planner.plan(input({changes:[{...changes[0],...patch}]})));
});
test("rejects symlinks, submodules, binary content and invalid digest/size",()=>{
 for(const patch of [
  {isSymlink:true},{isSubmodule:true},{mode:"120000"},{mode:"160000"},
  {contentEncoding:"base64"},{kind:"binary"},{contentSha256:"bad"},
  {bytes:-1},{bytes:256*1024+1}
 ])assert.throws(()=>planner.plan(input({changes:[{...changes[0],...patch}]})));
});
test("enforces file-count, per-file and aggregate size limits",()=>{
 assert.throws(()=>planner.plan(input({changes:Array.from({length:21},(_,i)=>({...changes[0],path:"src/file-"+i+".mjs"}))})),/exceeds the limit/);
 assert.throws(()=>planner.plan(input({changes:[{...changes[0],bytes:256*1024+1}]})),/byte count/);
 assert.throws(()=>planner.plan(input({changes:Array.from({length:5},(_,i)=>({...changes[0],path:"src/file-"+i+".mjs",bytes:220*1024}))})),/total file payload/);
});
test("rejects invalid existing branch catalog",()=>{
 assert.throws(()=>planner.plan(input({existingBranches:[null]})),/existing branch list/);
});
