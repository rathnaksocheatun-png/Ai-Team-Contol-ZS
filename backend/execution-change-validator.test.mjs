import test from "node:test";
import assert from "node:assert/strict";
import {validateProposedChanges} from "./execution-change-validator.mjs";

test("accepts bounded text-only add and update changes",()=>{
 const r=validateProposedChanges([{path:"src/app.mjs",action:"update",content:"export const value = 1;\n"},{path:"README.md",action:"add",content:"# Project\n"}]);
 assert.equal(r.fileCount,2);assert.equal(r.requiresHumanReview,true);assert.equal(r.githubWritesEnabled,false);
});
test("rejects traversal, absolute paths, backslashes and duplicate paths",()=>{
 for(const path of ["../secret.txt","/etc/passwd","src/../../x","src\\app.js"])
  assert.throws(()=>validateProposedChanges([{path,action:"add",content:"x"}]));
 assert.throws(()=>validateProposedChanges([{path:"a.txt",action:"add",content:"x"},{path:"a.txt",action:"update",content:"y"}]),/duplicate/);
});
test("rejects credential, workflow, generated and private-key paths",()=>{
 for(const path of [".env",".env.production","secrets/token.txt",".github/workflows/ci.yml",".git/config","src/id_rsa","node_modules/pkg/a.js"])
  assert.throws(()=>validateProposedChanges([{path,action:"add",content:"x"}]));
});
test("rejects deletes, symlinks, executable files, binary content and secrets",()=>{
 assert.throws(()=>validateProposedChanges([{path:"src/a.js",action:"delete",content:""}]));
 assert.throws(()=>validateProposedChanges([{path:"src/a.js",action:"add",mode:"120000",content:"x"}]));
 assert.throws(()=>validateProposedChanges([{path:"src/a.js",action:"add",content:"a\0b"}]));
 assert.throws(()=>validateProposedChanges([{path:"src/a.js",action:"add",content:"-----BEGIN PRIVATE KEY-----"}]));
 assert.throws(()=>validateProposedChanges([{path:"src/a.js",action:"add",content:"API_KEY=abcdefghijklmnop123456"}]));
 assert.throws(()=>validateProposedChanges([{path:"src/a.js",action:"add",content:"prefix ghp_abcdefghijklmnopqrstuvwxyz"}]));
});
test("enforces file count, per-file size and total size limits",()=>{
 assert.throws(()=>validateProposedChanges(Array.from({length:21},(_,i)=>({path:"f"+i+".txt",action:"add",content:"x"}))));
 assert.throws(()=>validateProposedChanges([{path:"large.txt",action:"add",content:"x".repeat(65537)}]));
 const many=Array.from({length:5},(_,i)=>({path:"f"+i+".txt",action:"add",content:"x".repeat(60000)}));
 assert.throws(()=>validateProposedChanges(many));
});
test("rejects nested Git metadata and workflow paths",()=>{
 for(const path of ["src/.git/config","packages/demo/.github/workflows/release.yml",".gitmodules","src/.GIT/config","src/.GitHub/actions/build.yml"])
  assert.throws(()=>validateProposedChanges([{path,action:"add",content:"x"}]));
});
test("rejects control characters, trailing dot or space, and platform-reserved names",()=>{
 for(const path of ["src/bad\nname.js","src/trailing./file.js","src/trailing /file.js","src/CON.txt","src/nul","src/LPT1.log"])
  assert.throws(()=>validateProposedChanges([{path,action:"add",content:"x"}]));
});
test("keeps the validator non-activating after accepting safe paths",()=>{
 const r=validateProposedChanges([{path:"src/components/Button.jsx",action:"add",content:"export default function Button() {}"}]);
 assert.equal(r.githubWritesEnabled,false);assert.equal(r.requiresHumanReview,true);
 assert.equal(Object.isFrozen(r),true);assert.equal(Object.isFrozen(r.files),true);
});
