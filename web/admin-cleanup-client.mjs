import { csrfHeaders } from "./csrf-client.mjs";
async function request(path,options={}){
 let response;
 try{
  const method=(options.method??"GET").toUpperCase();
  let headers={Accept:"application/json",...(options.headers??{})};
  if(!["GET","HEAD","OPTIONS"].includes(method))headers=await csrfHeaders(headers);
  response=await fetch(path,{...options,credentials:"same-origin",headers});
 }catch{throw Error("Admin service is unavailable.");}
 let data={};try{data=await response.json();}catch{}
 if(!response.ok){
  const messages={401:"Sign in to continue.",403:"Admin access denied or security check failed.",400:"Invalid request.",404:"Cleanup job not found.",503:"Admin service is not configured."};
  const error=Error(messages[response.status]??"Admin request failed safely.");error.status=response.status;throw error;
 }
 return data;
}
export function createAdminCleanupApiClient(){return Object.freeze({
 list:()=>request("/api/admin/provider-secret-cleanup/dead-letter"),
 retry:jobId=>request("/api/admin/provider-secret-cleanup/dead-letter/"+encodeURIComponent(jobId)+"/retry",{method:"POST"})
});}
