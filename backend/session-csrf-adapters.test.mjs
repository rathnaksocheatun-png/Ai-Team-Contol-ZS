import test from "node:test";import assert from "node:assert/strict";import{createSessionCsrfAdapters}from"./session-csrf-adapters.mjs";
const session="S".repeat(43),csrf="C".repeat(43);
test("issues CSRF token only from the secure session cookie reader",async()=>{let seen;const a=createSessionCsrfAdapters({readSessionToken:async request=>{seen=request;return session;},sessionService:{async issueCsrfToken(token){assert.equal(token,session);return csrf;},async consumeCsrfToken(){return true;}}});const request={headers:{}};assert.equal(await a.issueCsrfToken({request}),csrf);assert.equal(seen,request);});
test("verifies header token against the session-bound one-time service",async()=>{let args;const a=createSessionCsrfAdapters({readSessionToken:async()=>session,sessionService:{async issueCsrfToken(){return csrf;},async consumeCsrfToken(...values){args=values;return true;}}});assert.equal(await a.verifyCsrfToken({request:{headers:{"x-csrf-token":csrf}}}),true);assert.deepEqual(args,[session,csrf]);});
test("rejects absent session, malformed token, and missing adapter dependencies",async()=>{const a=createSessionCsrfAdapters({readSessionToken:async()=>null,sessionService:{async issueCsrfToken(){return csrf;},async consumeCsrfToken(){throw Error("must not run");}}});assert.equal(await a.issueCsrfToken({request:{}}),null);assert.equal(await a.verifyCsrfToken({request:{headers:{"x-csrf-token":csrf}}}),false);assert.throws(()=>createSessionCsrfAdapters({}),/session reader/);});
test("fails closed when the session reader or CSRF service throws",async()=>{
 const throwingReader=createSessionCsrfAdapters({readSessionToken:async()=>{throw Error("private session detail");},sessionService:{async issueCsrfToken(){return csrf;},async consumeCsrfToken(){return true;}}});
 assert.equal(await throwingReader.issueCsrfToken({request:{}}),null);
 assert.equal(await throwingReader.verifyCsrfToken({request:{headers:{"x-csrf-token":csrf}}}),false);
 const throwingIssuer=createSessionCsrfAdapters({readSessionToken:async()=>session,sessionService:{async issueCsrfToken(){throw Error("private issuer detail");},async consumeCsrfToken(){return true;}}});
 assert.equal(await throwingIssuer.issueCsrfToken({request:{}}),null);
 const throwingConsumer=createSessionCsrfAdapters({readSessionToken:async()=>session,sessionService:{async issueCsrfToken(){return csrf;},async consumeCsrfToken(){throw Error("private verifier detail");}}});
 assert.equal(await throwingConsumer.verifyCsrfToken({request:{headers:{"x-csrf-token":csrf}}}),false);
});
test("rejects malformed CSRF tokens returned by the issuer",async()=>{
 const a=createSessionCsrfAdapters({readSessionToken:async()=>session,sessionService:{async issueCsrfToken(){return "not-a-valid-token";},async consumeCsrfToken(){return true;}}});
 assert.equal(await a.issueCsrfToken({request:{}}),null);
});
