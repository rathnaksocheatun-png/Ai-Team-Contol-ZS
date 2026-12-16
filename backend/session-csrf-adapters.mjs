const TOKEN_PATTERN=/^[A-Za-z0-9_-]{32,256}$/;
export function createSessionCsrfAdapters({readSessionToken,sessionService}={}){
 if(typeof readSessionToken!=="function"||typeof sessionService?.issueCsrfToken!=="function"||typeof sessionService?.consumeCsrfToken!=="function")throw new TypeError("A secure session reader and CSRF-capable session service are required.");
 async function issueCsrfToken({request}={}){try{const sessionToken=await readSessionToken(request);if(typeof sessionToken!=="string"||!TOKEN_PATTERN.test(sessionToken))return null;const token=await sessionService.issueCsrfToken(sessionToken);return typeof token==="string"&&TOKEN_PATTERN.test(token)?token:null;}catch{return null;}}
 async function verifyCsrfToken({request}={}){try{const sessionToken=await readSessionToken(request),token=request?.headers?.["x-csrf-token"];if(typeof sessionToken!=="string"||!TOKEN_PATTERN.test(sessionToken)||typeof token!=="string"||!TOKEN_PATTERN.test(token))return false;return await sessionService.consumeCsrfToken(sessionToken,token)===true;}catch{return false;}}
 return Object.freeze({issueCsrfToken,verifyCsrfToken});
}
