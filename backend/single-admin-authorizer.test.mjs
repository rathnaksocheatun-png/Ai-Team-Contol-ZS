import test from "node:test";
import assert from "node:assert/strict";
import {createSingleAdminAuthorizer} from "./single-admin-authorizer.mjs";
const issuer="https://identity.example.test/",subject="stable-admin-subject",adminId="11111111-1111-4111-8111-111111111111";
test("only the one configured OIDC subject mapped to the authenticated user is admin",async()=>{
 let queryArgs;const authorize=createSingleAdminAuthorizer({pool:{async query(sql,args){queryArgs=args;return{rows:[{id:adminId}]};}},issuer,subject});
 assert.equal(await authorize({userId:adminId}),true);assert.deepEqual(queryArgs,[issuer+"|"+subject]);
 assert.equal(await authorize({userId:"22222222-2222-4222-8222-222222222222"}),false);
});
test("missing or malformed actor never becomes admin",async()=>{
 let queries=0;const authorize=createSingleAdminAuthorizer({pool:{async query(){queries++;return{rows:[{id:adminId}]};}},issuer,subject});
 assert.equal(await authorize(null),false);assert.equal(await authorize({userId:""}),false);assert.equal(queries,0);
});
test("admin identity configuration is required and validated",()=>{
 const pool={async query(){return{rows:[]};}};
 assert.throws(()=>createSingleAdminAuthorizer({pool,issuer,subject:""}),/subject/);
 assert.throws(()=>createSingleAdminAuthorizer({pool,issuer:"http://bad.test",subject}),/issuer/);
});
