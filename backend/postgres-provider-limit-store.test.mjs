import test from "node:test";
import assert from "node:assert/strict";
import { PostgresProviderLimitStore } from "./postgres-provider-limit-store.mjs";

const user = "11111111-1111-4111-8111-111111111111";
const profile = "22222222-2222-4222-8222-222222222222";
const now = "2026-12-15T00:00:00.000Z";
const state = { status:"paused_rate_limit", source:"provider_response", observedAt:now,
  retryAt:"2026-12-15T00:00:05.000Z", lastErrorCategory:"rate_limited" };

test("persists status and audit event atomically under an owner-scoped profile lock", async () => {
  const calls = [];
  const client = {
    async query(sql, values) {
      calls.push({sql, values});
      if (sql.includes("SELECT id FROM provider_profiles")) return {rows:[{id:profile}]};
      if (sql.includes("INSERT INTO provider_limit_states")) return {rows:[{
        profile_id:profile, user_id:user, provider_id:"openai", status:state.status,
        source:state.source, observed_at:now, retry_at:state.retryAt,
        last_error_category:state.lastErrorCategory
      }]};
      return {rows:[]};
    },
    release() { calls.push({sql:"RELEASE"}); }
  };
  const store = new PostgresProviderLimitStore({pool:{async connect(){return client;},async query(){return {rows:[]};}}});
  const saved = await store.recordObservation({userId:user,profileId:profile,providerId:"openai",state,correlationId:"task-123",attemptNumber:2});
  assert.equal(saved.status,"paused_rate_limit");
  assert.equal(calls[0].sql,"BEGIN");
  assert.match(calls[1].sql,/user_id=\$2 AND provider_id=\$3 FOR UPDATE/);
  assert.match(calls[2].sql,/ON CONFLICT \(profile_id\) DO UPDATE/);
  assert.match(calls[3].sql,/INSERT INTO provider_limit_events/);
  assert.equal(calls[4].sql,"COMMIT");
});

test("rolls back when the profile is not owned by the requesting user", async () => {
  const calls=[];
  const client={async query(sql){calls.push(sql);if(sql.includes("SELECT id FROM provider_profiles"))return {rows:[]};return {rows:[]};},release(){}};
  const store=new PostgresProviderLimitStore({pool:{async connect(){return client;},async query(){return {rows:[]};}}});
  await assert.rejects(()=>store.recordObservation({userId:user,profileId:profile,providerId:"openai",state}),e=>e.statusCode===404);
  assert.deepEqual(calls,["BEGIN","SELECT id FROM provider_profiles WHERE id=$1 AND user_id=$2 AND provider_id=$3 FOR UPDATE","ROLLBACK"]);
});

test("rejects unsafe metadata before opening a database connection", async () => {
  let connected=false;
  const store=new PostgresProviderLimitStore({pool:{async connect(){connected=true;return {query:async()=>({rows:[]}),release(){}};},async query(){return {rows:[]};}}});
  await assert.rejects(()=>store.recordObservation({userId:user,profileId:profile,providerId:"openai",state:{...state,status:"mystery"}}),/Provider state is invalid/);
  await assert.rejects(()=>store.recordObservation({userId:user,profileId:profile,providerId:"openai",state,correlationId:"x".repeat(129)}),/correlationId is invalid/);
  assert.equal(connected,false);
});

test("all reads are owner-scoped and history page size is bounded", async () => {
  const calls=[];
  const pool={async query(sql,values){calls.push({sql,values});return {rows:[]};}};
  const store=new PostgresProviderLimitStore({pool:{...pool,async connect(){throw new Error("not used");}}});
  assert.equal(await store.getForProfile(user,profile),null);
  assert.deepEqual(await store.listForUser(user,500),[]);
  assert.deepEqual(await store.listEventsForProfile(user,profile,0),[]);
  assert.deepEqual(calls.map(x=>x.values),[[user,profile],[user,100],[user,profile,50]]);
  assert.ok(calls.every(x=>x.sql.includes("WHERE user_id=$1")));
});
