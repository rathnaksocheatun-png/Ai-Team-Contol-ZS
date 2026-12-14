import test from "node:test";
import assert from "node:assert/strict";
import { PostgresGitHubAccountStore } from "./postgres-github-account-store.mjs";
test("uses owner-scoped parameterized queries and bounds account list",async()=>{const calls=[];const store=new PostgresGitHubAccountStore({pool:{async query(sql,params){calls.push({sql,params});return{rows:[{id:"a",login:"owner",account_type:"Organization",connected_at:"now",revoked_at:null}]};}}});const rows=await store.listForUser("u",999);assert.equal(rows[0].login,"owner");assert.deepEqual(calls[0].params,["u",100]);assert.match(calls[0].sql,/user_id = \$1/);});
test("account lookup is scoped to user and account id",async()=>{const calls=[];const store=new PostgresGitHubAccountStore({pool:{async query(sql,params){calls.push({sql,params});return{rows:[]};}}});assert.equal(await store.getForUser("u","a"),null);assert.deepEqual(calls[0].params,["u","a"]);assert.match(calls[0].sql,/user_id = \$1 AND id = \$2/);});
test("requires a query-capable PostgreSQL pool",()=>assert.throws(()=>new PostgresGitHubAccountStore({pool:{}}),/PostgreSQL query pool/));
