const SESSION_COOKIE = "__Host-ai-team-session";
const LOGIN_COOKIE = "__Host-ai-team-login";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,256}$/;
const COOKIE_ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";
function cookieValue(request,name){const header=request?.headers?.cookie;if(typeof header!=="string"||header.length>8192)return null;const matches=header.split(";").map(p=>p.trim()).filter(p=>p.startsWith(name+"="));return matches.length===1?matches[0].slice(name.length+1):null;}
function appendCookie(response,value){if(!response||typeof response.setHeader!=="function")throw new TypeError("A response is required.");const existing=typeof response.getHeader==="function"?response.getHeader("Set-Cookie"):undefined;const values=Array.isArray(existing)?existing:existing?[existing]:[];response.setHeader("Set-Cookie",[...values,value]);}
export function createSessionCookieAdapters({maxAgeSeconds=43200,loginStateTtlSeconds=300}={}){if(!Number.isInteger(maxAgeSeconds)||maxAgeSeconds<300||maxAgeSeconds>86400)throw new RangeError("Session cookie lifetime is invalid.");if(!Number.isInteger(loginStateTtlSeconds)||loginStateTtlSeconds<60||loginStateTtlSeconds>600)throw new RangeError("Login state cookie lifetime is invalid.");
 function readSessionToken(request){const token=cookieValue(request,SESSION_COOKIE);return token&&TOKEN_PATTERN.test(token)?token:null;}
 function writeSessionCookie(response,token){if(typeof token!=="string"||!TOKEN_PATTERN.test(token))throw new TypeError("A valid session token is required.");appendCookie(response,`${SESSION_COOKIE}=${token}; ${COOKIE_ATTRIBUTES}; Max-Age=${maxAgeSeconds}`);}
 function clearSessionCookie(response){appendCookie(response,`${SESSION_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);}
 function readLoginStateCookie(request){const state=cookieValue(request,LOGIN_COOKIE);return state&&TOKEN_PATTERN.test(state)?state:null;}
 function writeLoginStateCookie(response,state){if(typeof state!=="string"||!TOKEN_PATTERN.test(state))throw new TypeError("A valid login state is required.");appendCookie(response,`${LOGIN_COOKIE}=${state}; ${COOKIE_ATTRIBUTES}; Max-Age=${loginStateTtlSeconds}`);}
 function clearLoginStateCookie(response){appendCookie(response,`${LOGIN_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);}
 return Object.freeze({readSessionToken,writeSessionCookie,clearSessionCookie,readLoginStateCookie,writeLoginStateCookie,clearLoginStateCookie});
}
export const SESSION_COOKIE_NAME=SESSION_COOKIE;
export const LOGIN_STATE_COOKIE_NAME=LOGIN_COOKIE;
