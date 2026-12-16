import test from "node:test";
import assert from "node:assert/strict";
import {mountGithubApprovalReview} from "./github-approval-review.mjs";

class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.textContent="";this.hidden=false;this.disabled=false;this.className="";}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=[...children];}
 addEventListener(name,callback){this.listeners[name]=callback;}
 async click(){return this.listeners.click?.();}
}
function find(root,predicate){if(predicate(root))return root;for(const child of root.children??[]){const found=find(child,predicate);if(found)return found;}return null;}
function textContent(root){return [root.textContent,...(root.children??[]).map(textContent)].join(" ");}
const taskId="11111111-1111-4111-8111-111111111111";
const preview={taskId,accountId:"account-preview",repositoryId:"repo-preview",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64),changes:[{operation:"create",path:"src/preview.js",contentSha256:"d".repeat(64),baseContentSha256:null,bytes:10}],totalFiles:1,totalBytes:10,expiresAt:"2030-01-01T00:10:00.000Z"};
const serverReview={...preview,accountId:"server-account",repositoryId:"server-repo",changes:[{operation:"update",path:"src/server-verified.js",contentSha256:"e".repeat(64),baseContentSha256:"f".repeat(64),bytes:42}],totalBytes:42};
test("shows the server-returned exact manifest and confirms only its task challenge",async()=>{
 const previous={document:globalThis.document,fetch:globalThis.fetch,confirm:globalThis.confirm};
 const calls=[],root=new Element("root");let completed=null;
 globalThis.document={createElement:tag=>new Element(tag)};
 globalThis.confirm=()=>true;
 globalThis.fetch=async(path,options={})=>{
  calls.push({path,options});
  if(path==="/auth/csrf")return{ok:true,json:async()=>({csrfToken:"csrf-test"})};
  if(path==="/api/github/write-approvals/confirmation")return{ok:true,json:async()=>({challenge:{id:"challenge-1",token:"token-1",review:serverReview}})};
  if(path==="/api/github/write-approvals/confirmation/confirm")return{ok:true,json:async()=>({approval:{id:"approval-1"}})};
  throw new Error("Unexpected URL");
 };
 try{
  mountGithubApprovalReview({root,review:preview,onComplete:value=>{completed=value;}});
  const prepare=find(root,e=>e.tagName==="button"&&e.textContent==="Prepare server review");
  await prepare.click();
  const rendered=textContent(root);
  assert.ok(rendered.includes("src/server-verified.js"));
  assert.ok(rendered.includes("Base SHA-256: "+ "f".repeat(64)));
  assert.ok(!rendered.includes("src/preview.js"));
  const prepareCall=calls.find(x=>x.path==="/api/github/write-approvals/confirmation");
  assert.deepEqual(JSON.parse(prepareCall.options.body),{taskId});
  const confirm=find(root,e=>e.tagName==="button"&&e.textContent==="Confirm approval");
  assert.equal(confirm.hidden,false);await confirm.click();
  const confirmCall=calls.find(x=>x.path==="/api/github/write-approvals/confirmation/confirm");
  assert.deepEqual(JSON.parse(confirmCall.options.body),{challengeId:"challenge-1",token:"token-1"});
  assert.deepEqual(completed,{id:"approval-1"});
 }finally{
  globalThis.document=previous.document;globalThis.fetch=previous.fetch;globalThis.confirm=previous.confirm;
 }
});
test("rejects previews without a bounded, digest-bound exact file manifest",()=>{
 const previous=globalThis.document;globalThis.document={createElement:tag=>new Element(tag)};
 try{
  const root=new Element("root");
  assert.throws(()=>mountGithubApprovalReview({root,review:{...preview,changes:[]}}),/valid approval task preview/);
  assert.throws(()=>mountGithubApprovalReview({root,review:{...preview,changes:[{...preview.changes[0],path:"../secret"}]}}),/valid approval task preview/);
 }finally{globalThis.document=previous;}
});
