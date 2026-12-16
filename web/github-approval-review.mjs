const SCOPES=["contents:write","pull_requests:write"];
const DIGEST=/^[a-f0-9]{64}$/i,COMMIT=/^[a-f0-9]{40}$/i;
function node(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=String(text);return el;}
function validReview(r){return r&&typeof r.accountId==="string"&&typeof r.repositoryId==="string"&&typeof r.baseRef==="string"&&COMMIT.test(r.baseSha)&&DIGEST.test(r.planDigest)&&DIGEST.test(r.manifestDigest)&&Number.isFinite(new Date(r.expiresAt).getTime());}
async function jsonRequest(path,method,body,csrfToken){
 const response=await fetch(path,{method,credentials:"same-origin",headers:{"content-type":"application/json","x-csrf-token":csrfToken},body:JSON.stringify(body)});
 const data=await response.json().catch(()=>({error:"invalid_response"}));
 if(!response.ok)throw new Error(data.error||"Approval request failed.");
 return data;
}

/**
 * Mounts a review-only confirmation screen. The caller must supply the exact
 * server-verified review object. No approval is created until the user clicks
 * the final, separately rendered Confirm approval button.
 */
export function mountGithubApprovalReview({root,review,onComplete=()=>{}}={}){
 if(!root||typeof root.replaceChildren!=="function"||!validReview(review))throw new TypeError("A root element and verified approval review are required.");
 root.replaceChildren();
 const panel=node("section","github-approval-review");
 panel.append(node("p","eyebrow","GITHUB WRITE APPROVAL"));
 panel.append(node("h2","","Review exact repository permissions"));
 panel.append(node("p","muted","Nothing is approved by opening this screen or preparing the confirmation challenge."));
 const fields=[
  ["GitHub account",review.accountId],["Repository ID",review.repositoryId],
  ["Base branch",review.baseRef],["Pinned base commit",review.baseSha],
  ["Plan SHA-256",review.planDigest],["Manifest SHA-256",review.manifestDigest],
  ["Requested scopes",SCOPES.join(", ")],["Approval expires",new Date(review.expiresAt).toISOString()]
 ];
 const list=node("dl","github-approval-review-list");
 for(const [label,value] of fields){list.append(node("dt","",label),node("dd","",value));}
 panel.append(list);
 const status=node("p","status","Review the details, then prepare a one-time confirmation challenge.");
 const prepare=node("button","primary","Prepare confirmation");
 const confirm=node("button","danger","Confirm approval");
 confirm.disabled=true;confirm.hidden=true;
 const cancel=node("button","secondary","Cancel");
 panel.append(status,prepare,confirm,cancel);root.append(panel);
 let challenge=null,csrfToken=null,busy=false;
 const setBusy=value=>{busy=value;prepare.disabled=value||Boolean(challenge);confirm.disabled=value||!challenge;cancel.disabled=value;};
 prepare.addEventListener("click",async()=>{
  if(busy||challenge)return;setBusy(true);
  try{
   const csrf=await fetch("/auth/csrf",{credentials:"same-origin",headers:{"accept":"application/json"}});
   if(!csrf.ok)throw Error("Sign-in or CSRF verification is unavailable.");
   const csrfData=await csrf.json();csrfToken=csrfData.csrfToken;
   const result=await jsonRequest("/api/github/write-approvals/confirmation","POST",review,csrfToken);
   challenge=result.challenge;status.textContent="Challenge prepared. No approval exists yet. Verify every field above before confirming.";
   prepare.hidden=true;confirm.hidden=false;confirm.disabled=false;cancel.disabled=false;
  }catch(error){status.textContent=error.message||"Unable to prepare confirmation.";prepare.disabled=false;cancel.disabled=false;}
  finally{busy=false;}
 });
 confirm.addEventListener("click",async()=>{
  if(busy||!challenge||!csrfToken)return;
  const accepted=globalThis.confirm("Create this time-limited GitHub write approval for the exact account, repository, commit, plan, manifest, and scopes shown?");
  if(!accepted)return;
  setBusy(true);
  try{
   const result=await jsonRequest("/api/github/write-approvals/confirmation/confirm","POST",{challengeId:challenge.id,token:challenge.token},csrfToken);
   challenge=null;status.textContent="Approval created. GitHub writes are still not executed; merge and deployment remain separate approvals.";
   confirm.hidden=true;onComplete(result.approval);
  }catch(error){status.textContent=error.message||"Approval confirmation failed.";confirm.disabled=false;}
  finally{busy=false;cancel.disabled=false;}
 });
 cancel.addEventListener("click",()=>{challenge=null;csrfToken=null;root.replaceChildren();});
 return Object.freeze({destroy(){challenge=null;csrfToken=null;root.replaceChildren();}});
}
