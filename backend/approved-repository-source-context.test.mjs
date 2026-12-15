import test from "node:test";
import assert from "node:assert/strict";
import { buildApprovedRepositorySourceContext, SOURCE_CONTEXT_LIMITS } from "./approved-repository-source-context.mjs";

const base = {
 userId:"user-1",githubAccountId:"account-1",repositoryId:"123",repositoryFullName:"owner/project",
 ref:"a".repeat(40),selectedPaths:["src/app.mjs"],files:[{path:"src/app.mjs",type:"file",content:"export const value = 1;"}],
 acknowledgedSourceSharing:true
};

test("builds an immutable owner/account/repository/ref-bound context with per-file hashes",()=>{
 const result=buildApprovedRepositorySourceContext(base);
 assert.equal(result.userId,"user-1");assert.equal(result.ref,"a".repeat(40));
 assert.equal(result.files[0].path,"src/app.mjs");assert.equal(result.files[0].sha256.length,64);
 assert.equal(result.totalBytes,Buffer.byteLength("export const value = 1;"));
 assert.equal(result.contextDigest,buildApprovedRepositorySourceContext(base).contextDigest);
 assert.ok(Object.isFrozen(result));assert.ok(Object.isFrozen(result.files));assert.ok(Object.isFrozen(result.files[0]));
});

test("requires explicit source-sharing acknowledgement",()=>{
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,acknowledgedSourceSharing:false}),/acknowledgement/);
});

test("rejects traversal, absolute paths, duplicate paths, and secret files",()=>{
 for(const path of ["../package.json","/etc/passwd","src/../../secret.js","C:/app.js","src/.env","secrets.json","keys/private.pem","src/id_rsa","secrets/private.json","src/credentials/config.json"]){
  assert.throws(()=>buildApprovedRepositorySourceContext({...base,selectedPaths:[path],files:[{path,type:"file",content:"x"}]}),/invalid|Secret|credential/i);
 }
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,selectedPaths:["src/app.mjs","src/app.mjs"],files:[base.files[0],base.files[0]]}),/Duplicate/);
});

test("rejects unapproved extensions, symlinks, submodules, and binary content",()=>{
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,selectedPaths:["image.png"],files:[{path:"image.png",type:"file",content:"x"}]}),/file type/);
 for(const extra of [{type:"symlink",content:"target",isSymlink:true},{type:"file",content:"x",isSymlink:true},{type:"file",content:"x",isSubmodule:true},{type:"file",content:"a\u0000b"}]){
  assert.throws(()=>buildApprovedRepositorySourceContext({...base,files:[{path:"src/app.mjs",...extra}]}),/Symlinks|Binary/);
 }
});

test("enforces 12-file, 32 KiB per-file, and 128 KiB total limits",()=>{
 const many=Array.from({length:13},(_,i)=>({path:`src/${i}.mjs`,type:"file",content:"x"}));
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,selectedPaths:many.map(x=>x.path),files:many}),/between 1 and 12/);
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,files:[{path:"src/app.mjs",type:"file",content:"x".repeat(SOURCE_CONTEXT_LIMITS.maxFileBytes+1)}]}),/32 KiB/);
 const paths=Array.from({length:5},(_,i)=>`src/${i}.mjs`);
 const files=paths.map(path=>({path,type:"file",content:"x".repeat(32768)}));
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,selectedPaths:paths,files}),/128 KiB/);
});

test("rejects mutable branch refs and mismatched fetched file paths",()=>{
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,ref:"main"}),/immutable commit SHA/);
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,files:[{path:"src/other.mjs",type:"file",content:"x"}]}),/missing/);
});

test("rejects invalid UTF-8 and changes the context digest when selected content changes",()=>{
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,files:[{path:"src/app.mjs",type:"file",content:new Uint8Array([0xff,0xfe])}]}),/Binary or non-UTF-8/);
 const changed=buildApprovedRepositorySourceContext({...base,files:[{path:"src/app.mjs",type:"file",content:"export const value = 2;"}]});
 assert.notEqual(changed.contextDigest,buildApprovedRepositorySourceContext(base).contextDigest);
});
test("does not accept malformed identity or repository bindings",()=>{
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,userId:""}),/userId/);
 assert.throws(()=>buildApprovedRepositorySourceContext({...base,repositoryId:""}),/repositoryId/);
});

test("rejects common embedded credential patterns before source can be shared with an AI provider",()=>{
 for(const content of [
  "-----BEGIN OPENSSH PRIVATE KEY-----",
  "const token = ghp_abcdefghijklmnopqrstuvwxyz0123456789;",
  "const key = AKIA1234567890ABCDEF;",
  "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789",
  'const api_key = "sk_live_example_secret_value_12345";'
 ]){
  assert.throws(()=>buildApprovedRepositorySourceContext({...base,files:[{path:"src/app.mjs",type:"file",content}]}),/Potential credentials/);
 }
});
