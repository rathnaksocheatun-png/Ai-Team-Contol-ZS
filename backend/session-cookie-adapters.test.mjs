import test from "node:test";import assert from "node:assert/strict";import{createSessionCookieAdapters,SESSION_COOKIE_NAME,LOGIN_STATE_COOKIE_NAME}from"./session-cookie-adapters.mjs";
function response(){let headers=[];return{setHeader(name,value){if(name==="Set-Cookie")headers=Array.isArray(value)?value:[value];},getHeader(name){return name==="Set-Cookie"?headers:undefined;},cookies(){return headers;}};}
test("writes Secure HttpOnly SameSite host-only session cookie",()=>{const a=createSessionCookieAdapters({maxAgeSeconds:3600}),res=response();a.writeSessionCookie(res,"A".repeat(43));const h=res.cookies()[0];assert.ok(h.startsWith(SESSION_COOKIE_NAME+"="));for(const v of["HttpOnly","Secure","SameSite=Lax","Path=/","Max-Age=3600"])assert.ok(h.includes(v));assert.equal(h.includes("Domain="),false);});
test("reads only one valid session cookie",()=>{const a=createSessionCookieAdapters(),token="A".repeat(43);assert.equal(a.readSessionToken({headers:{cookie:SESSION_COOKIE_NAME+"="+token}}),token);assert.equal(a.readSessionToken({headers:{cookie:SESSION_COOKIE_NAME+"=bad"}}),null);assert.equal(a.readSessionToken({headers:{cookie:SESSION_COOKIE_NAME+"="+token+"; "+SESSION_COOKIE_NAME+"="+token}}),null);});
test("writes short-lived browser-bound login state cookie",()=>{const a=createSessionCookieAdapters(),res=response();a.writeLoginStateCookie(res,"B".repeat(43));const h=res.cookies()[0];assert.ok(h.startsWith(LOGIN_STATE_COOKIE_NAME+"="));for(const v of["HttpOnly","Secure","SameSite=Lax","Path=/","Max-Age=300"])assert.ok(h.includes(v));assert.equal(a.readLoginStateCookie({headers:{cookie:LOGIN_STATE_COOKIE_NAME+"="+"B".repeat(43)}}),"B".repeat(43));});
test("clears login state cookie and rejects malformed values",()=>{const a=createSessionCookieAdapters(),res=response();a.clearLoginStateCookie(res);assert.ok(res.cookies()[0].includes("Max-Age=0"));assert.equal(a.readLoginStateCookie({headers:{cookie:LOGIN_STATE_COOKIE_NAME+"=bad"}}),null);});
test("clears session cookie with matching security attributes",()=>{const a=createSessionCookieAdapters(),res=response();a.clearSessionCookie(res);const h=res.cookies()[0];assert.ok(h.includes("Max-Age=0"));assert.ok(h.includes("HttpOnly"));assert.ok(h.includes("Secure"));});
test("preserves both transient login and session Set-Cookie headers",()=>{const a=createSessionCookieAdapters(),res=response();a.clearLoginStateCookie(res);a.writeSessionCookie(res,"C".repeat(43));assert.equal(res.cookies().length,2);assert.ok(res.cookies()[0].includes(LOGIN_STATE_COOKIE_NAME));assert.ok(res.cookies()[1].includes(SESSION_COOKIE_NAME));});
test("rejects invalid cookie lifetimes and session tokens",()=>{assert.throws(()=>createSessionCookieAdapters({maxAgeSeconds:1}),/lifetime/);assert.throws(()=>createSessionCookieAdapters({loginStateTtlSeconds:1}),/lifetime/);const a=createSessionCookieAdapters();assert.throws(()=>a.writeSessionCookie({setHeader(){}},"bad"),/token/);});

test("rejects oversized cookie headers and cookie-name prefix lookalikes",()=>{
 const a=createSessionCookieAdapters(),token="D".repeat(43);
 assert.equal(a.readSessionToken({headers:{cookie:"x"+SESSION_COOKIE_NAME+"="+token}}),null);
 assert.equal(a.readSessionToken({headers:{cookie:"x".repeat(8193)+"; "+SESSION_COOKIE_NAME+"="+token}}),null);
 assert.equal(a.readLoginStateCookie({headers:{cookie:"x"+LOGIN_STATE_COOKIE_NAME+"="+"E".repeat(43)}}),null);
});
test("rejects ambiguous duplicate login and session cookies even when values match",()=>{
 const a=createSessionCookieAdapters(),token="F".repeat(43);
 assert.equal(a.readSessionToken({headers:{cookie:SESSION_COOKIE_NAME+"="+token+"; "+SESSION_COOKIE_NAME+"="+token}}),null);
 assert.equal(a.readLoginStateCookie({headers:{cookie:LOGIN_STATE_COOKIE_NAME+"="+token+"; "+LOGIN_STATE_COOKIE_NAME+"="+token}}),null);
});
test("preserves an existing scalar Set-Cookie header when appending a session cookie",()=>{
 const a=createSessionCookieAdapters();let value="existing=one; Path=/";
 const res={getHeader(name){return name==="Set-Cookie"?value:undefined;},setHeader(name,next){if(name==="Set-Cookie")value=next;}};
 a.writeSessionCookie(res,"G".repeat(43));
 assert.deepEqual(value,["existing=one; Path=/",SESSION_COOKIE_NAME+"="+"G".repeat(43)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200"]);
});
