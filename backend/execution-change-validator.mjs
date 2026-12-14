const MAX_FILES=20,MAX_FILE_BYTES=64*1024,MAX_TOTAL_BYTES=256*1024;
const SECRET_PATTERNS=[
 /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
 /\bAKIA[0-9A-Z]{16}\b/,
 /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
 /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
 /\bAIza[0-9A-Za-z_-]{30,}\b/,
 /\bsk-[A-Za-z0-9_-]{20,}\b/
];
function reject(reason){throw new Error("Proposed change rejected: "+reason);}
function safePath(value){
 if(typeof value!=="string"||!value||value.length>240||value.includes("\0")||value.includes("\\")||value.startsWith("/")||/^[A-Za-z]:/.test(value))reject("invalid file path");
 const parts=value.split("/");
 if(parts.some(p=>!p||p==="."||p===".."))reject("path traversal or empty path segment");
 const path=parts.join("/");
 if(parts[0]===".git"||parts[0]===".github"||/(^|\/)(?:\.env(?:\..*)?|secrets?|credentials?)(?:\/|$)/i.test(path)||/(^|\/)(?:id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx))$/i.test(path))reject("protected configuration or credential path");
 if(/(^|\/)(?:node_modules|vendor|dist|build)\//.test(path))reject("generated or dependency directory");
 return path;
}
export function validateProposedChanges(changes){
 if(!Array.isArray(changes)||changes.length<1||changes.length>MAX_FILES)reject("change count exceeds the safe limit");
 const seen=new Set();let total=0;
 const normalized=changes.map(change=>{
  if(!change||typeof change!=="object"||Array.isArray(change))reject("invalid change record");
  const path=safePath(change.path);if(seen.has(path))reject("duplicate file path");seen.add(path);
  if(!["add","update"].includes(change.action))reject("deletions and unsupported actions are not allowed");
  if(change.mode!==undefined&&change.mode!=="100644")reject("symlinks and executable files are not allowed");
  if(typeof change.content!=="string"||change.content.includes("\0"))reject("binary or missing file content");
  const bytes=Buffer.byteLength(change.content,"utf8");if(bytes>MAX_FILE_BYTES)reject("individual file size exceeds 64 KiB");total+=bytes;if(total>MAX_TOTAL_BYTES)reject("total change size exceeds 256 KiB");
  if(SECRET_PATTERNS.some(pattern=>pattern.test(change.content)))reject("content resembles a credential or private key");
  if(/(?:^|\n)\s*(?:API[_-]?KEY|SECRET|TOKEN|PASSWORD)\s*[:=]\s*['"]?[^\s'"]{12,}/i.test(change.content))reject("content contains a credential-like assignment");
  return Object.freeze({path,action:change.action,mode:"100644",content:change.content});
 });
 return Object.freeze({files:Object.freeze(normalized),fileCount:normalized.length,totalBytes:total,requiresHumanReview:true,githubWritesEnabled:false});
}
