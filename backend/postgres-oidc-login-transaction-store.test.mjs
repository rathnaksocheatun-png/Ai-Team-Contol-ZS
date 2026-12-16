import test from "node:test"; import assert from "node:assert/strict"; import { PostgresOidcLoginTransactionStore } from "./postgres-oidc-login-transaction-store.mjs";
const masterKey=Buffer.alloc(32,9).toString("base64");
test("stores PKCE verifier encrypted with parameterized SQL",async()=>{let values;const pool={async query(sql,args){values=args;assert.match(sql,/INSERT INTO oidc_login_transactions/);return {rows:[]};}};const store=new PostgresOidcLoginTransactionStore({pool,masterKey});await store.put({stateHash:"a".repeat(64),nonce:"n".repeat(32),codeVerifier:"v".repeat(43),issuer:"https://issuer.example",createdAt:1000,expiresAt:301000});assert.equal(values[3].length>0,true);assert.notEqual(values[5],"v".repeat(43));});
test("atomically consumes and decrypts a non-expired PKCE verifier",async()=>{let stored,consumeArgs;const pool={async query(sql,args){if(sql.startsWith("INSERT")){stored=args;return {rows:[]};}assert.match(sql,/WITH consumed AS \(DELETE FROM oidc_login_transactions/);assert.match(sql,/expires_at_ms > \$2/);consumeArgs=args;return {rows:[{nonce:stored[1],issuer:stored[2],verifier_iv:stored[3],verifier_tag:stored[4],verifier_ciphertext:stored[5],created_at_ms:stored[6],expires_at_ms:stored[7]}]};}};const store=new PostgresOidcLoginTransactionStore({pool,masterKey,now:()=>2000});const stateHash="b".repeat(64);await store.put({stateHash,nonce:"n".repeat(32),codeVerifier:"v".repeat(43),issuer:"https://issuer.example",createdAt:1000,expiresAt:301000});const item=await store.consume({stateHash});assert.equal(consumeArgs[1],2000);assert.equal(item.codeVerifier,"v".repeat(43));assert.equal(item.stateHash,stateHash);});
test("rejects malformed transaction data and master keys",async()=>{const pool={async query(){return {rows:[]};}};assert.throws(()=>new PostgresOidcLoginTransactionStore({pool,masterKey:"bad"}),/canonical base64/);const store=new PostgresOidcLoginTransactionStore({pool,masterKey});await assert.rejects(()=>store.put({stateHash:"bad"}),/invalid/);});

test("atomically consumes but never returns an expired login transaction",async()=>{
 let stored,sql,args;
 const pool={async query(statement,values){
  if(statement.startsWith("INSERT")){stored=values;return{rows:[]};}
  sql=statement;args=values;
  return{rows:[]};
 }};
 const store=new PostgresOidcLoginTransactionStore({pool,masterKey,now:()=>301000});
 const stateHash="c".repeat(64);
 await store.put({stateHash,nonce:"n".repeat(32),codeVerifier:"v".repeat(43),issuer:"https://issuer.example",createdAt:1000,expiresAt:301000});
 assert.equal(await store.consume({stateHash}),null);
 assert.match(sql,/WITH consumed AS/);
 assert.match(sql,/expires_at_ms > \$2/);
 assert.deepEqual(args,[stateHash,301000]);
 assert.ok(stored);
});
test("fails closed when the transaction store clock is invalid",async()=>{
 const pool={async query(){throw new Error("query must not run");}};
 const store=new PostgresOidcLoginTransactionStore({pool,masterKey,now:()=>Number.NaN});
 await assert.rejects(()=>store.consume({stateHash:"d".repeat(64)}),/clock unavailable/);
});

test("cleans expired transactions in a bounded parameterized batch",async()=>{let sql,args;const pool={async query(statement,values){sql=statement;args=values;return{rows:[{deleted_count:7}]};}};const store=new PostgresOidcLoginTransactionStore({pool,masterKey,now:()=>5000});assert.equal(await store.cleanupExpired({limit:7}),7);assert.match(sql,/expires_at_ms <= \\$1/);assert.match(sql,/LIMIT \\$2 FOR UPDATE SKIP LOCKED/);assert.match(sql,/DELETE FROM oidc_login_transactions/);assert.deepEqual(args,[5000,7]);});
test("uses the default cleanup batch size",async()=>{let args;const pool={async query(_sql,values){args=values;return{rows:[{deleted_count:0}]};}};const store=new PostgresOidcLoginTransactionStore({pool,masterKey,now:()=>6000});assert.equal(await store.cleanupExpired(),0);assert.deepEqual(args,[6000,100]);});
test("rejects invalid cleanup batch sizes before database access",async()=>{let calls=0;const pool={async query(){calls++;return{rows:[]};}};const store=new PostgresOidcLoginTransactionStore({pool,masterKey});for(const limit of [0,-1,1.5,1001,Number.NaN])await assert.rejects(()=>store.cleanupExpired({limit}),/batch size/);assert.equal(calls,0);});
test("fails closed on invalid cleanup clock before database access",async()=>{let calls=0;const pool={async query(){calls++;return{rows:[]};}};const store=new PostgresOidcLoginTransactionStore({pool,masterKey,now:()=>Number.POSITIVE_INFINITY});await assert.rejects(()=>store.cleanupExpired(),/clock unavailable/);assert.equal(calls,0);});
test("rejects an invalid cleanup database count",async()=>{const pool={async query(){return{rows:[{deleted_count:1001}]};}};const store=new PostgresOidcLoginTransactionStore({pool,masterKey,now:()=>6000});await assert.rejects(()=>store.cleanupExpired(),/result is invalid/);});
