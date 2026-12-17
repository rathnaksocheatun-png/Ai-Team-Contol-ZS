const SCOPES=["contents:write","pull_requests:write"];
const DIGEST=/^[a-f0-9]{64}$/i,COMMIT=/^[a-f0-9]{40}$/i,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,IDENT=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
function node(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=String(text);return el;}
function validReview(r){
 const now=Date.now(),expiry=Date.parse(r?.expiresAt);
 if(!r||!UUID.test(r.taskId??"")||!IDENT.test(r.accountId??"")||!IDENT.test(r.repositoryId??"")||
    typeof r.baseRef!=="string"||!r.baseRef.trim()||r.baseRef.length>255||
    !COMMIT.test(r.baseSha)||!DIGEST.test(r.planDigest)||!DIGEST.test(r.manifestDigest)||
    !Number.isFinite(expiry)||expiry<=now||expiry-now>15*60*1000||
    !Array.isArray(r.changes)||r.changes.length<1||r.changes.length>20||r.totalFiles!==r.changes.length||
    !Number.isSafeInteger(r.totalBytes)||r.totalBytes<0||r.totalBytes>1024*1024)return false;
 let total=0,previous="",seen=new Set();
 for(const item of r.changes){
  if(!item||(item.operation!=="create"&&item.operation!=="update")||typeof item.path!=="string"||!item.path||item.path.length>240||
     item.path.startsWith("/")||item.path.includes("\\")||item.path.split("/").some(part=>!part||part==="."||part==="..")||
     !DIGEST.test(item.contentSha256??"")||!Number.isSafeInteger(item.bytes)||item.bytes<0||item.bytes>256*1024)return false;
  const key=item.path.toLowerCase();if(seen.has(key)||previous&&item.path<=previous)return false;seen.add(key);previous=item.path;
  if(item.operation==="update"&&!DIGEST.test(item.baseContentSha256??""))return false;
  if(item.operation==="create"&&item.baseContentSha256!==null)return false;
  total+=item.bytes;if(total>1024*1024)return false;
 }
 return r.totalBytes===total;
}
async function jsonRequest(path,method,body,csrfToken,signal){
 const response=await fetch(path,{method,credentials:"same-origin",headers:{"content-type":"application/json","x-csrf-token":csrfToken},body:JSON.stringify(body),signal});
 const data=await response.json().catch(()=>({error:"invalid_response"}));
 if(!response.ok)throw new Error(data.error||"Approval request failed.");
 return data;
}
async function readReview(taskId,signal){
 const response=await fetch("/api/github/write-approvals/review/"+encodeURIComponent(taskId),{method:"GET",credentials:"same-origin",headers:{"accept":"application/json"},signal});
 const data=await response.json().catch(()=>({error:"invalid_response"}));
 if(!response.ok)throw new Error(data.error||"Approval review is unavailable.");
 return data.review;
}
function renderReview(root,review){
 const fields=[
  ["Build task",review.taskId],["GitHub account",review.accountId],["Repository ID",review.repositoryId],
  ["Base branch",review.baseRef],["Pinned base commit",review.baseSha],
  ["Plan SHA-256",review.planDigest],["Manifest SHA-256",review.manifestDigest],
  ["Requested scopes",SCOPES.join(", ")],["Approval expires",new Date(review.expiresAt).toISOString()]
 ];
 const list=node("dl","github-approval-review-list");
 for(const [label,value] of fields){list.append(node("dt","",label),node("dd","",value));}
 root.append(list);
 const manifest=node("section","github-approval-manifest");
 manifest.append(node("h3","","Exact files and operations"));
 manifest.append(node("p","muted",review.totalFiles+" file(s) · "+review.totalBytes+" proposed byte(s)"));
 const items=node("ol","github-approval-change-list");
 for(const change of review.changes){
  const entry=node("li","github-approval-change");
  entry.append(node("strong","",change.operation.toUpperCase()+" · "+change.path));
  entry.append(node("span","", "Proposed SHA-256: "+change.contentSha256));
  if(change.operation==="update")entry.append(node("span","", "Base SHA-256: "+change.baseContentSha256));
  else entry.append(node("span","", "Base state: path absent"));
  entry.append(node("span","", "Proposed size: "+change.bytes+" bytes"));
  items.append(entry);
 }
 manifest.append(items);root.append(manifest);
}

/** Loads the owner-scoped server review, prepares a challenge, then requires a separate confirmation action. */
export function mountGithubApprovalReview({root,taskId,review:preview,onComplete=()=>{}}={}){
 const selectedTaskId=taskId??preview?.taskId;
 if(!root||typeof root.replaceChildren!=="function")throw new TypeError("A review root element is required.");
 if(typeof selectedTaskId!=="string"||!UUID.test(selectedTaskId))throw new TypeError("A valid Build task ID is required.");
 root.replaceChildren();
 const panel=node("section","github-approval-review");
 panel.append(node("p","eyebrow","GITHUB WRITE APPROVAL"));
 panel.append(node("h2","","Review exact repository changes"));
 panel.append(node("p","muted","Load the owner-scoped server review first. No approval is created by viewing or preparing a review."));
 const details=node("div","github-approval-review-details");
 const status=node("p","status","Load the exact server-verified file manifest for this Build task.");
 const load=node("button","secondary","Load server review");
 const prepare=node("button","primary","Prepare confirmation");prepare.hidden=true;prepare.disabled=true;
 const confirm=node("button","danger","Confirm approval");confirm.disabled=true;confirm.hidden=true;
 const cancel=node("button","secondary","Cancel");
 panel.append(details,status,load,prepare,confirm,cancel);root.append(panel);
 let activeReview=null,challenge=null,csrfToken=null,busy=false,destroyed=false;
 const lifecycle=new AbortController();
 const setBusy=value=>{if(destroyed)return;busy=value;load.disabled=value||Boolean(activeReview);prepare.disabled=value||!activeReview||Boolean(challenge);confirm.disabled=value||!challenge;cancel.disabled=value;};
 load.addEventListener("click",async()=>{
  if(destroyed||busy||activeReview)return;setBusy(true);
  try{
   const serverReview=await readReview(selectedTaskId,lifecycle.signal);
   if(destroyed)return;
   if(!validReview(serverReview)||serverReview.taskId!==selectedTaskId)throw Error("The server returned an invalid task approval review.");
   activeReview=serverReview;details.replaceChildren();renderReview(details,activeReview);
   status.textContent="Server review loaded. Check every file path, operation, digest, target, and scope before preparing confirmation.";
   load.hidden=true;prepare.hidden=false;prepare.disabled=false;
  }catch(error){if(!destroyed){status.textContent=error.message||"Unable to load server review.";load.disabled=false;}}
  finally{if(!destroyed)busy=false;}
 });
 prepare.addEventListener("click",async()=>{
  if(destroyed||busy||!activeReview||challenge)return;setBusy(true);
  try{
   const csrf=await fetch("/auth/csrf",{credentials:"same-origin",headers:{"accept":"application/json"},signal:lifecycle.signal});
   if(destroyed)return;
   if(!csrf.ok)throw Error("Sign-in or CSRF verification is unavailable.");
   const csrfData=await csrf.json();if(destroyed)return;csrfToken=csrfData.csrfToken;
   const result=await jsonRequest("/api/github/write-approvals/confirmation","POST",{taskId:selectedTaskId},csrfToken,lifecycle.signal);
   if(destroyed)return;
   if(!result.challenge||!validReview(result.challenge.review)||result.challenge.review.taskId!==selectedTaskId)throw Error("The server returned an invalid approval challenge review.");
   challenge=result.challenge;activeReview=challenge.review;
   details.replaceChildren();renderReview(details,activeReview);
   status.textContent="One-time challenge prepared. Re-check the server-verified file manifest before confirming.";
   prepare.hidden=true;confirm.hidden=false;confirm.disabled=false;cancel.disabled=false;
  }catch(error){if(!destroyed){status.textContent=error.message||"Unable to prepare confirmation.";prepare.disabled=false;cancel.disabled=false;}}
  finally{if(!destroyed)busy=false;}
 });
 confirm.addEventListener("click",async()=>{
  if(destroyed||busy||!challenge||!csrfToken)return;
  const accepted=globalThis.confirm("Create this time-limited GitHub write approval for the exact Build task, repository, base commit, file operations, manifest, and scopes shown?");
  if(!accepted)return;
  setBusy(true);
  try{
   const result=await jsonRequest("/api/github/write-approvals/confirmation/confirm","POST",{challengeId:challenge.id,token:challenge.token},csrfToken,lifecycle.signal);
   if(destroyed)return;
   challenge=null;status.textContent="Approval created. GitHub writes are still not executed; merge and deployment remain separate approvals.";
   confirm.hidden=true;onComplete(result.approval);
  }catch(error){if(!destroyed){status.textContent=error.message||"Approval confirmation failed.";confirm.disabled=false;}}
  finally{if(!destroyed){busy=false;cancel.disabled=false;}}
 });
 const destroy=()=>{if(destroyed)return;destroyed=true;lifecycle.abort();challenge=null;csrfToken=null;activeReview=null;busy=false;root.replaceChildren();};
 cancel.addEventListener("click",destroy);
 return Object.freeze({destroy});
}
