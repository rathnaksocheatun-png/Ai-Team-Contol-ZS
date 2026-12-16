import test from "node:test";import assert from "node:assert/strict";import{createOidcLoginFlow}from"./oidc-login-flow.mjs";
function setup(overrides={}){const transactions=new Map(),calls={exchange:[],verify:[],issued:[],sessionCookies:[],loginClears:0,revoked:[],sessionClears:0};let clock=1800000000000;
const flow=createOidcLoginFlow({issuer:"https://identity.example.test",clientId:"app-client",redirectUri:"https://app.example.test/auth/callback",now:()=>clock,
transactionStore:{async put(item){transactions.set(item.stateHash,item);},async consume({stateHash}){const value=transactions.get(stateHash);transactions.delete(stateHash);return value;}},
buildAuthorizationUrl:parameters=>{const url=new URL("https://identity.example.test/authorize");url.searchParams.set("client_id","app-client");url.searchParams.set("response_type","code");for(const [key,value] of Object.entries(parameters))url.searchParams.set(key,value);return url.href;},
completeAuthorizationCode:async input=>{calls.exchange.push(input);calls.verify.push(input);return{iss:input.issuer,aud:input.clientId,nonce:input.expectedNonce,sub:"subject-123",iat:Math.floor(clock/1000)-30,exp:Math.floor(clock/1000)+3600};},authorizeIdentity:async()=>true,
sessionService:{async issue(identity){calls.issued.push(identity);return"s".repeat(40);}},
writeSessionCookie:async(response,token)=>{calls.sessionCookies.push({response,token});},clearSessionCookie:async()=>{calls.sessionClears++;},readSessionToken:async request=>request?.sessionToken??null,revokeSession:async token=>{calls.revoked.push(token);},
readLoginStateCookie:request=>request?.loginState??null,writeLoginStateCookie:(response,state)=>{response.loginState=state;},clearLoginStateCookie:response=>{response.loginStateCleared=true;calls.loginClears++;},verifySession:async token=>token==="s".repeat(40)?{subject:"subject-123"}:null,...overrides});
return{flow,calls,transactions,setTime(value){clock=value;}};}
test("rolls back the login transaction and clears state cookie when authorization URL validation fails",async()=>{
 const {flow,transactions,calls}=setup({buildAuthorizationUrl:parameters=>{
  const url=new URL("https://identity.example.test/authorize");url.searchParams.set("client_id","app-client");url.searchParams.set("response_type","code");
  for(const [key,value] of Object.entries(parameters))url.searchParams.set(key,value);
  url.searchParams.set("state","wrong-state");return url.href;
 }});
 const response={};
 await assert.rejects(()=>flow.beginLogin({response}),{code:"unauthorized"});
 assert.equal(transactions.size,0);
 assert.equal(response.loginStateCleared,true);
 assert.equal(calls.loginClears,1);
});
test("rolls back the login transaction when writing the state cookie fails",async()=>{
 const {flow,transactions,calls}=setup({writeLoginStateCookie:()=>{throw Error("private cookie adapter detail");}});
 const response={};
 await assert.rejects(()=>flow.beginLogin({response}),/private cookie adapter detail/);
 assert.equal(transactions.size,0);
 assert.equal(response.loginStateCleared,true);
 assert.equal(calls.loginClears,1);
});
test("creates authorization URL and writes browser-bound state cookie",async()=>{const{flow,transactions}=setup(),response={};const{redirectUrl}=await flow.beginLogin({response});const url=new URL(redirectUrl);assert.equal(url.origin,"https://identity.example.test");assert.equal(url.searchParams.get("response_type"),"code");assert.equal(url.searchParams.get("code_challenge_method"),"S256");assert.ok(url.searchParams.get("state").length>=32);assert.equal(response.loginState,url.searchParams.get("state"));assert.equal(transactions.size,1);});
test("revokes the newly issued session when writing the browser cookie fails",async()=>{
 const privateDetail="private cookie adapter diagnostics";
 const {flow,calls}=setup({writeSessionCookie:async()=>{throw Error(privateDetail);}});
 const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");
 await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),error=>error.message==="Session cookie setup failed."&&!error.message.includes(privateDetail));
 assert.equal(calls.issued.length,1);
 assert.deepEqual(calls.revoked,["s".repeat(40)]);
 assert.equal(calls.sessionCookies.length,0);
});
test("completes login after browser state, PKCE and nonce checks",async()=>{const{flow,calls}=setup(),response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");assert.deepEqual(await flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{authenticated:true});assert.equal(calls.exchange.length,1);assert.equal(calls.verify[0].expectedNonce,new URL(redirectUrl).searchParams.get("nonce"));assert.equal(calls.sessionCookies[0].token,"s".repeat(40));assert.equal(calls.loginClears,1);});
test("rejects callback from another browser before transaction consumption",async()=>{const{flow,transactions,calls}=setup(),response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:"x".repeat(43)},response:{}}),{code:"unauthorized"});assert.equal(transactions.size,1);assert.equal(calls.exchange.length,0);});
test("rejects missing browser state cookie and clears transient cookie",async()=>{const{flow,calls}=setup(),response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{},response:{}}),{code:"unauthorized"});assert.equal(calls.loginClears,1);});
test("rejects replayed login state",async()=>{const{flow}=setup(),response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}});await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});});
test("rejects expired transaction",async()=>{const{flow,setTime}=setup(),response={};const{redirectUrl}=await flow.beginLogin({response});setTime(1800000400000);const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});});
test("rejects wrong OIDC nonce before issuing a session",async()=>{const{flow,calls}=setup({completeAuthorizationCode:async input=>({iss:input.issuer,aud:input.clientId,nonce:"wrong",sub:"subject",iat:Math.floor(1800000000000/1000)-30,exp:Math.floor(1800000000000/1000)+3600})}),response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});assert.equal(calls.issued.length,0);});
test("rejects an unlisted OIDC identity before creating a user session",async()=>{const{flow,calls}=setup({authorizeIdentity:async()=>false}),response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});assert.equal(calls.issued.length,0);assert.equal(calls.sessionCookies.length,0);});
test("status reveals only a boolean for valid and absent sessions",async()=>{const{flow}=setup();assert.deepEqual(await flow.getSessionStatus({request:{}}),{authenticated:false});assert.deepEqual(await flow.getSessionStatus({request:{sessionToken:"s".repeat(40)}}),{authenticated:true});});
test("logout revokes the session and clears its cookie",async()=>{const{flow,calls}=setup();assert.deepEqual(await flow.logout({request:{sessionToken:"s".repeat(40)},response:{}}),{authenticated:false});assert.deepEqual(calls.revoked,["s".repeat(40)]);assert.equal(calls.sessionClears,1);});
test("rejects insecure issuer and redirect URI and requires durable transaction store",()=>{assert.throws(()=>setup({issuer:"http://identity.example.test"}),/HTTPS/);assert.throws(()=>createOidcLoginFlow({issuer:"https://identity.example.test",clientId:"app",redirectUri:"https://app.example.test/callback"}),/transaction storage/);});

test("rejects stale ID tokens before issuing a session",async()=>{const{flow,calls}=setup({completeAuthorizationCode:async input=>({iss:input.issuer,aud:input.clientId,nonce:input.expectedNonce,sub:"subject",iat:Math.floor(1800000000000/1000)-601,exp:Math.floor(1800000000000/1000)+3600})});const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});assert.equal(calls.issued.length,0);});
test("requires authorized party for multi-audience ID tokens",async()=>{const{flow,calls}=setup({completeAuthorizationCode:async input=>({iss:input.issuer,aud:[input.clientId,"another-client"],nonce:input.expectedNonce,sub:"subject",iat:Math.floor(1800000000000/1000)-30,exp:Math.floor(1800000000000/1000)+3600})});const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});assert.equal(calls.issued.length,0);});
test("clears browser cookie even when server-side revocation fails",async()=>{let cleared=0;const{flow}=setup({revokeSession:async()=>{throw Error("database unavailable");},clearSessionCookie:async()=>{cleared++;}});await assert.rejects(()=>flow.logout({request:{sessionToken:"s".repeat(40)},response:{}}),/database unavailable/);assert.equal(cleared,1);});
test("rejects invalid ID-token age policy",()=>{assert.throws(()=>setup({maxIdTokenAgeSeconds:30}),/age limit/);});

test("passes only verified issuer and subject to the private identity policy before session issuance",async()=>{const identities=[];const{flow,calls}=setup({authorizeIdentity:async identity=>{identities.push(identity);return identity.issuer==="https://identity.example.test/"&&identity.subject==="subject-123";}});const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}});assert.deepEqual(identities,[{issuer:"https://identity.example.test/",subject:"subject-123"}]);assert.equal(calls.issued.length,1);});

test("fails closed when private identity policy throws",async()=>{const{flow,calls}=setup({authorizeIdentity:async()=>{throw Error("private policy unavailable");}});const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});assert.equal(calls.issued.length,0);});

test("passes callback URL, PKCE verifier, state, and nonce to one complete validation adapter",async()=>{const{flow,calls}=setup(),response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}});const input=calls.exchange[0];assert.equal(new URL(input.currentUrl).searchParams.get("code"),"auth-code");assert.equal(new URL(input.currentUrl).searchParams.get("state"),state);assert.equal(input.expectedState,state);assert.equal(input.expectedNonce,new URL(redirectUrl).searchParams.get("nonce"));assert.equal(typeof input.codeVerifier,"string");assert.ok(input.codeVerifier.length>=32);});
test("rejects a raw ID-token string instead of validated claims",async()=>{const{flow,calls}=setup({completeAuthorizationCode:async()=>"eyJhbGciOiJub25lIn0.fake.signature"});const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});assert.equal(calls.issued.length,0);});


test("redacts authorization grant provider errors before returning them to callers",async()=>{
 const credential="private-token-endpoint-diagnostic-and-client-secret";
 const{flow,calls}=setup({completeAuthorizationCode:async()=>{throw new Error(credential);}});
 const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");
 await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),error=>error.code==="unauthorized"&&!error.message.includes(credential));
 assert.equal(calls.issued.length,0);
});

test("rejects invalid issuer, audience, authorized party, subject, and token time claims",async()=>{
 const now=Math.floor(1800000000000/1000);
 const mutations=[
  {iss:"https://attacker.example.test"},
  {aud:"another-client"},
  {aud:["app-client","another-client"]},
  {aud:["app-client","another-client"],azp:"another-client"},
  {sub:" "},
  {exp:now},
  {iat:now+61},
  {iat:now-601},
  {iat:now+10,exp:now+5}
 ];
 for(const mutation of mutations){
  const{flow,calls}=setup({completeAuthorizationCode:async input=>({
   iss:input.issuer,aud:input.clientId,nonce:input.expectedNonce,sub:"subject-123",
   iat:now-30,exp:now+3600,...mutation
  })});
  const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");
  await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{code:"unauthorized"});
  assert.equal(calls.issued.length,0);
 }
});

test("accepts a matching multi-audience token only when authorized party matches the client",async()=>{
 const now=Math.floor(1800000000000/1000);
 const{flow,calls}=setup({completeAuthorizationCode:async input=>({
  iss:input.issuer,aud:[input.clientId,"shared-resource"],azp:input.clientId,
  nonce:input.expectedNonce,sub:"subject-123",iat:now-30,exp:now+3600
 })});
 const response={};const{redirectUrl}=await flow.beginLogin({response});const state=new URL(redirectUrl).searchParams.get("state");
 assert.deepEqual(await flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),{authenticated:true});
 assert.equal(calls.issued.length,1);
});


test("logout clears the browser cookie even when reading the session token fails",async()=>{
 let cleared=0,revoked=0;
 const {flow}=setup({
  readSessionToken:async()=>{throw Error("private session reader diagnostics");},
  revokeSession:async()=>{revoked++;},
  clearSessionCookie:async()=>{cleared++;}
 });
 await assert.rejects(()=>flow.logout({request:{},response:{}}),/private session reader diagnostics/);
 assert.equal(cleared,1);
 assert.equal(revoked,0);
});


test("requires an explicit private identity authorization policy",()=>{
 const {flow}=setup();
 assert.equal(typeof flow.completeLogin,"function");
 assert.throws(()=>setup({authorizeIdentity:undefined}),/authorizeIdentity adapter is required/);
});

test("requires a private identity authorization policy before constructing the OIDC flow",()=>{assert.throws(()=>setup({authorizeIdentity:undefined}),/authorizeIdentity adapter is required/);});


test("callback clears transient login state cookie when its reader throws",async()=>{
 let cleared=0,exchanged=0;
 const {flow,transactions}=setup({
  readLoginStateCookie:()=>{throw Error("private login state reader diagnostics");},
  clearLoginStateCookie:()=>{cleared++;},
  completeAuthorizationCode:async()=>{exchanged++;return{};}
 });
 const response={};const{redirectUrl}=await flow.beginLogin({response});
 const state=new URL(redirectUrl).searchParams.get("state");
 await assert.rejects(
  ()=>flow.completeLogin({state,code:"auth-code",request:{},response:{}}),
  /private login state reader diagnostics/
 );
 assert.equal(cleared,1);
 assert.equal(exchanged,0);
 assert.equal(transactions.size,1);
});

test("preserves the login state reader error when cookie cleanup also fails",async()=>{
 const readerError=Error("state reader failed"),cleanupError=Error("cookie cleanup failed");
 let cleanupAttempted=false;
 const {flow}=setup({
  readLoginStateCookie:()=>{throw readerError;},
  clearLoginStateCookie:()=>{cleanupAttempted=true;throw cleanupError;}
 });
 await assert.rejects(
  ()=>flow.completeLogin({state:"s".repeat(43),code:"auth-code",request:{},response:{}}),
  error=>error===readerError
 );
 assert.equal(cleanupAttempted,true);
});


test("redacts login transaction storage errors before exposing them to callback callers",async()=>{
 const diagnostic="private database host, query, and connection credentials";
 let exchanged=0,issued=0,cleared=0;
 const {flow}=setup({
  transactionStore:{
   async put(){},
   async consume(){throw new Error(diagnostic);}
  },
  completeAuthorizationCode:async()=>{exchanged++;return{};},
  sessionService:{async issue(){issued++;return "s".repeat(40);}},
  clearLoginStateCookie:()=>{cleared++;}
 });
 const response={};
 const {redirectUrl}=await flow.beginLogin({response});
 const state=new URL(redirectUrl).searchParams.get("state");
 await assert.rejects(
  ()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),
  error=>error.code==="unavailable"&&error.message==="Login request could not be completed."&&!error.message.includes(diagnostic)
 );
 assert.equal(cleared,1);
 assert.equal(exchanged,0);
 assert.equal(issued,0);
});

test("redacts login transaction creation storage errors before exposing them to callers",async()=>{
 const diagnostic="private database host, query, and connection credentials";
 let cookieWrites=0,authorizationBuilds=0;
 const {flow}=setup({
  transactionStore:{
   async put(){throw new Error(diagnostic);},
   async consume(){throw new Error("cleanup must not run");}
  },
  writeLoginStateCookie:()=>{cookieWrites++;},
  buildAuthorizationUrl:()=>{authorizationBuilds++;return "https://identity.example.test/authorize";}
 });
 await assert.rejects(
  ()=>flow.beginLogin({response:{}}),
  error=>error.code==="unavailable"&&error.message==="Login request could not be completed."&&!error.message.includes(diagnostic)
 );
 assert.equal(cookieWrites,0);
 assert.equal(authorizationBuilds,0);
});


test("maps login-start clock exceptions to a stable error before storing a transaction",async()=>{
 const {flow,transactions}=setup({now:()=>{throw new Error("private clock diagnostics");}});
 await assert.rejects(()=>flow.beginLogin({response:{}}),error=>error.message==="Clock unavailable."&&!error.message.includes("private clock"));
 assert.equal(transactions.size,0);
});

test("maps callback clock exceptions to generic unauthorized after consuming the one-time transaction",async()=>{
 let calls=0;
 const {flow,transactions,calls:effects}=setup({now:()=>{calls++;if(calls>1)throw new Error("private clock diagnostics");return 1800000000000;}});
 const response={};
 const {redirectUrl}=await flow.beginLogin({response});
 const state=new URL(redirectUrl).searchParams.get("state");
 await assert.rejects(()=>flow.completeLogin({state,code:"auth-code",request:{loginState:state},response:{}}),error=>
  error.code==="unauthorized"&&error.message==="Login request is invalid or expired."&&!error.message.includes("private clock")
 );
 assert.equal(transactions.size,0);
 assert.equal(effects.exchange.length,0);
 assert.equal(effects.issued.length,0);
});
