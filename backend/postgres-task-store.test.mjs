import test from "node:test";
import assert from "node:assert/strict";
import {PostgresTaskStore} from "./postgres-task-store.mjs";
test("creates a draft task using bound account and repository fields",async()=>{let call;const pool={async query(sql,params){call={sql,params};return{rowCount:1,rows:[]};},async connect(){throw Error("not used");}};const store=new PostgresTaskStore({pool});const task={id:"id",userId:"user",githubAccountId:"acct",repositoryId:"repo",repositoryFullName:"owner/repo",plan:"plan",planDigest:"digest",createdAt:new Date().toISOString()};await store.createDraft(task);assert.match(call.sql,/INSERT INTO tasks/);assert.equal(call.params[2],"acct");});
test("lists only tasks belonging to the supplied user",async()=>{let params;const pool={async query(sql,p){params=p;return{rows:[]};},async connect(){}};const store=new PostgresTaskStore({pool});assert.deepEqual(await store.listForUser("user"),[]);assert.equal(params[0],"user");});
