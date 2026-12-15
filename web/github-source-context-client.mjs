import { csrfHeaders } from "./csrf-client.mjs";
export function createGitHubSourceContextClient(){
 return Object.freeze({
  preview:async({accountId,repositoryId,repositoryFullName,ref,selectedPaths})=>{
   if(typeof accountId!=="string"||!accountId||typeof repositoryId!=="string"||!repositoryId)throw Error("Choose a GitHub account and repository first.");
   let response;
   try{
    const headers=await csrfHeaders({"Content-Type":"application/json"});
    response=await fetch("/api/github/accounts/"+encodeURIComponent(accountId)+"/repositories/"+encodeURIComponent(repositoryId)+"/source-context/preview",{
     method:"POST",credentials:"same-origin",headers,
     body:JSON.stringify({repositoryFullName,ref,selectedPaths,acknowledgedSourceSharing:true})
    });
   }catch{throw Error("GitHub source preview service is unavailable.");}
   let data={};try{data=await response.json();}catch{}
   if(!response.ok){
    const messages={400:"Check the commit SHA and selected file paths. Secret or unsupported files are blocked.",401:"Sign in to preview repository source.",403:"The selected repository failed a GitHub security check.",404:"The selected GitHub account or repository was not found.",413:"The selected source exceeds the allowed size limit.",429:"Too many source preview requests. Wait and retry.",503:"GitHub source preview is not configured or temporarily unavailable."};
    throw Error(messages[response.status]??"Source preview request failed safely.");
   }
   if(!data.context||!Array.isArray(data.context.files)||typeof data.context.contextDigest!=="string")throw Error("Source preview response was incomplete.");
   return data;
  }
 });
}
