export function createGitHubSourceBrowserClient(){
 return Object.freeze({
  browse:async({accountId,repositoryId,path="",ref=""})=>{
   if(typeof accountId!=="string"||!accountId||typeof repositoryId!=="string"||!repositoryId)throw Error("Choose a GitHub account and repository first.");
   if(typeof path!=="string"||path.length>1024||path.startsWith("/")||path.includes("\\")||(path!==""&&path.split("/").some(part=>!part||part===".."||part===".")))throw Error("The selected folder path is invalid.");
   if(ref&& (typeof ref!=="string"||!/^[a-f0-9]{40,64}$/i.test(ref)))throw Error("The pinned repository commit is invalid.");
   const params=new URLSearchParams();if(path)params.set("path",path);if(ref)params.set("ref",ref);const query=params.size?"?"+params.toString():"";
   let response;
   try{response=await fetch("/api/github/accounts/"+encodeURIComponent(accountId)+"/repositories/"+encodeURIComponent(repositoryId)+"/source-browser"+query,{credentials:"same-origin",headers:{Accept:"application/json"}});}
   catch{throw Error("GitHub source browser is unavailable.");}
   let data={};try{data=await response.json();}catch{}
   if(!response.ok){
    const messages={400:"This path is not a readable folder.",401:"Sign in to browse repository files.",403:"The selected repository failed a GitHub security check.",404:"The selected account or repository was not found.",413:"This folder contains too many entries to display safely.",429:"Too many browse requests. Wait and retry.",503:"GitHub source browsing is not configured or temporarily unavailable."};
    throw Error(messages[response.status]??"Repository browsing failed safely.");
   }
   if(!Array.isArray(data.entries)||data.entries.length>200||typeof data.ref!=="string"||!/^[a-f0-9]{40,64}$/i.test(data.ref)||typeof data.repositoryFullName!=="string"||typeof data.path!=="string"||data.path!==path)throw Error("GitHub returned an incomplete folder listing.");
   for(const entry of data.entries){
    if(!entry||typeof entry.name!=="string"||typeof entry.path!=="string"||!["directory","file"].includes(entry.type)||entry.name!==entry.path.split("/").at(-1)||entry.path.includes("\\")||entry.path.split("/").some(part=>!part||part==="."||part===".."))throw Error("GitHub returned an unsafe folder entry.");
    if(path?( !entry.path.startsWith(path+"/")||entry.path.slice(path.length+1).includes("/") ):entry.path.includes("/"))throw Error("GitHub returned an entry outside the selected folder.");
    if(entry.type==="file"&&(!Number.isSafeInteger(entry.size)||entry.size<1||entry.size>32768))throw Error("GitHub returned an invalid file size.");
    if(entry.type==="directory"&&("size" in entry))throw Error("GitHub returned invalid directory metadata.");
   }
   return data;
  }
 });
}
