const TOKEN_PATTERN=/^[A-Za-z0-9_-]{32,256}$/;
export function createSessionCsrfAdapters({readSessionToken,sessionService}={}){
 if(typeof readSessionToken!=="function"||typeof sessionService?.issueCsrfToken!=="function"||typeof sessionService?.consumeCsrfToken!=="function")throw new TypeError("A secure session reader and CSRF-capable session service are required.");
 async function issueCsrfToken({request}={}){const sessionToken=await readSessionToken(request);if(typeof sessionToken!=="string"||!TOKEN_PATTERN.test(sessionToken))return null;return sessionService.issueCsrfToken(sessionToken);}
 async function verifyCsrfToken({request}={}){const sessionToken=await readSessionToken(request),token=request?.headers?.["x-csrf-token"];if(typeof sessionToken!=="string"||!TOKEN_PATTERN.test(sessionToken)||typeof token!=="string"||!TOKEN_PATTERN.test(token))return false;return await sessionService.consumeCsrfToken(sessionToken,token)===true;}
 return Object.freeze({issueCsrfToken,verifyCsrfToken});
}
