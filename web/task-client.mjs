import { csrfHeaders } from "./csrf-client.mjs";
async function request(path,options={}){let response;const headers={Accept:"application/json",...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers??{})};try{const method=(options.method??"GET").toUpperCase();const requestHeaders=["GET","HEAD","OPTIONS"].includes(method)?headers:await csrfHeaders(headers);response=await fetch("/api/tasks"+path,{...options,credentials:"same-origin",headers:requestHeaders});}catch{throw Error("Task service is unavailable.");}let data={};try{data=await response.json();}catch{}if(!response.ok){const messages={401:"Sign in to continue.",403:"The selected GitHub destination failed a security check.",404:"Task or GitHub account not found.",409:"Task could not be accepted. Check provider readiness and approval details.",413:"Task request is too large.",503:"Task service is not configured yet."};throw Error(messages[response.status]??"Task request failed safely.");}return data;}
export function createTaskApiClient(){return Object.freeze({
 listProviders:async()=>{const r=await fetch("/api/providers",{credentials:"same-origin",headers:{Accept:"application/json"}});let d={};try{d=await r.json();}catch{}if(!r.ok)throw Error("Provider profiles unavailable.");return d;},
 list:()=>request(""),
 createPlan:async payload=>(await request("/plan",{method:"POST",headers:{},body:JSON.stringify(payload)})).task,
 approve:async(id,payload)=>(await request("/"+encodeURIComponent(id)+"/approve",{method:"POST",headers:{},body:JSON.stringify(payload)})).task
});}
