import { createGitHubApiClient } from "./github-selector-client.mjs";
import { createGitHubSourceContextClient } from "./github-source-context-client.mjs";
import { createGitHubSourceBrowserClient } from "./github-source-browser-client.mjs";
import { csrfHeaders } from "./csrf-client.mjs";
import { createTaskApiClient } from "./task-client.mjs";
import { mountGithubApprovalReview } from "./github-approval-review.mjs";
import { createLogoutHandler } from "./logout-client.mjs";
import { createProviderApiClient } from "./provider-client.mjs";
import { createAdminCleanupApiClient } from "./admin-cleanup-client.mjs";
import { createAdminMembersApiClient } from "./admin-members-client.mjs";
const byId=id=>document.getElementById(id);
const statusEl=byId("status"),activityEl=byId("activity"),githubStatus=byId("github-connection-status");
const accountSelect=byId("github-account-select"),repositorySelect=byId("github-repository-select");
const accountInput=byId("account"),repositoryInput=byId("repo"),selectedSummary=byId("github-selected-summary");
const githubApi=createGitHubApiClient(),githubSourceContextApi=createGitHubSourceContextClient(),githubSourceBrowserApi=createGitHubSourceBrowserClient(),taskApi=createTaskApiClient(),providerApi=createProviderApiClient(),adminCleanupApi=createAdminCleanupApiClient(),adminMembersApi=createAdminMembersApiClient();
let connectedAccounts=[],availableRepositories=[],selectedAccountId="",selectedRepositoryId="",selectedRepository="";
let currentTask=null,providerProfiles=[],allProviderProfiles=[],providerModels=[];
let githubApprovalReviewController=null;
function clearGithubApprovalReview(){
 if(githubApprovalReviewController){githubApprovalReviewController.destroy();githubApprovalReviewController=null;}
 const root=byId("github-approval-review-root");if(root){root.hidden=true;root.replaceChildren();}
}
function showGithubApprovalReview(task){
 const root=byId("github-approval-review-root");if(!root)return;
 clearGithubApprovalReview();root.hidden=false;
 if(typeof task?.id!=="string"){root.textContent="The approved task identifier is unavailable; GitHub approval review cannot be loaded.";return;}
 try{
  githubApprovalReviewController=mountGithubApprovalReview({root,taskId:task.id,onComplete:approval=>{
   statusEl.textContent="One-time GitHub write approval created. No repository files, commits, or pull requests have been written.";
   addActivity("One-time GitHub write approval created for Build task "+task.id+". No repository write was executed.");
  }});
 }catch{
  root.textContent="A valid Build task identifier is required before loading GitHub approval review.";
 }
}
function addActivity(message){const entry=document.createElement("div");entry.className="activity-entry";entry.textContent=message;if(activityEl.classList.contains("empty-state")){activityEl.className="";activityEl.replaceChildren();}activityEl.prepend(entry);}
function setOptions(select,placeholder,items,valueOf,labelOf){select.replaceChildren();const first=document.createElement("option");first.value="";first.textContent=placeholder;select.append(first);for(const item of items){const option=document.createElement("option");option.value=valueOf(item);option.textContent=labelOf(item);select.append(option);}}

const adminCleanupStatus=byId("admin-cleanup-status"),adminCleanupList=byId("admin-cleanup-list"),adminCleanupRefresh=byId("admin-cleanup-refresh");
function renderAdminCleanupJobs(jobs){
 adminCleanupList.replaceChildren();
 if(!jobs.length){const empty=document.createElement("div");empty.className="admin-empty";empty.textContent="No dead-letter cleanup jobs.";adminCleanupList.append(empty);return;}
 for(const job of jobs){
  const card=document.createElement("article");card.className="admin-job";
  const details=document.createElement("div");details.className="admin-job-details";
  const title=document.createElement("strong");title.textContent=(job.providerId??"Provider")+" · "+(job.reason??"Cleanup");
  const meta=document.createElement("small");meta.textContent="Attempts: "+job.attempts+" · Error: "+(job.lastErrorCode??"unknown");
  const created=document.createElement("small");created.textContent="Created: "+(job.createdAt??"Unknown");
  details.append(title,meta,created);
  const retry=document.createElement("button");retry.type="button";retry.className="secondary";retry.textContent="Retry cleanup";
  retry.addEventListener("click",async()=>{
   if(!window.confirm("Retry this cleanup job? This does not force-delete any credential."))return;
   retry.disabled=true;adminCleanupStatus.textContent="Submitting admin-approved retry…";
   try{const result=await adminCleanupApi.retry(job.id);adminCleanupStatus.textContent=result.retried?"Retry queued. Refreshing list…":"Job was no longer eligible for retry.";await loadAdminCleanup();}
   catch(error){adminCleanupStatus.textContent=error.message;retry.disabled=false;}
  });
  card.append(details,retry);adminCleanupList.append(card);
 }
}
async function loadAdminCleanup(){
 if(!adminCleanupStatus||!adminCleanupList)return;
 adminCleanupRefresh.disabled=true;adminCleanupStatus.textContent="Checking secure admin endpoint…";
 try{
  const result=await adminCleanupApi.list();renderAdminCleanupJobs(result.jobs??[]);
  adminCleanupStatus.textContent="Admin access verified · "+(result.jobs?.length??0)+" job(s).";
  adminCleanupRefresh.disabled=false;
 }catch(error){
  adminCleanupList.replaceChildren();const empty=document.createElement("div");empty.className="admin-empty";empty.textContent=error.message;adminCleanupList.append(empty);
  adminCleanupStatus.textContent=error.message;adminCleanupRefresh.disabled=true;
 }
}
adminCleanupRefresh?.addEventListener("click",loadAdminCleanup);
const adminMembersStatus=byId("admin-members-status"),adminMembersList=byId("admin-members-list"),adminMembersRefresh=byId("admin-members-refresh"),adminMembersNext=byId("admin-members-next");
let adminMembersCursor=null,adminMembersHasMore=false,adminMembersRows=[];
function renderAdminMembers(members){adminMembersList.replaceChildren();for(const member of members){const card=document.createElement("article");card.className="member-access-card";const heading=document.createElement("div");heading.className="member-access-heading";const title=document.createElement("strong");title.textContent=member.role==="admin"?"Admin":"Member";const role=document.createElement("span");role.className="member-role";role.textContent=member.role==="admin"?"ADMIN":"MEMBER";heading.append(title,role);const created=document.createElement("small");created.textContent="Account created: "+(member.registeredAt??"Unknown");const active=document.createElement("small");active.textContent="Active sessions: "+member.activeSessions;const last=document.createElement("small");last.textContent="Last sign-in: "+(member.lastSeenAt??"No sign-in yet");card.append(heading,created,active,last);adminMembersList.append(card);}}
async function loadAdminMembers({append=false}={}){if(!adminMembersStatus||!adminMembersList)return;adminMembersRefresh.disabled=true;if(adminMembersNext)adminMembersNext.disabled=true;adminMembersStatus.textContent="Checking private admin access…";try{if(!append)adminMembersCursor=null;const result=await adminMembersApi.list({cursor:append?adminMembersCursor:undefined,limit:50});if(append)adminMembersRows=[...adminMembersRows,...result.members];else adminMembersRows=result.members;renderAdminMembers(adminMembersRows);adminMembersCursor=result.nextCursor;adminMembersHasMore=result.hasMore;if(adminMembersNext){adminMembersNext.hidden=!adminMembersHasMore;adminMembersNext.disabled=!adminMembersHasMore;}adminMembersStatus.textContent="Admin access verified · "+(result.members?.length??0)+" members on this page.";adminMembersRefresh.disabled=false;}catch(error){if(!append)adminMembersList.replaceChildren();const empty=document.createElement("div");empty.className="admin-empty";empty.textContent=error.message;adminMembersList.append(empty);adminMembersStatus.textContent=error.message;adminMembersRefresh.disabled=true;if(adminMembersNext)adminMembersNext.hidden=true;}}
adminMembersRefresh?.addEventListener("click",()=>loadAdminMembers());adminMembersNext?.addEventListener("click",()=>loadAdminMembers({append:true}));

function updateSelectionSummary(){const account=connectedAccounts.find(item=>item.id===selectedAccountId);accountInput.value=account?.login??"";repositoryInput.value=selectedRepository;selectedSummary.textContent=account&&selectedRepository?"Task destination: "+account.login+" / "+selectedRepository.split("/").at(-1):account?"Account selected: "+account.login+". Choose a repository.":"No GitHub account or repository selected.";byId("github-disconnect-button").disabled=!account;}
async function loadRepositories(accountId,preferredRepositoryId=""){selectedRepositoryId="";selectedRepository="";availableRepositories=[];setOptions(repositorySelect,"Loading repositories…",[],x=>x.id,x=>x.fullName);repositorySelect.disabled=true;updateSelectionSummary();if(!accountId){setOptions(repositorySelect,"Select an account first",[],x=>x.id,x=>x.fullName);return;}try{const result=await githubApi.listRepositories(accountId);availableRepositories=result.repositories??[];setOptions(repositorySelect,availableRepositories.length?"Choose a repository":"No repositories available",availableRepositories,x=>x.id,x=>x.fullName+(x.private?" · Private":" · Public"));repositorySelect.disabled=availableRepositories.length===0;if(preferredRepositoryId&&availableRepositories.some(x=>x.id===preferredRepositoryId)){repositorySelect.value=preferredRepositoryId;const repo=availableRepositories.find(x=>x.id===preferredRepositoryId);selectedRepositoryId=repo.id;selectedRepository=repo.fullName;}updateSelectionSummary();}catch(error){setOptions(repositorySelect,"Could not load repositories",[],x=>x.id,x=>x.fullName);githubStatus.textContent=error.message;}}
async function loadAccounts(){clearGithubApprovalReview();githubStatus.textContent="Loading connected GitHub accounts…";byId("github-refresh-button").disabled=true;try{const result=await githubApi.listAccounts();connectedAccounts=result.accounts??[];const previous=selectedAccountId;setOptions(accountSelect,connectedAccounts.length?"Choose a connected account":"No connected account",connectedAccounts,x=>x.id,x=>x.login+" · "+x.accountType);accountSelect.disabled=connectedAccounts.length===0;selectedAccountId=connectedAccounts.some(x=>x.id===previous)?previous:"";accountSelect.value=selectedAccountId;githubStatus.textContent=connectedAccounts.length+" connected account(s) available.";if(selectedAccountId)await loadRepositories(selectedAccountId,selectedRepositoryId);else{selectedRepositoryId="";selectedRepository="";setOptions(repositorySelect,"Select an account first",[],x=>x.id,x=>x.fullName);repositorySelect.disabled=true;updateSelectionSummary();}}catch(error){connectedAccounts=[];selectedAccountId="";selectedRepositoryId="";selectedRepository="";accountSelect.disabled=true;repositorySelect.disabled=true;setOptions(accountSelect,"GitHub connection unavailable",[],x=>x.id,x=>x.login);setOptions(repositorySelect,"Connect an account first",[],x=>x.id,x=>x.fullName);githubStatus.textContent=error.message+" — server GitHub App configuration may be missing.";updateSelectionSummary();}finally{byId("github-refresh-button").disabled=false;}}
async function loadProviders(){
 const status=byId("provider-settings-status"),manage=byId("provider-manage-select");
 try{
  const result=await providerApi.list();allProviderProfiles=result.providers??[];
  setOptions(manage,allProviderProfiles.length?"Choose a saved profile":"No saved profiles",allProviderProfiles,p=>p.id,p=>p.providerId+" · "+p.model+" · "+(p.billingMode??"unknown")+" · "+p.status);
  manage.disabled=allProviderProfiles.length===0;
  const ready=allProviderProfiles.filter(p=>p.enabled&&p.status==="ready");
  providerProfiles=ready;
  const planReady=ready.filter(p=>p.billingMode==="free_tier");
  setOptions(byId("provider-profile-select"),planReady.length?"Choose a verified AI provider":"No verified AI provider available",planReady,p=>p.id,p=>p.providerId+" · "+p.model+" · "+p.billingMode);
  byId("provider-profile-select").disabled=planReady.length===0;updatePlanButton();
  refreshGenerationChoices();
  const auth=authStatus?.textContent??"";
  const enabled=auth==="Signed in";
  for(const id of ["provider-add-button","provider-key","provider-billing-mode"])byId(id).disabled=!enabled;
  status.textContent="Loaded "+allProviderProfiles.length+" provider profile(s). Paid planning remains blocked until trusted server-side adult approval is configured.";
 }catch(error){
  allProviderProfiles=[];providerProfiles=[];setOptions(manage,"Provider service unavailable",[],p=>p.id,p=>p.providerId);manage.disabled=true;
  for(const id of ["provider-add-button","provider-key","provider-billing-mode","provider-choice"])byId(id).disabled=true;
  setOptions(byId("provider-profile-select"),"Sign in and connect a verified provider",[],p=>p.id,p=>p.providerId);
  byId("provider-profile-select").disabled=true;updatePlanButton();refreshGenerationChoices();
  status.textContent=error.message+" The provider backend may still be disabled.";
 }
}
function selectedManagedProfile(){return allProviderProfiles.find(p=>p.id===byId("provider-manage-select").value)??null;}
function updateManagedActions(){
 const p=selectedManagedProfile(),has=Boolean(p),ready=Boolean(p&&p.status==="ready"&&p.enabled);
 for(const id of ["provider-replace-button","provider-mode-save","provider-models-button","provider-remove-button"])byId(id).disabled=!has;
 byId("provider-verify-button").disabled=!has||providerModels.length===0;
 byId("provider-profile-mode").value=p?.billingMode??"unknown";
 byId("provider-model-select").disabled=providerModels.length===0;
 refreshGenerationChoices();
}
function refreshGenerationChoices(){
 const mode=byId("provider-billing-mode").value,wire=mode==="free"?"free_tier":"paid";
 const eligible=mode==="free"?allProviderProfiles.filter(p=>p.enabled&&p.status==="ready"&&p.billingMode===wire):[];
 const select=byId("provider-generate-select"),previous=select.value;
 setOptions(select,mode==="paid"?"Paid requests require trusted server-side adult approval":"No ready Free tier profile available",eligible,p=>p.id,p=>p.providerId+" · "+p.model);
 if(eligible.some(p=>p.id===previous))select.value=previous;
 const enabled=mode==="free"&&eligible.length>0&&authStatus?.textContent==="Signed in";
 select.disabled=!enabled;byId("provider-test-prompt").disabled=!enabled;
 byId("provider-generate-button").disabled=!enabled||!select.value||!byId("provider-generation-ack").checked;
}

byId("github-connect-button").addEventListener("click",async()=>{const button=byId("github-connect-button");button.disabled=true;githubStatus.textContent="Preparing secure GitHub connection…";try{const result=await githubApi.beginConnect();window.location.assign(result.redirectUrl);}catch(error){githubStatus.textContent=error.message;button.disabled=false;}});
byId("github-refresh-button").addEventListener("click",loadAccounts);
accountSelect.addEventListener("change",async()=>{clearGithubApprovalReview();clearSourcePreview("GitHub account changed. Select source files again.");selectedAccountId=accountSelect.value;selectedRepositoryId="";selectedRepository="";resetSourceBrowser();await loadRepositories(selectedAccountId);});
repositorySelect.addEventListener("change",()=>{clearGithubApprovalReview();clearSourcePreview("GitHub repository changed. Select source files again.");const repo=availableRepositories.find(x=>x.id===repositorySelect.value);selectedRepositoryId=repo?.id??"";selectedRepository=repo?.fullName??"";resetSourceBrowser();updateSelectionSummary();});
const sourceRef=byId("source-context-ref"),sourcePaths=byId("source-context-paths"),sourceAck=byId("source-context-preview-ack"),sourceShareAck=byId("source-context-share-ack"),sourcePreviewButton=byId("source-context-preview-button"),sourceClearButton=byId("source-context-clear-button"),sourceStatus=byId("source-context-status"),sourceResult=byId("source-context-result"),sourceFiles=byId("source-context-files");
let approvedSourcePreview=null,sourcePreviewRequest=0;
const sourceBrowserList=byId("source-browser-list"),sourceBrowserRefresh=byId("source-browser-refresh"),sourceBrowserUp=byId("source-browser-up"),sourceBrowserBreadcrumbs=byId("source-browser-breadcrumbs"),sourceBrowserSelectedList=byId("source-browser-selected-list"),sourceBrowserRepository=byId("source-browser-repository"),sourceBrowserCommit=byId("source-browser-commit"),sourceBrowserSelectionCount=byId("source-browser-selection-count"),sourceBrowserSelectionSize=byId("source-browser-selection-size");
let sourceBrowserFolder="",sourceBrowserRequest=0,selectedSourceFiles=new Map();
function selectedSourcePaths(){return [...selectedSourceFiles.keys()];}
function updateSourceSelectionSummary(){
 const paths=selectedSourcePaths(),total=[...selectedSourceFiles.values()].reduce((sum,item)=>sum+item.size,0);
 sourcePaths.value=paths.join("\n");sourceBrowserSelectionCount.textContent=paths.length+" / 12 files selected";
 sourceBrowserSelectionSize.textContent=total.toLocaleString()+" bytes selected · 128 KiB maximum";
 sourceBrowserSelectionSize.dataset.overLimit=String(total>128*1024);
 sourceBrowserSelectedList.replaceChildren();
 if(!paths.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="No files selected.";sourceBrowserSelectedList.append(empty);}
 for(const path of paths){
  const item=selectedSourceFiles.get(path),row=document.createElement("div");row.className="source-browser-selected-item";
  const details=document.createElement("span");details.className="source-browser-selected-name";details.textContent=path+" · "+item.size.toLocaleString()+" B";
  const remove=document.createElement("button");remove.type="button";remove.className="source-browser-remove";remove.textContent="Remove";remove.setAttribute("aria-label","Remove "+path+" from selected source files");
  remove.addEventListener("click",()=>{selectedSourceFiles.delete(path);const visibleCheckbox=[...sourceBrowserList.querySelectorAll('input[type="checkbox"]')].find(input=>input.dataset.sourcePath===path);if(visibleCheckbox)visibleCheckbox.checked=false;clearSourcePreview("Selected source files changed. Preview them again before review.");updateSourceSelectionSummary();});
  row.append(details,remove);sourceBrowserSelectedList.append(row);
 }
 updateSourcePreviewButton();
}
function resetSourceBrowser(){
 clearSourcePreview("Repository selection reset. Browse and select source files again.");sourceBrowserRequest++;sourceBrowserFolder="";selectedSourceFiles.clear();sourcePaths.value="";sourceRef.value="";
 sourceBrowserList.replaceChildren();const message=document.createElement("p");message.className="muted";message.textContent="Select an account and repository, then browse its folders.";sourceBrowserList.append(message);
 sourceBrowserBreadcrumbs.replaceChildren();const rootCrumb=document.createElement("span");rootCrumb.textContent="/";sourceBrowserBreadcrumbs.append(rootCrumb);sourceBrowserCommit.textContent="No immutable commit selected";sourceBrowserRepository.textContent=selectedRepository||"Choose a GitHub repository above";
 sourceBrowserUp.disabled=true;sourceBrowserRefresh.disabled=!selectedAccountId||!selectedRepositoryId;updateSourceSelectionSummary();
}
function renderSourceBreadcrumbs(path,ref){
 sourceBrowserBreadcrumbs.replaceChildren();const root=document.createElement("button");root.type="button";root.className="source-browser-crumb";root.textContent="/";root.setAttribute("aria-label","Open repository root");root.addEventListener("click",()=>browseSourceFolder("",ref));sourceBrowserBreadcrumbs.append(root);
 const parts=path?path.split("/"):[];
 let accumulated="";
 for(let i=0;i<parts.length;i++){accumulated+=(accumulated?"/":"")+parts[i];const current=accumulated,separator=document.createElement("span");separator.className="source-browser-crumb-separator";separator.textContent="/";sourceBrowserBreadcrumbs.append(separator);if(i===parts.length-1){const currentNode=document.createElement("strong");currentNode.className="source-browser-crumb-current";currentNode.textContent=parts[i];currentNode.setAttribute("aria-current","location");sourceBrowserBreadcrumbs.append(currentNode);}else{const crumb=document.createElement("button");crumb.type="button";crumb.className="source-browser-crumb";crumb.textContent=parts[i];crumb.addEventListener("click",()=>browseSourceFolder(current,ref));sourceBrowserBreadcrumbs.append(crumb);}}
}
function renderSourceBrowser(result){
 sourceBrowserFolder=result.path;renderSourceBreadcrumbs(result.path,result.ref);sourceBrowserRepository.textContent=result.repositoryFullName+" · "+result.branch;
 sourceBrowserCommit.textContent="Pinned commit "+result.ref;sourceRef.value=result.ref;sourceBrowserUp.disabled=!result.path;sourceBrowserList.replaceChildren();
 if(!result.entries.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="No supported folders or source files in this folder.";sourceBrowserList.append(empty);}
 for(const entry of result.entries){
  if(entry.type==="directory"){const button=document.createElement("button");button.type="button";button.className="source-browser-entry";button.textContent="📁 "+entry.name;button.addEventListener("click",()=>browseSourceFolder(entry.path,result.ref));sourceBrowserList.append(button);continue;}
  const label=document.createElement("label");label.className="source-browser-entry";const checkbox=document.createElement("input");checkbox.type="checkbox";checkbox.dataset.sourcePath=entry.path;checkbox.checked=selectedSourceFiles.has(entry.path);
  checkbox.addEventListener("change",()=>{if(checkbox.checked){const nextCount=selectedSourceFiles.size+1,nextBytes=[...selectedSourceFiles.values()].reduce((sum,item)=>sum+item.size,0)+entry.size;if(nextCount>12||nextBytes>128*1024){checkbox.checked=false;sourceStatus.textContent=nextCount>12?"Select no more than 12 files.":"Selected files exceed the 128 KiB total limit.";return;}selectedSourceFiles.set(entry.path,{size:entry.size,name:entry.name});}else selectedSourceFiles.delete(entry.path);clearSourcePreview("Selected source files changed. Preview them again before review.");updateSourceSelectionSummary();});
  const name=document.createElement("span");name.className="entry-name";name.textContent="📄 "+entry.name;const size=document.createElement("span");size.className="entry-size";size.textContent=entry.size.toLocaleString()+" B";label.append(checkbox,name,size);sourceBrowserList.append(label);
 }
 updateSourceSelectionSummary();
}
async function browseSourceFolder(path="",ref=""){
 if(!selectedAccountId||!selectedRepositoryId){sourceStatus.textContent="Choose a GitHub account and repository first.";return;}
 const requestId=++sourceBrowserRequest;sourceBrowserRefresh.disabled=true;sourceBrowserUp.disabled=true;sourceBrowserList.setAttribute("aria-busy","true");sourceBrowserList.replaceChildren();const loading=document.createElement("p");loading.className="muted";loading.textContent="Loading folder…";sourceBrowserList.append(loading);sourceStatus.textContent="Loading folder names from the selected GitHub repository…";
 try{const result=await githubSourceBrowserApi.browse({accountId:selectedAccountId,repositoryId:selectedRepositoryId,path,ref});if(requestId!==sourceBrowserRequest)return;renderSourceBrowser(result);sourceStatus.textContent="Folder loaded. Only file names and sizes are shown; file contents are not read until you preview selected files.";}
 catch(error){if(requestId===sourceBrowserRequest){sourceBrowserList.removeAttribute("aria-busy");sourceBrowserList.replaceChildren();const failed=document.createElement("p");failed.className="muted";failed.textContent=error.message;sourceBrowserList.append(failed);sourceStatus.textContent=error.message;}}
 finally{if(requestId===sourceBrowserRequest){sourceBrowserRefresh.disabled=!selectedAccountId||!selectedRepositoryId;sourceBrowserUp.disabled=!sourceBrowserFolder;sourceBrowserList.removeAttribute("aria-busy");}}
}
sourceBrowserRefresh.addEventListener("click",()=>{resetSourceBrowser();browseSourceFolder();});
sourceBrowserUp.addEventListener("click",()=>{const parent=sourceBrowserFolder.split("/").slice(0,-1).join("/");browseSourceFolder(parent,sourceRef.value);});
function resetSourceShareConsent(){if(approvedSourcePreview){sourceShareAck.checked=false;sourceStatus.textContent="Task details or planner changed. Confirm source sharing again if you want to include this preview.";}}
byId("task").addEventListener("input",resetSourceShareConsent);
byId("build-project-type").addEventListener("change",resetSourceShareConsent);
byId("provider-profile-select").addEventListener("change",resetSourceShareConsent);
function clearSourcePreview(message="Source preview cleared."){
 sourcePreviewRequest++;approvedSourcePreview=null;sourceFiles.replaceChildren();sourceResult.hidden=true;sourceStatus.textContent=message;sourceAck.checked=false;sourceShareAck.checked=false;sourceShareAck.disabled=true;updateSourcePreviewButton();
}
function updateSourcePreviewButton(){
 const paths=selectedSourcePaths(),total=[...selectedSourceFiles.values()].reduce((sum,item)=>sum+item.size,0);
 sourcePreviewButton.disabled=!selectedAccountId||!selectedRepositoryId||!sourceRef.value.trim()||!paths.length||paths.length>12||total>128*1024||!sourceAck.checked;
}
sourceAck.addEventListener("change",()=>{if(!sourceAck.checked)clearSourcePreview("Preview consent withdrawn; selected content was cleared.");else updateSourcePreviewButton();});
sourceClearButton.addEventListener("click",()=>clearSourcePreview());
sourcePreviewButton.addEventListener("click",async()=>{
 const paths=selectedSourcePaths();
 if(!selectedAccountId||!selectedRepositoryId||!selectedRepository){sourceStatus.textContent="Choose a GitHub account and repository first.";return;}
 if(!/^[a-f0-9]{40,64}$/i.test(sourceRef.value.trim())){sourceStatus.textContent="Enter a valid immutable commit SHA (40–64 hexadecimal characters).";return;}
 if(!paths.length||paths.length>12){sourceStatus.textContent="Select between 1 and 12 file paths.";return;}
 if(!sourceAck.checked){sourceStatus.textContent="Confirm that you approve a private read-only preview.";return;}
 const requestId=++sourcePreviewRequest,requestAccountId=selectedAccountId,requestRepositoryId=selectedRepositoryId,requestRepository=selectedRepository,requestRef=sourceRef.value.trim();
 sourcePreviewButton.disabled=true;sourceStatus.textContent="Reading the selected files from the chosen GitHub installation…";sourceResult.hidden=true;approvedSourcePreview=null;sourceFiles.replaceChildren();
 try{
  const result=await githubSourceContextApi.preview({accountId:requestAccountId,repositoryId:requestRepositoryId,repositoryFullName:requestRepository,ref:requestRef,selectedPaths:paths});
  if(requestId!==sourcePreviewRequest)return;
  approvedSourcePreview=result.context;
  byId("source-context-meta").textContent=result.context.files.length+" file(s) · "+result.context.totalBytes+" bytes · commit "+result.context.ref.slice(0,12);
  byId("source-context-digest").textContent="Context SHA-256: "+result.context.contextDigest;
  for(const file of result.context.files){
   const details=document.createElement("details");details.className="source-context-file";
   const summary=document.createElement("summary");summary.textContent=file.path+" · "+file.byteLength+" bytes";
   const pre=document.createElement("pre");pre.textContent=file.content;
   details.append(summary,pre);sourceFiles.append(details);
  }
  sourceResult.hidden=false;sourceShareAck.disabled=false;sourceStatus.textContent="Preview ready. Review the selected source below. It has not been shared with an AI provider.";
  addActivity("Read-only source preview prepared for "+selectedRepository+" ("+result.context.files.length+" file(s)); no provider request or GitHub write occurred.");
 }catch(error){if(requestId===sourcePreviewRequest)clearSourcePreview(error.message);}
 finally{if(requestId===sourcePreviewRequest)updateSourcePreviewButton();}
});

byId("github-disconnect-button").addEventListener("click",async()=>{if(!selectedAccountId)return;const account=connectedAccounts.find(x=>x.id===selectedAccountId);if(!account||!window.confirm("Disconnect the GitHub App from "+account.login+"? This does not delete repositories."))return;const button=byId("github-disconnect-button");button.disabled=true;try{await githubApi.disconnect(selectedAccountId);clearGithubApprovalReview();clearSourcePreview("GitHub account disconnected.");githubStatus.textContent="GitHub account disconnected.";selectedAccountId="";selectedRepositoryId="";selectedRepository="";await loadAccounts();}catch(error){githubStatus.textContent=error.message;button.disabled=false;}});
function updatePlanButton(){
 const selected=providerProfiles.find(p=>p.id===byId("provider-profile-select").value);
 const acknowledged=byId("plan-free-tier-ack").checked;
 byId("plan-task-button").disabled=!selected||selected.billingMode!=="free_tier"||!acknowledged;
}
byId("provider-profile-select").addEventListener("change",updatePlanButton);
byId("plan-free-tier-ack").addEventListener("change",updatePlanButton);

byId("plan-task-button").addEventListener("click",async()=>{const prompt=byId("task").value.trim(),providerProfileId=byId("provider-profile-select").value,sourceContext=approvedSourcePreview&&sourceShareAck.checked?{contextDigest:approvedSourcePreview.contextDigest,ref:approvedSourcePreview.ref,selectedPaths:approvedSourcePreview.files.map(file=>file.path)}:undefined;if(!selectedAccountId||!selectedRepositoryId||!selectedRepository){statusEl.textContent="Choose a GitHub account and repository first.";byId("github-connect").scrollIntoView({behavior:"smooth"});return;}if(!prompt){statusEl.textContent="Describe the task first.";byId("task").focus();return;}if(!providerProfileId){statusEl.textContent="Choose a verified Free tier AI provider first.";return;}const selectedProfile=providerProfiles.find(p=>p.id===providerProfileId);if(!selectedProfile||selectedProfile.billingMode!=="free_tier"){statusEl.textContent="Paid planning is blocked until trusted server-side adult approval is configured.";return;}if(!byId("plan-free-tier-ack").checked){statusEl.textContent="Confirm that you understand Free tier may still incur charges.";return;}const button=byId("plan-task-button");button.disabled=true;clearGithubApprovalReview();statusEl.textContent="Generating a draft plan only. No repository files will be changed.";try{currentTask=await taskApi.createPlan({prompt,projectType:byId("build-project-type").value,providerProfileId,billingMode:"free_tier",acknowledgedFreeTierRisk:true,githubAccountId:selectedAccountId,repositoryId:selectedRepositoryId,repositoryFullName:selectedRepository,...(sourceContext?{sourceContext,acknowledgedSourceToPlanner:true}:{})});byId("plan-preview").value=currentTask.plan;const sourceBinding=byId("task-source-context-binding");sourceBinding.hidden=!currentTask.sourceContextDigest;sourceBinding.textContent=currentTask.sourceContextDigest?"This plan is cryptographically bound to source snapshot SHA-256 "+currentTask.sourceContextDigest+".":"No repository source snapshot was shared with the planner.";byId("plan-preview-wrap").hidden=false;if(sourceContext)clearSourcePreview("Source snapshot was revalidated and shared with the selected AI Planner. Its digest is bound to this draft plan.");byId("approve-plan-button").disabled=false;byId("approve").checked=false;statusEl.textContent="Draft plan created. Review it carefully; nothing has been executed.";addActivity("Draft plan created for "+currentTask.repositoryFullName+". No code changes or jobs started.");}catch(error){statusEl.textContent=error.message;}finally{updatePlanButton();}});
byId("approve-plan-button").addEventListener("click",async()=>{if(!currentTask)return;if(!byId("approve").checked){statusEl.textContent="Confirm that you reviewed the complete plan before approving.";return;}const button=byId("approve-plan-button");button.disabled=true;try{const approved=await taskApi.approve(currentTask.id,{planDigest:currentTask.planDigest,githubAccountId:selectedAccountId,repositoryId:selectedRepositoryId,repositoryFullName:selectedRepository,sourceContextDigest:currentTask.sourceContextDigest??null});currentTask=approved;statusEl.textContent="Plan approved and saved. No AI coding job has started.";addActivity("Plan approved for "+currentTask.repositoryFullName+". Execution remains disabled until Phase 28–29.");byId("approved-state").textContent="Approved · ready for a later execution phase";showGithubApprovalReview(currentTask);}catch(error){statusEl.textContent=error.message;button.disabled=false;}});
byId("start").addEventListener("click",()=>{clearGithubApprovalReview();byId("task").focus();statusEl.textContent="Write the task, select a verified AI provider, then create a draft plan for review.";});
byId("stop").addEventListener("click",()=>{clearGithubApprovalReview();statusEl.textContent="No AI coding jobs are started in Phase 27. Draft plans remain saved until cancelled in a later phase.";addActivity("No background job was running.");});
const authStatus=byId("auth-status"),loginButton=byId("login-button"),logoutButton=byId("logout-button");
function applyPaidFeatureState(feature,enabled){
 if(feature==="build"){const projectType=byId("build-project-type");if(projectType)projectType.disabled=!enabled;}
 const nav=byId(feature==="build"?"nav-build":"nav-design-slide");
 if(nav){nav.classList.toggle("nav-locked",!enabled);nav.href=enabled?(feature==="build"?"#build":"#design-slide"):"#paid-access";nav.setAttribute("aria-label",feature==="build"?"Build": "Design Slide");const badge=nav.querySelector(".nav-lock");if(badge)badge.textContent=enabled?"ACTIVE":"LOCKED";}
 for(const panel of document.querySelectorAll('[data-paid-feature="'+feature+'"]')){panel.classList.toggle("subscription-locked",!enabled);const overlay=panel.querySelector(".subscription-overlay");if(overlay)overlay.hidden=enabled;}
}
for(const nav of [byId("nav-build"),byId("nav-design-slide")]){nav?.addEventListener("click",event=>{if(nav.classList.contains("nav-locked")){event.preventDefault();byId("paid-access")?.scrollIntoView({behavior:"smooth",block:"start"});}});}
async function loadSubscriptionStatus(){
 try{
  const response=await fetch("/api/subscription/status",{credentials:"same-origin",headers:{Accept:"application/json"}});
  if(!response.ok)throw Error("Subscription status unavailable.");
  const result=await response.json();
  const features=result?.features;
  if(!features||typeof features.build!=="boolean"||typeof features.designSlide!=="boolean")throw Error("Subscription response invalid.");
  applyPaidFeatureState("build",features.build);
  applyPaidFeatureState("design_slide",features.designSlide);
  const preview=byId("paid-access");if(preview){const status=preview.querySelector(".step-number");if(status)status.textContent="VERIFIED ENTITLEMENTS";}
 }catch{
  applyPaidFeatureState("build",false);
  applyPaidFeatureState("design_slide",false);
 }
}
async function refreshAuthStatus(){try{const response=await fetch("/auth/status",{credentials:"same-origin",headers:{Accept:"application/json"}});if(!response.ok)throw Error();const result=await response.json();authStatus.textContent=result.authenticated?"Signed in":"Not signed in";loginButton.hidden=Boolean(result.authenticated);logoutButton.hidden=!result.authenticated;loadProviders();loadAdminCleanup();loadAdminMembers();loadSubscriptionStatus();}catch{authStatus.textContent="Authentication unavailable";loginButton.hidden=true;logoutButton.hidden=true;}}
loginButton.addEventListener("click",()=>window.location.assign("/auth/login"));
logoutButton.addEventListener("click",createLogoutHandler({clearReview:clearGithubApprovalReview,setDisabled:value=>{logoutButton.disabled=value;},getCsrfHeaders:csrfHeaders,sendLogout:async headers=>{const response=await fetch("/auth/logout",{method:"POST",credentials:"same-origin",headers});if(!response.ok)throw Error("Sign out failed.");},refreshAuthStatus,onFailure:()=>{authStatus.textContent="Sign out failed. Please retry.";}}));

byId("provider-billing-mode").addEventListener("change",()=>{byId("provider-generation-ack").checked=false;refreshGenerationChoices();});
byId("provider-generation-ack").addEventListener("change",refreshGenerationChoices);
byId("provider-manage-select").addEventListener("change",()=>{providerModels=[];setOptions(byId("provider-model-select"),"Load models from selected profile",[],x=>x,x=>x);updateManagedActions();});
byId("provider-add-button").addEventListener("click",async()=>{
 const key=byId("provider-key").value,button=byId("provider-add-button");
 if(!key.trim()){byId("provider-settings-status").textContent="Enter an API key in the field first.";return;}
 button.disabled=true;byId("provider-settings-status").textContent="Saving encrypted provider profile…";
 try{const billingMode=byId("provider-billing-mode").value==="free"?"free_tier":"paid";
 const result=await providerApi.add({providerId:byId("provider-choice").value,credential:key,model:"pending-selection",billingMode});
 byId("provider-manage-select").value=result.provider.id;providerModels=[];await loadProviders();byId("provider-manage-select").value=result.provider.id;updateManagedActions();
 byId("provider-settings-status").textContent="API profile saved but not verified. Load the provider's available models next.";
 addActivity("Added "+result.provider.providerId+" provider profile ("+result.provider.billingMode+"). Credential is not displayed.");
 }catch(error){byId("provider-settings-status").textContent=error.message;}finally{byId("provider-key").value="";button.disabled=authStatus?.textContent!=="Signed in";}
});
byId("provider-replace-button").addEventListener("click",async()=>{
 const p=selectedManagedProfile(),key=byId("provider-key").value;if(!p||!key.trim()){byId("provider-settings-status").textContent="Choose a profile and enter the replacement key.";return;}
 const button=byId("provider-replace-button");button.disabled=true;
 try{await providerApi.replace(p.id,key);providerModels=[];byId("provider-settings-status").textContent="Credential replaced. Profile verification was reset; load models and verify again.";await loadProviders();byId("provider-manage-select").value=p.id;updateManagedActions();}
 catch(error){byId("provider-settings-status").textContent=error.message;}finally{byId("provider-key").value="";button.disabled=!selectedManagedProfile();}
});
byId("provider-mode-save").addEventListener("click",async()=>{
 const p=selectedManagedProfile();if(!p)return;
 try{await providerApi.setBillingMode(p.id,byId("provider-profile-mode").value);byId("provider-settings-status").textContent="Usage mode updated. Existing verification remains unchanged.";await loadProviders();byId("provider-manage-select").value=p.id;updateManagedActions();}
 catch(error){byId("provider-settings-status").textContent=error.message;}
});
byId("provider-models-button").addEventListener("click",async()=>{
 const p=selectedManagedProfile();if(!p)return;const button=byId("provider-models-button");button.disabled=true;
 try{const result=await providerApi.models(p.id);providerModels=result.models??[];setOptions(byId("provider-model-select"),providerModels.length?"Choose a model from provider catalog":"No models returned",providerModels,x=>x,x=>x);byId("provider-model-select").disabled=providerModels.length===0;byId("provider-verify-button").disabled=providerModels.length===0;byId("provider-settings-status").textContent="Loaded "+providerModels.length+" model(s). Select one, then verify it.";}
 catch(error){byId("provider-settings-status").textContent=error.message;}finally{button.disabled=!selectedManagedProfile();}
});
byId("provider-verify-button").addEventListener("click",async()=>{
 const p=selectedManagedProfile(),model=byId("provider-model-select").value;if(!p||!model)return;
 try{await providerApi.selectModel(p.id,model);byId("provider-settings-status").textContent="Model selected and provider profile marked ready.";await loadProviders();byId("provider-manage-select").value=p.id;updateManagedActions();addActivity("Verified provider profile "+p.providerId+" using selected catalog model.");}
 catch(error){byId("provider-settings-status").textContent=error.message;}
});
byId("provider-remove-button").addEventListener("click",async()=>{
 const p=selectedManagedProfile();if(!p||!window.confirm("Remove "+p.providerId+" profile? Its saved credential will be deleted."))return;
 try{await providerApi.remove(p.id);providerModels=[];byId("provider-settings-status").textContent="Provider profile removed.";await loadProviders();updateManagedActions();}
 catch(error){byId("provider-settings-status").textContent=error.message;}
});
byId("provider-generate-select").addEventListener("change",refreshGenerationChoices);
byId("provider-generate-button").addEventListener("click",async()=>{
 const profileId=byId("provider-generate-select").value,mode=byId("provider-billing-mode").value,prompt=byId("provider-test-prompt").value.trim();
 if(mode!=="free"){byId("provider-generation-result").textContent="Paid API requests are disabled until trusted server-side adult approval is configured.";return;}if(!byId("provider-generation-ack").checked){byId("provider-generation-result").textContent="Acknowledge that Free tier may still incur charges before sending a request.";return;}if(!profileId||!prompt){byId("provider-generation-result").textContent="Choose a Free tier provider and enter a test prompt.";return;}
 const button=byId("provider-generate-button");button.disabled=true;byId("provider-manual-switch").hidden=true;
 try{const result=await providerApi.generate({mode,profileId,prompt,acknowledgedFreeTierRisk:true});byId("provider-generation-result").textContent="Response from "+result.providerId+" ("+result.model+"): "+result.content;addActivity("Sent a user-approved test request to "+result.providerId+" in "+mode+" mode.");}
 catch(error){
  const data=error.data??{};byId("provider-generation-result").textContent=error.message;
  if(error.status===429&&data.manualSelectionRequired===true&&data.automaticFallback===false){
   const alts=data.alternatives??[];setOptions(byId("provider-alternative-select"),alts.length?"Choose a same-mode alternative":"No same-mode alternative available",alts,x=>x.profileId,x=>x.providerId+" · "+x.model);
   byId("provider-manual-switch").hidden=false;
  }
 }finally{refreshGenerationChoices();}
});
byId("provider-use-alternative").addEventListener("click",()=>{
 const id=byId("provider-alternative-select").value;
 if(!id){byId("provider-generation-result").textContent="Select an alternative first.";return;}
 byId("provider-generate-select").value=id;refreshGenerationChoices();
 byId("provider-generation-result").textContent="Alternative selected manually. Press “Send test request” to make a separate request.";
 byId("provider-manual-switch").hidden=true;
});

refreshAuthStatus().then(()=>{loadProviders();loadAdminCleanup();loadAdminMembers();});loadAccounts();


// Phase 67: local-only Design Slide prototype. No file bytes are uploaded and
// no provider call is made until the secure document-processing pipeline exists.
const designSlideFile=byId("design-slide-file");
const designSlideFileInfo=byId("design-slide-file-info");
const designSlidePrompt=byId("design-slide-prompt");
const designSlideStatus=byId("design-slide-status");
const designSlideGenerate=byId("design-slide-generate");
if(designSlideFile&&designSlideFileInfo&&designSlideStatus){
 designSlideFile.addEventListener("change",async()=>{
  const file=designSlideFile.files?.[0];
  if(!file){designSlideFileInfo.textContent="No presentation selected. Your file stays on this device in this preview.";return;}
  const fileName=file.name.toLowerCase();
  const isPptx=fileName.endsWith(".pptx"),isPdf=fileName.endsWith(".pdf");
  const maxBytes=50*1024*1024;
  if((!isPptx&&!isPdf)||file.size===0||file.size>maxBytes){
   designSlideFile.value="";
   designSlideFileInfo.textContent="File not accepted. Choose a non-empty .pptx or .pdf file smaller than 50 MB.";
   designSlideStatus.textContent="Choose a supported PowerPoint or PDF file. No file was uploaded.";
   return;
  }
  try{
   const header=new Uint8Array(await file.slice(0,5).arrayBuffer());
   const isPdfSignature=isPdf&&header.length===5&&String.fromCharCode(...header)==="%PDF-";
   const isZipContainer=isPptx&&header.length>=4&&header[0]===0x50&&header[1]===0x4b&&
    ((header[2]===0x03&&header[3]===0x04)||(header[2]===0x05&&header[3]===0x06)||(header[2]===0x07&&header[3]===0x08));
   if(!isPdfSignature&&!isZipContainer)throw new Error("The file signature does not match its .pdf or .pptx extension.");
   const workflow=isPdf?"PDF to new editable slides":"PowerPoint redesign";
   designSlideFileInfo.textContent=file.name+" · "+(file.size/1024/1024).toFixed(2)+" MB · "+workflow+" · Selected locally; not uploaded.";
   designSlideStatus.textContent="File selected. AI processing is not enabled in this preview.";
  }catch(error){
   designSlideFile.value="";
   designSlideFileInfo.textContent=error.message;
   designSlideStatus.textContent="The file could not be validated. No file was uploaded.";
  }
 });
}
if(designSlidePrompt&&designSlideStatus){
 designSlidePrompt.addEventListener("input",()=>{
  const count=designSlidePrompt.value.length;
  designSlideStatus.textContent=count+" / 3000 characters · AI processing is not enabled yet.";
 });
}
if(designSlideGenerate){
 designSlideGenerate.disabled=true;
 designSlideGenerate.title="Enabled after secure PDF/PPTX processing and content-preservation tests are complete.";
}


// Train AI stays in preview until private storage, owner-scoped APIs,
// server-verified Admin authorization, and media quarantine are implemented.
const trendAdminPanel=byId("trend-ai-admin");
const trendTrainingFiles=byId("trend-ai-training-files");
const trendTrainingPrompt=byId("trend-ai-admin-instructions");
const trendTrainingSubmit=byId("trend-ai-submit-training");
if(trendAdminPanel) trendAdminPanel.hidden=true;
if(trendTrainingFiles) trendTrainingFiles.disabled=true;
if(trendTrainingPrompt) trendTrainingPrompt.disabled=true;
if(trendTrainingSubmit){
 trendTrainingSubmit.disabled=true;
 trendTrainingSubmit.title="Available after server-verified Admin authorization and private secure storage are implemented.";
}
const personalTrainingControls=[
 byId("personal-training-category"),
 byId("personal-training-mode"),
 byId("personal-training-files"),
 byId("personal-training-instructions"),
 byId("personal-training-save")
];
for(const control of personalTrainingControls){
 if(control){
  control.disabled=true;
  control.title="Available after authenticated owner-only storage and private file processing are implemented.";
 }
}
const personalTrainingStatus=byId("personal-training-status");
if(personalTrainingStatus){
 personalTrainingStatus.textContent="Preview only — no training files are uploaded or stored.";
}
