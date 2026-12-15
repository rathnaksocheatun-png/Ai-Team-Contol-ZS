export async function csrfHeaders(headers={},fetchImpl=globalThis.fetch) {
 let response;
 try { response=await fetchImpl("/auth/csrf",{method:"GET",credentials:"same-origin",headers:{Accept:"application/json"}}); }
 catch { throw Error("Secure request validation is unavailable."); }
 if(!response.ok) throw Error("Sign in again or refresh the secure session before continuing.");
 let data;
 try { data=await response.json(); } catch { throw Error("Secure request validation returned an invalid response."); }
 if(typeof data?.csrfToken!=="string"||data.csrfToken.length<32||data.csrfToken.length>256) throw Error("Secure request validation returned an invalid token.");
 return {...headers,"X-CSRF-Token":data.csrfToken};
}
