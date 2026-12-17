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
const serverReview={taskId,accountId:"server-account",repositoryId:"server-repo",baseRef:"main",baseSha:"a".repeat(40),planDigest:"b".repeat(64),manifestDigest:"c".repeat(64),changes:[{operation:"update",path:"src/server-preview.js",contentSha256:"d".repeat(64),baseContentSha256:"e".repeat(64),bytes:32}],totalFiles:1,totalBytes:32,expiresAt:"2030-01-01T00:10:00.000Z"};
const challengeReview={...serverReview,changes:[{operation:"create",path:"src/challenge-verified.js",contentSha256:"f".repeat(64),baseContentSha256:null,bytes:42}],totalBytes:42};
test("loads owner-scoped review, displays challenge manifest, and confirms only the task challenge",async()=>{
 const previous={document:globalThis.document,fetch:globalThis.fetch,confirm:globalThis.confirm};
 const calls=[],root={children:[],textContent:"",replaceChildren(...children){this.children=[...children];},append(...children){this.children.push(...children);}};let completed=null;
 globalThis.document={createElement:tag=>new Element(tag)};
 globalThis.confirm=()=>true;
 globalThis.fetch=async(path,options={})=>{
  calls.push({path,options});
  if(path==="/api/github/write-approvals/review/"+taskId)return{ok:true,json:async()=>({review:serverReview})};
  if(path==="/auth/csrf")return{ok:true,json:async()=>({csrfToken:"csrf-test"})};
  if(path==="/api/github/write-approvals/confirmation")return{ok:true,json:async()=>({challenge:{id:"challenge-1",token:"token-1",review:challengeReview}})};
  if(path==="/api/github/write-approvals/confirmation/confirm")return{ok:true,json:async()=>({approval:{id:"approval-1"}})};
  throw new Error("Unexpected URL");
 };
 try{
  assert.equal(typeof root.replaceChildren,"function");
  mountGithubApprovalReview({root,review:{taskId:"11111111-1111-4111-8111-111111111111"},onComplete:value=>{completed=value;}});
  const load=find(root,e=>e.tagName==="button"&&e.textContent==="Load server review");
  await load.click();
  assert.ok(textContent(root).includes("src/server-preview.js"));
  assert.ok(textContent(root).includes("Base SHA-256: "+ "e".repeat(64)));
  const prepare=find(root,e=>e.tagName==="button"&&e.textContent==="Prepare confirmation");
  await prepare.click();
  const rendered=textContent(root);
  assert.ok(rendered.includes("src/challenge-verified.js"));
  assert.ok(!rendered.includes("src/server-preview.js"));
  const getCall=calls.find(x=>x.path==="/api/github/write-approvals/review/"+taskId);
  assert.equal(getCall.options.method,"GET");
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
test("requires a valid Build task UUID and never mounts from browser-supplied review fields alone",()=>{
 const previous=globalThis.document;globalThis.document={createElement:tag=>new Element(tag)};
 try{
  const root=new Element("root");
  assert.throws(()=>mountGithubApprovalReview({root,taskId:"not-a-uuid"}),/valid Build task ID/);
  assert.throws(()=>mountGithubApprovalReview({root,review:{accountId:"attacker",repositoryId:"repo"}}),/valid Build task ID/);
 }finally{globalThis.document=previous;}
});


test("destroy aborts an in-flight server review read and ignores its late response",async()=>{
 const previous={document:globalThis.document,fetch:globalThis.fetch};
 const root={children:[],replaceChildren(...children){this.children=[...children];},append(...children){this.children.push(...children);}};
 let resolveRead,requestSignal;
 globalThis.document={createElement:tag=>new Element(tag)};
 globalThis.fetch=(path,options={})=>{
  assert.equal(path,"/api/github/write-approvals/review/"+taskId);
  requestSignal=options.signal;
  return new Promise(resolve=>{resolveRead=resolve;});
 };
 try{
  const controller=mountGithubApprovalReview({root,taskId});
  const load=find(root,e=>e.tagName==="button"&&e.textContent==="Load server review");
  const pending=load.click();
  assert.ok(resolveRead);
  controller.destroy();
  assert.equal(requestSignal.aborted,true);
  resolveRead({ok:true,json:async()=>({review:serverReview})});
  await pending;
  assert.equal(root.children.length,0);
 }finally{globalThis.document=previous.document;globalThis.fetch=previous.fetch;}
});

test("destroy aborts in-flight challenge preparation and ignores its late response",async()=>{
 const previous={document:globalThis.document,fetch:globalThis.fetch};
 const root={children:[],replaceChildren(...children){this.children=[...children];},append(...children){this.children.push(...children);}};
 let resolvePrepare,requestSignal;
 globalThis.document={createElement:tag=>new Element(tag)};
 globalThis.fetch=async(path,options={})=>{
  if(path==="/api/github/write-approvals/review/"+taskId)return{ok:true,json:async()=>({review:serverReview})};
  if(path==="/auth/csrf")return{ok:true,json:async()=>({csrfToken:"csrf-test"})};
  if(path==="/api/github/write-approvals/confirmation"){
   requestSignal=options.signal;
   return new Promise(resolve=>{resolvePrepare=resolve;});
  }
  throw new Error("Unexpected URL");
 };
 try{
  const controller=mountGithubApprovalReview({root,taskId});
  await find(root,e=>e.tagName==="button"&&e.textContent==="Load server review").click();
  const prepare=find(root,e=>e.tagName==="button"&&e.textContent==="Prepare confirmation");
  const pending=prepare.click();
  for(let i=0;i<10&&!resolvePrepare;i++)await Promise.resolve();
  assert.ok(resolvePrepare);
  controller.destroy();
  assert.equal(requestSignal.aborted,true);
  resolvePrepare({ok:true,json:async()=>({challenge:{id:"late-challenge",token:"late-token",review:challengeReview}})});
  await pending;
  assert.equal(root.children.length,0);
 }finally{globalThis.document=previous.document;globalThis.fetch=previous.fetch;}
});


test("destroy aborts an in-flight explicit confirmation and ignores its late UI completion",async()=>{
 const previous={document:globalThis.document,fetch:globalThis.fetch,confirm:globalThis.confirm};
 const root={children:[],replaceChildren(...children){this.children=[...children];},append(...children){this.children.push(...children);}};
 let resolveConfirm,requestSignal,completed=null;
 globalThis.document={createElement:tag=>new Element(tag)};
 globalThis.confirm=()=>true;
 globalThis.fetch=async(path,options={})=>{
  if(path==="/api/github/write-approvals/review/"+taskId)return{ok:true,json:async()=>({review:serverReview})};
  if(path==="/auth/csrf")return{ok:true,json:async()=>({csrfToken:"csrf-test"})};
  if(path==="/api/github/write-approvals/confirmation")return{ok:true,json:async()=>({challenge:{id:"challenge-1",token:"token-1",review:challengeReview}})};
  if(path==="/api/github/write-approvals/confirmation/confirm"){
   requestSignal=options.signal;
   return new Promise(resolve=>{resolveConfirm=resolve;});
  }
  throw new Error("Unexpected URL");
 };
 try{
  const controller=mountGithubApprovalReview({root,taskId,onComplete:value=>{completed=value;}});
  await find(root,e=>e.tagName==="button"&&e.textContent==="Load server review").click();
  await find(root,e=>e.tagName==="button"&&e.textContent==="Prepare confirmation").click();
  const confirmButton=find(root,e=>e.tagName==="button"&&e.textContent==="Confirm approval");
  const pending=confirmButton.click();
  for(let i=0;i<10&&!resolveConfirm;i++)await Promise.resolve();
  assert.ok(resolveConfirm);
  controller.destroy();
  assert.equal(requestSignal.aborted,true);
  resolveConfirm({ok:true,json:async()=>({approval:{id:"late-approval"}})});
  await pending;
  assert.equal(root.children.length,0);
  assert.equal(completed,null);
 }finally{
  globalThis.document=previous.document;globalThis.fetch=previous.fetch;globalThis.confirm=previous.confirm;
 }
});


test("rejects incomplete, inconsistent, or expired server review metadata before rendering",async()=>{
 const previous={document:globalThis.document,fetch:globalThis.fetch};
 globalThis.document={createElement:tag=>new Element(tag)};
 const invalidReviews=[
  {...serverReview,accountId:""},
  {...serverReview,repositoryId:""},
  {...serverReview,baseRef:"   "},
  {...serverReview,totalBytes:serverReview.totalBytes+1},
  {...serverReview,expiresAt:"2000-01-01T00:00:00.000Z"}
 ];
 try{
  for(const invalidReview of invalidReviews){
   const root={children:[],replaceChildren(...children){this.children=[...children];},append(...children){this.children.push(...children);}};
   globalThis.fetch=async()=>({ok:true,json:async()=>({review:invalidReview})});
   const controller=mountGithubApprovalReview({root,taskId});
   await find(root,e=>e.tagName==="button"&&e.textContent==="Load server review").click();
   const status=find(root,e=>e.className==="status");
   assert.match(status.textContent,/invalid task approval review/i);
   assert.equal(textContent(root).includes("Exact files and operations"),false);
   controller.destroy();
  }
 }finally{globalThis.document=previous.document;globalThis.fetch=previous.fetch;}
});
