import { csrfHeaders } from "./csrf-client.mjs";
async function request(path,options={}){let response;try{let headers={Accept:"application/json",...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers??{})};const method=(options.method??"GET").toUpperCase();if(!["GET","HEAD","OPTIONS"].includes(method))headers=await csrfHeaders(headers);response=await fetch(path,{...options,credentials:"same-origin",headers});}catch{throw Error("Provider service is unavailable.");}let data={};try{data=await response.json();}catch{}if(!response.ok){const labels={401:"Sign in to manage providers.",403:"Provider request blocked by security policy.",404:"Provider profile was not found.",409:"Provider profile is not ready or its mode does not match.",422:"Provider credential or model could not be verified.",429:"Provider rate limit or quota reached.",503:"Secure provider backend is not configured."};const error=Error(labels[response.status]??"Provider request failed safely.");error.status=response.status;error.data=data;throw error;}return data;}
const json=(method,body)=>({method,headers:{},body:JSON.stringify(body)});
export function createProviderApiClient(){return Object.freeze({
 list:()=>request("/api/providers"),
 add:body=>request("/api/providers",json("POST",body)),
 replace:(id,credential)=>request("/api/providers/"+encodeURIComponent(id)+"/credential",json("PUT",{credential})),
 setBillingMode:(id,billingMode)=>request("/api/providers/"+encodeURIComponent(id)+"/billing-mode",json("PUT",{billingMode})),
 remove:id=>request("/api/providers/"+encodeURIComponent(id),{method:"DELETE",headers:{}}),
 models:id=>request("/api/providers/"+encodeURIComponent(id)+"/models"),
 selectModel:(id,model)=>request("/api/providers/"+encodeURIComponent(id)+"/model",json("PUT",{model})),
 generate:body=>request("/api/providers/generate",json("POST",body))
});}
