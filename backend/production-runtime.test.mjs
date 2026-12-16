import test from "node:test";import assert from "node:assert/strict";import {validateProductionConfig,createProductionRuntime,createProductionRuntimeWithOidc} from "./production-runtime.mjs";
const makePool=()=>({async query(){return {rows:[]};},async connect(){return {async query(){return {rows:[]};},release(){}};}});
const buildOidcAuthorizationUrl=parameters=>{const url=new URL("https://identity.example.test/authorize");url.searchParams.set("client_id","client-id");url.searchParams.set("response_type","code");for(const [key,value] of Object.entries(parameters))url.searchParams.set(key,value);return url;};
const oidcAdapter={buildAuthorizationUrl:buildOidcAuthorizationUrl,completeAuthorizationCode:async()=>({iss:"https://identity.example.test/",aud:"client-id",nonce:"n",sub:"subject",iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+3600})};
const key=Buffer.alloc(32,7).toString("base64");const env={NODE_ENV:"production",OIDC_CLIENT_SECRET:"example-client-secret-long-enough",APP_ORIGIN:"https://app.example.test",OIDC_ISSUER:"https://identity.example.test",OIDC_REDIRECT_URI:"https://api.example.test/auth/callback",OIDC_CLIENT_ID:"client-id",OIDC_AUDIENCE:"ai-team-control-center",ADMIN_OIDC_SUBJECT:"single-admin-subject",DATABASE_URL:"postgresql://user:password@localhost:5432/app",VAULT_MASTER_KEY:key,PORT:"3456"};

test("production bootstrap creates one discovered adapter from server-side configuration", async () => {
 const pool=makePool();
 let factoryInput;
 const adapter={...oidcAdapter};
 const runtime=await createProductionRuntimeWithOidc({
  env,pool,isSecureRequest:()=>true,authRateLimiter:async()=>true,
  fetchImpl:async()=>({ok:true,json:async()=>({data:[]})}),
  oidcAdapterFactory:async input=>{factoryInput=input;return adapter;}
 });
 assert.deepEqual(factoryInput,{
  issuer:"https://identity.example.test/",clientId:"client-id",
  clientSecret:env.OIDC_CLIENT_SECRET,redirectUri:env.OIDC_REDIRECT_URI
 });
 assert.equal(typeof runtime.server.listen,"function");
 assert.equal("oidcClientSecret" in runtime.security,false);
});

test("validates production configuration and canonicalizes issuer",()=>{const c=validateProductionConfig(env);assert.equal(c.appOrigin,env.APP_ORIGIN);assert.equal(c.oidcIssuer,"https://identity.example.test/");assert.equal(c.port,3456);assert.equal(c.host,"0.0.0.0");assert.equal(validateProductionConfig({...env,HOST:"127.0.0.1"}).host,"127.0.0.1");assert.equal(c.vaultMasterKey,key);assert.throws(()=>validateProductionConfig({...env,APP_ORIGIN:"http://app.example.test"}),/HTTPS/);assert.throws(()=>validateProductionConfig({...env,VAULT_MASTER_KEY:"bad"}),/VAULT_MASTER_KEY/);assert.throws(()=>validateProductionConfig({...env,DATABASE_URL:"https://db.example.test"}),/PostgreSQL/);assert.throws(()=>validateProductionConfig({...env,OIDC_REDIRECT_URI:"http://api.example.test/callback"}),/HTTPS/);});
test("normalizes APP_ORIGIN with an optional trailing slash consistently",()=>{const normalized=validateProductionConfig({...env,APP_ORIGIN:"https://app.example.test/"});assert.equal(normalized.appOrigin,"https://app.example.test");assert.throws(()=>validateProductionConfig({...env,APP_ORIGIN:"https://app.example.test/dashboard"}),/safe HTTPS origin/);assert.throws(()=>validateProductionConfig({...env,APP_ORIGIN:"https://app.example.test/?next=/"}),/safe HTTPS origin/);});
test("rejects non-integer and partially numeric runtime limits", () => {
 for (const PORT of ["3456oops", "3.5", "0", "65536", ""]) {
  assert.throws(() => validateProductionConfig({...env, PORT}), /PORT must be an integer/);
 }
 for (const SESSION_LIFETIME_SECONDS of ["3600seconds", "300.5", "299", "86401", ""]) {
  assert.throws(() => validateProductionConfig({...env, SESSION_LIFETIME_SECONDS}), /SESSION_LIFETIME_SECONDS must be an integer/);
 }
 assert.equal(validateProductionConfig({...env, PORT:"65535", SESSION_LIFETIME_SECONDS:"86400"}).port, 65535);
 assert.equal(validateProductionConfig({...env, PORT:" 3456 ", SESSION_LIFETIME_SECONDS:" 300 "}).sessionLifetimeSeconds, 300);
});
test("fails closed without database, OIDC adapters, or TLS verifier",()=>{assert.throws(()=>createProductionRuntime({env}),/PostgreSQL pool/);const pool=makePool();assert.throws(()=>createProductionRuntime({env,pool}),/One discovered OIDC adapter/);assert.throws(()=>createProductionRuntime({env,pool,oidcAdapter}),/TLS transport verifier/);});
test("composes production login, cookie, session, and provider boundaries",()=>{const pool=makePool();const runtime=createProductionRuntime({env,pool,oidcAdapter,isSecureRequest:()=>true,authRateLimiter:async()=>true,fetchImpl:async()=>({ok:true,json:async()=>({data:[]})})});assert.equal(typeof runtime.server.listen,"function");assert.equal(typeof runtime.stores.sessionService.verify,"function");assert.equal(typeof runtime.stores.transactionStore.consume,"function");assert.equal(runtime.security.oidcIssuer,"https://identity.example.test/");assert.ok(runtime.stores.subscriptionStore);assert.equal(runtime.providerExecutionAdapters,null);assert.equal("vaultMasterKey" in runtime.security,false);assert.equal("databaseUrl" in runtime.security,false);});

test("requires shared authentication rate limiter in production",()=>{const pool=makePool();assert.throws(()=>createProductionRuntime({env,pool,oidcAdapter,isSecureRequest:()=>true}),/shared authentication rate limiter/);});

test("single admin activation is opt-in and never accepts a caller-provided authorizer", () => {
 const pool=makePool();
 const base={env,pool,oidcAdapter,isSecureRequest:()=>true,authRateLimiter:async()=>true,fetchImpl:async()=>({ok:true,json:async()=>({data:[]})})};
 const enabled=createProductionRuntime(base);
 assert.equal(enabled.security.singleAdminConfigured,true);
 assert.equal(enabled.security.privateAccessConfigured,true);
 assert.equal(enabled.security.memberCapacity,"unlimited");
 assert.ok(enabled.stores.providerSecretCleanupQueue);
 const alternate=validateProductionConfig({...env,ADMIN_OIDC_SUBJECT:"other-subject"}).identityPolicy;
 assert.equal(alternate.isAllowed({issuer:"https://identity.example.test/",subject:"member-999"}),true);
 assert.equal(alternate.isAdmin({issuer:"https://identity.example.test/",subject:"single-admin-subject"}),false);
 assert.equal(alternate.isAdmin({issuer:"https://identity.example.test/",subject:"other-subject"}),true);
 
});

test("production runtime requires production mode and a bounded OIDC client secret", () => {
 assert.throws(() => validateProductionConfig({...env, NODE_ENV:"development"}), /NODE_ENV/);
 assert.throws(() => validateProductionConfig({...env, OIDC_CLIENT_SECRET:"short"}), /OIDC_CLIENT_SECRET/);
 assert.throws(() => validateProductionConfig({...env, OIDC_CLIENT_SECRET:"x".repeat(4097)}), /OIDC_CLIENT_SECRET/);
 assert.equal(validateProductionConfig({...env, OIDC_CLIENT_SECRET:"a".repeat(32)}).oidcClientId, env.OIDC_CLIENT_ID);
});


test("production runtime requires complete private provider execution configuration and never enables the worker",()=>{
 const pool=makePool();
 const base={env,pool,oidcAdapter,isSecureRequest:()=>true,authRateLimiter:async()=>true,fetchImpl:async()=>({ok:true,json:async()=>({data:[]})})};
 assert.throws(()=>createProductionRuntime({...base,providerExecutionConfig:{}}),/Private encrypted execution artifact storage is not configured/);
 const runtime=createProductionRuntime(base);
 assert.equal(runtime.providerExecutionAdapters,null);
});


test("production runtime enforces preflight database host and OIDC audience constraints", () => {
 for (const DATABASE_URL of ["postgresql:relative-database", "postgresql:///missing-host", "https://db.example.test"]) {
  assert.throws(() => validateProductionConfig({...env, DATABASE_URL}), /DATABASE_URL must use PostgreSQL and include a database host/);
 }
 assert.throws(() => validateProductionConfig({...env, OIDC_AUDIENCE:"a".repeat(257)}), /OIDC_AUDIENCE is too long/);
 assert.equal(validateProductionConfig({...env, OIDC_AUDIENCE:"a".repeat(256)}).oidcAudience, "a".repeat(256));
});


test("production runtime keeps GitHub approval confirmation API explicitly disabled and routes fail closed", async () => {
 const pool=makePool();
 const runtime=createProductionRuntime({
  env,pool,oidcAdapter,
  isSecureRequest:()=>true,authRateLimiter:async()=>true,
  fetchImpl:async()=>({ok:true,json:async()=>({data:[]})})
 });
 assert.equal(runtime.security.githubWriteApprovalApiEnabled,false);
 assert.equal(runtime.security.githubWritesEnabled,false);
 await new Promise(resolve=>runtime.server.listen(0,"127.0.0.1",resolve));
 const origin="https://app.example.test";
 const base="http://127.0.0.1:"+runtime.server.address().port;
 try {
  for (const path of [
   "/api/github/write-approvals/confirmation",
   "/api/github/write-approvals/confirmation/confirm"
  ]) {
   const response=await fetch(base+path,{
    method:"POST",
    headers:{origin,"content-type":"application/json","x-csrf-token":"not-used-because-route-is-disabled"},
    body:JSON.stringify({})
   });
   assert.equal(response.status,503);
   assert.deepEqual(await response.json(),{error:"github_approval_confirmation_unavailable"});
  }
  const reviewResponse=await fetch(base+"/api/github/write-approvals/review/11111111-1111-4111-8111-111111111111",{headers:{origin}});
  assert.equal(reviewResponse.status,503);
  assert.deepEqual(await reviewResponse.json(),{error:"github_approval_review_unavailable"});
 } finally {
  await new Promise((resolve,reject)=>runtime.server.close(error=>error?reject(error):resolve()));
 }
});


test("production bootstrap rejects missing trusted dependencies before invoking OIDC discovery", async () => {
 let discoveryCalls=0;
 const factory=async()=>{discoveryCalls++;return oidcAdapter;};
 await assert.rejects(createProductionRuntimeWithOidc({
  env,pool:null,isSecureRequest:()=>true,authRateLimiter:async()=>true,
  oidcAdapterFactory:factory
 }),/PostgreSQL pool/);
 await assert.rejects(createProductionRuntimeWithOidc({
  env,pool:makePool(),isSecureRequest:undefined,authRateLimiter:async()=>true,
  oidcAdapterFactory:factory
 }),/TLS transport verifier/);
 await assert.rejects(createProductionRuntimeWithOidc({
  env,pool:makePool(),isSecureRequest:()=>true,authRateLimiter:undefined,
  oidcAdapterFactory:factory
 }),/shared authentication rate limiter/);
 assert.equal(discoveryCalls,0);
});

test("production bootstrap rejects an incomplete adapter returned by discovery", async () => {
 let discoveryCalls=0;
 await assert.rejects(createProductionRuntimeWithOidc({
  env,pool:makePool(),isSecureRequest:()=>true,authRateLimiter:async()=>true,
  oidcAdapterFactory:async()=>{discoveryCalls++;return {buildAuthorizationUrl(){return "https://identity.example.test/authorize";}};}
 }),/One discovered OIDC adapter/);
 assert.equal(discoveryCalls,1);
});
