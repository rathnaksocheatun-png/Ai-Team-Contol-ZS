import test from "node:test"; import assert from "node:assert/strict"; import { PostgresSessionService } from "./postgres-session-service.mjs"; import { createHash } from "node:crypto";
test("issues opaque session and persists only token hash",async()=>{let args;const pool={async query(sql,values){args={sql,values};return {rows:[]};}};const userStore={async resolveVerifiedIdentity(){return "11111111-1111-4111-8111-111111111111";}};const service=new PostgresSessionService({pool,userStore,audience:"app",now:()=>1000,makeId:()=>"22222222-2222-4222-8222-222222222222",makeToken:()=>"T".repeat(43)});const token=await service.issue({issuer:"https://issuer.example",subject:"sub"});assert.equal(token,"T".repeat(43));assert.match(args.sql,/INSERT INTO app_sessions/);assert.equal(args.values[2].length,64);assert.notEqual(args.values[2],token);});
test("verifies only active non-revoked sessions and returns OIDC claims",async()=>{let args;const pool={async query(sql,values){args={sql,values};return {rows:[{issuer:"https://issuer.example",subject:"sub",audience:"app",issued_at:1000,expires_at:2000}]};}};const service=new PostgresSessionService({pool,userStore:{async resolveVerifiedIdentity(){return "11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.deepEqual(await service.verify("T".repeat(43)),{iss:"https://issuer.example",sub:"sub",aud:"app",iat:1000,exp:2000});assert.equal(args.values[1],1500);});
test("revokes session by token hash",async()=>{let args;const pool={async query(sql,values){args={sql,values};return {rows:[{id:"s"}]};}};const service=new PostgresSessionService({pool,userStore:{async resolveVerifiedIdentity(){return "11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.revoke("T".repeat(43)),true);assert.equal(args.values[0].length,64);assert.match(args.sql,/revoked_at/);});
test("rejects malformed tokens and invalid session configuration",async()=>{const pool={async query(){return {rows:[]};}};const service=new PostgresSessionService({pool,userStore:{async resolveVerifiedIdentity(){return "11111111-1111-4111-8111-111111111111";}},audience:"app"});assert.equal(await service.verify("bad"),null);assert.equal(await service.revoke("bad"),false);assert.throws(()=>new PostgresSessionService({pool,userStore:{},audience:"app"}),/user store/);});

test("issues session-bound CSRF token only for an active session and stores its hash",async()=>{let args;const service=new PostgresSessionService({pool:{async query(sql,values){args={sql,values};return{rows:[{id:"session"}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>50,makeToken:()=>"C".repeat(43)});assert.equal(await service.issueCsrfToken("S".repeat(43)),"C".repeat(43));assert.match(args.sql,/csrf_token_hash/);assert.equal(args.values[1].length,64);assert.notEqual(args.values[1],"C".repeat(43));});
test("consumes CSRF token once with timing-safe hash comparison and active session checks",async()=>{const calls=[];const csrfHash=createHash("sha256").update("C".repeat(43)).digest("hex");const service=new PostgresSessionService({pool:{async query(sql,values){calls.push({sql,values});return calls.length===1?{rows:[{csrf_token_hash:csrfHash}]}:{rows:[{id:"session"}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>75});assert.equal(await service.consumeCsrfToken("S".repeat(43),"C".repeat(43)),true);assert.equal(calls.length,2);assert.match(calls[1].sql,/csrf_token_hash=NULL/);});
test("rejects wrong or malformed CSRF token without consuming another token",async()=>{let calls=0;const service=new PostgresSessionService({pool:{async query(){calls++;return{rows:[{csrf_token_hash:"0".repeat(64)}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app"});assert.equal(await service.consumeCsrfToken("S".repeat(43),"C".repeat(43)),false);assert.equal(calls,1);assert.equal(await service.consumeCsrfToken("bad","C".repeat(43)),false);assert.equal(calls,1);});

test("fails closed on an invalid session clock before verification database access",async()=>{let calls=0;const service=new PostgresSessionService({pool:{async query(){calls++;return{rows:[]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>Number.NaN});await assert.rejects(()=>service.verify("T".repeat(43)),/clock unavailable/);assert.equal(calls,0);});
test("fails closed on an invalid session clock before revocation database access",async()=>{let calls=0;const service=new PostgresSessionService({pool:{async query(){calls++;return{rows:[]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>-1});await assert.rejects(()=>service.revoke("T".repeat(43)),/clock unavailable/);assert.equal(calls,0);});
test("revocation atomically clears the CSRF token hash",async()=>{let query,args;const service=new PostgresSessionService({pool:{async query(sql,values){query=sql;args=values;return{rows:[{id:"s"}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.revoke("T".repeat(43)),true);assert.match(query,/csrf_token_hash=NULL/);assert.equal(args[1],1500);});
test("cleans expired sessions in a bounded parameterized batch without deleting live sessions",async()=>{let query,args;const service=new PostgresSessionService({pool:{async query(sql,values){query=sql;args=values;return{rows:[{deleted_count:3}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>2000});assert.equal(await service.cleanupExpired({limit:3}),3);assert.match(query,/expires_at <= \$1/);assert.match(query,/LIMIT \$2 FOR UPDATE SKIP LOCKED/);assert.match(query,/DELETE FROM app_sessions/);assert.deepEqual(args,[2000,3]);});
test("uses default session cleanup batch size and rejects invalid limits before database access",async()=>{let calls=0,args;const service=new PostgresSessionService({pool:{async query(_sql,values){calls++;args=values;return{rows:[{deleted_count:0}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>2500});assert.equal(await service.cleanupExpired(),0);assert.deepEqual(args,[2500,100]);for(const limit of [0,-1,1.5,1001,Number.NaN])await assert.rejects(()=>service.cleanupExpired({limit}),/batch size/);assert.equal(calls,1);});
test("fails closed on invalid cleanup clock and invalid deletion count",async()=>{let calls=0;const pool={async query(){calls++;return{rows:[{deleted_count:101}]};}};const invalidClock=new PostgresSessionService({pool,userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>Number.POSITIVE_INFINITY});await assert.rejects(()=>invalidClock.cleanupExpired(),/clock unavailable/);assert.equal(calls,0);const invalidCount=new PostgresSessionService({pool,userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>3000});await assert.rejects(()=>invalidCount.cleanupExpired(),/result is invalid/);assert.equal(calls,1);});

test("fails closed on an invalid session clock before trusted identity lookup or database access",async()=>{let identityCalls=0,databaseCalls=0;const service=new PostgresSessionService({pool:{async query(){databaseCalls++;return{rows:[]};}},userStore:{async resolveVerifiedIdentity(){identityCalls++;return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>Number.NaN});await assert.rejects(()=>service.issue({issuer:"https://issuer.example",subject:"sub"}),/clock unavailable/);assert.equal(identityCalls,0);assert.equal(databaseCalls,0);});

test("rejects an unsafe session expiry before identity lookup or database access",async()=>{let identityCalls=0,databaseCalls=0;const service=new PostgresSessionService({pool:{async query(){databaseCalls++;return{rows:[]};}},userStore:{async resolveVerifiedIdentity(){identityCalls++;return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>Number.MAX_SAFE_INTEGER-100});await assert.rejects(()=>service.issue({issuer:"https://issuer.example",subject:"sub"}),/expiry unavailable/);assert.equal(identityCalls,0);assert.equal(databaseCalls,0);});

test("rejects persisted session rows with unsafe, future, or inconsistent claim timestamps",async()=>{const invalidRows=[{issued_at:-1,expires_at:2000},{issued_at:1501,expires_at:2000},{issued_at:1000,expires_at:1500},{issued_at:1.5,expires_at:2000},{issued_at:"9007199254740992",expires_at:9007199254742000},{issued_at:1000,expires_at:"9007199254740992"}];for(const timestamps of invalidRows){const service=new PostgresSessionService({pool:{async query(){return{rows:[{issuer:"https://issuer.example",subject:"sub",audience:"app",issued_at:1000,expires_at:2000,...timestamps}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.verify("T".repeat(43)),null);}});
test("rejects persisted sessions whose lifetime exceeds the configured maximum", async () => {
  const rows = [
    { issued_at: 1000, expires_at: 44201 },
    { issued_at: 1000, expires_at: 100000 }
  ];
  for (const timestamps of rows) {
    const service = new PostgresSessionService({
      pool: { async query() { return { rows: [{ issuer: "https://issuer.example", subject: "sub", audience: "app", ...timestamps }] }; } },
      userStore: { async resolveVerifiedIdentity() { return "11111111-1111-4111-8111-111111111111"; } },
      audience: "app",
      now: () => 1500
    });
    assert.equal(await service.verify("T".repeat(43)), null);
  }

  const shorterConfiguredLifetime = new PostgresSessionService({
    pool: { async query() { return { rows: [{ issuer: "https://issuer.example", subject: "sub", audience: "app", issued_at: 1000, expires_at: 4601 }] }; } },
    userStore: { async resolveVerifiedIdentity() { return "11111111-1111-4111-8111-111111111111"; } },
    audience: "app",
    lifetimeSeconds: 3600,
    now: () => 1500
  });
  assert.equal(await shorterConfiguredLifetime.verify("T".repeat(43)), null);
});

test("rejects persisted session rows with missing identity claims",async()=>{for(const fields of [{issuer:""},{subject:""},{subject:"x".repeat(256)},{audience:""}]){const service=new PostgresSessionService({pool:{async query(){return{rows:[{issuer:"https://issuer.example",subject:"sub",audience:"app",issued_at:1000,expires_at:2000,...fields}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.verify("T".repeat(43)),null);}});

test("rejects persisted sessions issued for a different configured audience",async()=>{const service=new PostgresSessionService({pool:{async query(){return{rows:[{issuer:"https://issuer.example",subject:"sub",audience:"another-app",issued_at:1000,expires_at:2000}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.verify("T".repeat(43)),null);});

test("rejects persisted session issuers longer than the issuance boundary",async()=>{const service=new PostgresSessionService({pool:{async query(){return{rows:[{issuer:"i".repeat(513),subject:"sub",audience:"app",issued_at:1000,expires_at:2000}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.verify("T".repeat(43)),null);});

test("rejects non-canonical persisted timestamp representations",async()=>{const invalidValues=[""," ","+1000","01","1e3","0x3e8","1000.0","-0",true,false,null];for(const value of invalidValues){const service=new PostgresSessionService({pool:{async query(){return{rows:[{issuer:"https://issuer.example",subject:"sub",audience:"app",issued_at:value,expires_at:2000}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.verify("T".repeat(43)),null,JSON.stringify(value));}const validStringValues=new PostgresSessionService({pool:{async query(){return{rows:[{issuer:"https://issuer.example",subject:"sub",audience:"app",issued_at:"1000",expires_at:"2000"}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.deepEqual(await validStringValues.verify("T".repeat(43)),{iss:"https://issuer.example",sub:"sub",aud:"app",iat:1000,exp:2000});});

test("rejects invalid issuer URLs before identity lookup or database access",async()=>{let identities=0,queries=0;const service=new PostgresSessionService({pool:{async query(){queries++;return{rows:[]};}},userStore:{async resolveVerifiedIdentity(){identities++;return"11111111-1111-4111-8111-111111111111";}},audience:"app"});for(const issuer of ["http://issuer.example","javascript:alert(1)","https://user:pass@issuer.example","https://issuer.example/path?query=1","https://issuer.example/path#fragment","https://issuer.example/with space","not-a-url"]){await assert.rejects(()=>service.issue({issuer,subject:"sub"}),/issuer is invalid/);}assert.equal(identities,0);assert.equal(queries,0);});
test("rejects invalid persisted issuer URLs during session verification",async()=>{for(const issuer of ["http://issuer.example","https://issuer.example/path?query=1","https://user:pass@issuer.example","not-a-url"]){const service=new PostgresSessionService({pool:{async query(){return{rows:[{issuer,subject:"sub",audience:"app",issued_at:1000,expires_at:2000}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.verify("T".repeat(43)),null);}});

test("accepts canonical HTTPS issuer origins and paths without URL normalization",async()=>{for(const issuer of ["https://issuer.example","https://issuer.example/","https://issuer.example/tenant/issuer"]){let identityInput,stored;const service=new PostgresSessionService({pool:{async query(_sql,values){stored=values[3];return{rows:[]};}},userStore:{async resolveVerifiedIdentity(input){identityInput=input;return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1000,makeToken:()=>"T".repeat(43)});await service.issue({issuer,subject:"sub"});assert.equal(identityInput.issuer,issuer);assert.equal(stored,issuer);}});
test("rejects issuer URLs that the URL parser would silently normalize",async()=>{let identities=0,queries=0;const service=new PostgresSessionService({pool:{async query(){queries++;return{rows:[]};}},userStore:{async resolveVerifiedIdentity(){identities++;return"11111111-1111-4111-8111-111111111111";}},audience:"app"});for(const issuer of ["HTTPS://issuer.example","https://ISSUER.example","https://issuer.example:443","https://issuer.example/a/../b","https://issuer.example/./issuer"]){await assert.rejects(()=>service.issue({issuer,subject:"sub"}),/issuer is invalid/);}assert.equal(identities,0);assert.equal(queries,0);});
test("rejects persisted issuer URLs with non-canonical normalized spellings",async()=>{for(const issuer of ["HTTPS://issuer.example","https://ISSUER.example","https://issuer.example:443","https://issuer.example/a/../b","https://issuer.example/./issuer"]){const service=new PostgresSessionService({pool:{async query(){return{rows:[{issuer,subject:"sub",audience:"app",issued_at:1000,expires_at:2000}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.verify("T".repeat(43)),null,issuer);}});

test("accepts the maximum-length printable ASCII subject without changing it",async()=>{const subject="s".repeat(255);let resolved,stored;const service=new PostgresSessionService({pool:{async query(_sql,values){stored=values[4];return{rows:[]};}},userStore:{async resolveVerifiedIdentity(input){resolved=input.subject;return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1000,makeToken:()=>"T".repeat(43)});await service.issue({issuer:"https://issuer.example",subject});assert.equal(resolved,subject);assert.equal(stored,subject);});
test("rejects non-ASCII and control-character subjects before identity lookup or database access",async()=>{let identities=0,queries=0;const service=new PostgresSessionService({pool:{async query(){queries++;return{rows:[]};}},userStore:{async resolveVerifiedIdentity(){identities++;return"11111111-1111-4111-8111-111111111111";}},audience:"app"});for(const subject of ["s".repeat(256),"subject-☃","subject-\u0000","subject-\nline","   "])await assert.rejects(()=>service.issue({issuer:"https://issuer.example",subject}),/subject is invalid/);assert.equal(identities,0);assert.equal(queries,0);});
test("rejects persisted non-ASCII and control-character subject claims",async()=>{for(const subject of ["subject-☃","subject-\u0000","subject-\nline","s".repeat(256)]){const service=new PostgresSessionService({pool:{async query(){return{rows:[{issuer:"https://issuer.example",subject,audience:"app",issued_at:1000,expires_at:2000}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience:"app",now:()=>1500});assert.equal(await service.verify("T".repeat(43)),null,JSON.stringify(subject));}});


test("accepts a maximum-length printable audience identifier without normalization",async()=>{const audience="a".repeat(255);let stored;const service=new PostgresSessionService({pool:{async query(_sql,values){stored=values[5];return{rows:[]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience,now:()=>1000,makeToken:()=>"T".repeat(43)});await service.issue({issuer:"https://issuer.example",subject:"sub"});assert.equal(stored,audience);});
test("rejects empty, whitespace, control, non-ASCII, and oversized audiences at construction",async()=>{const pool={async query(){throw new Error("database must not be accessed");}};const userStore={async resolveVerifiedIdentity(){throw new Error("identity lookup must not run");}};for(const audience of [""," "," app","app ","app name","app\nname","app-☃","a".repeat(256),null,42])assert.throws(()=>new PostgresSessionService({pool,userStore,audience}),/audience is invalid/);});
test("preserves valid audience identifiers exactly during issuance and verification",async()=>{for(const audience of ["app","my-app:v2","https://app.example/audience"]){let stored;const service=new PostgresSessionService({pool:{async query(_sql,values){if(_sql.startsWith("INSERT")){stored=values[5];return{rows:[]};}return{rows:[{issuer:"https://issuer.example",subject:"sub",audience,issued_at:1000,expires_at:2000}]};}},userStore:{async resolveVerifiedIdentity(){return"11111111-1111-4111-8111-111111111111";}},audience,now:()=>1500,makeToken:()=>"T".repeat(43)});await service.issue({issuer:"https://issuer.example",subject:"sub"});assert.equal(stored,audience);assert.equal((await service.verify("T".repeat(43))).aud,audience);}});

test("rejects invalid resolved user UUID before generating a token or writing a session", async () => {
  for (const userId of [undefined, null, "", " ", "user-123", "11111111-1111-4111-8111-11111111111"]) {
    let tokenCalls = 0;
    let databaseCalls = 0;
    const service = new PostgresSessionService({
      pool: { async query() { databaseCalls++; return { rows: [] }; } },
      userStore: { async resolveVerifiedIdentity() { return userId; } },
      audience: "app",
      now: () => 1000,
      makeToken: () => { tokenCalls++; return "T".repeat(43); }
    });
    await assert.rejects(
      () => service.issue({ issuer: "https://issuer.example", subject: "sub" }),
      /Authenticated user identity is invalid/
    );
    assert.equal(tokenCalls, 0);
    assert.equal(databaseCalls, 0);
  }
});

test("accepts a valid resolved user UUID for session issuance", async () => {
  let storedUserId;
  const userId = "11111111-1111-4111-8111-111111111111";
  const service = new PostgresSessionService({
    pool: { async query(_sql, values) { storedUserId = values[1]; return { rows: [] }; } },
    userStore: { async resolveVerifiedIdentity() { return userId; } },
    audience: "app",
    now: () => 1000,
    makeToken: () => "T".repeat(43)
  });
  await service.issue({ issuer: "https://issuer.example", subject: "sub" });
  assert.equal(storedUserId, userId);
});

 
test("rejects invalid generated session UUID before generating token or writing a session", async () => {
  for (const sessionId of [undefined, null, "", "session-uuid", "22222222-2222-4222-8222-22222222222"]) {
    let tokenCalls = 0;
    let databaseCalls = 0;
    const service = new PostgresSessionService({
      pool: { async query() { databaseCalls++; return { rows: [] }; } },
      userStore: { async resolveVerifiedIdentity() { return "11111111-1111-4111-8111-111111111111"; } },
      audience: "app",
      now: () => 1000,
      makeId: () => sessionId,
      makeToken: () => { tokenCalls++; return "T".repeat(43); }
    });
    await assert.rejects(
      () => service.issue({ issuer: "https://issuer.example", subject: "sub" }),
      /Session identifier generation failed/
    );
    assert.equal(tokenCalls, 0);
    assert.equal(databaseCalls, 0);
  }
});

test("persists a valid generated session UUID", async () => {
  let storedSessionId;
  const sessionId = "22222222-2222-4222-8222-222222222222";
  const service = new PostgresSessionService({
    pool: { async query(_sql, values) { storedSessionId = values[0]; return { rows: [] }; } },
    userStore: { async resolveVerifiedIdentity() { return "11111111-1111-4111-8111-111111111111"; } },
    audience: "app",
    now: () => 1000,
    makeId: () => sessionId,
    makeToken: () => "T".repeat(43)
  });
  await service.issue({ issuer: "https://issuer.example", subject: "sub" });
  assert.equal(storedSessionId, sessionId);
});


test("allows only one concurrent consumer to consume a session-bound CSRF token", async () => {
  const csrfToken = "C".repeat(43);
  const sessionToken = "S".repeat(43);
  const csrfHash = createHash("sha256").update(csrfToken).digest("hex");
  let storedHash = csrfHash;
  let selectCount = 0;
  let releaseSelects;
  const bothSelected = new Promise(resolve => { releaseSelects = resolve; });
  const pool = {
    async query(sql, values) {
      if (sql.startsWith("SELECT csrf_token_hash")) {
        selectCount++;
        if (selectCount === 2) releaseSelects();
        await bothSelected;
        return { rows: [{ csrf_token_hash: storedHash }] };
      }
      if (sql.startsWith("UPDATE app_sessions SET csrf_token_hash=NULL")) {
        if (storedHash !== values[1]) return { rows: [] };
        storedHash = null;
        return { rows: [{ id: "session" }] };
      }
      throw new Error("Unexpected query in CSRF concurrency test.");
    }
  };
  const service = new PostgresSessionService({
    pool,
    userStore: { async resolveVerifiedIdentity() { return "11111111-1111-4111-8111-111111111111"; } },
    audience: "app",
    now: () => 100
  });

  const outcomes = await Promise.all([
    service.consumeCsrfToken(sessionToken, csrfToken),
    service.consumeCsrfToken(sessionToken, csrfToken)
  ]);

  assert.deepEqual(outcomes.sort(), [false, true]);
  assert.equal(storedHash, null);
  assert.equal(selectCount, 2);
});


test("fails closed on an invalid clock before generating or persisting a CSRF token", async () => {
  let tokenCalls = 0;
  let databaseCalls = 0;
  const service = new PostgresSessionService({
    pool: { async query() { databaseCalls++; return { rows: [{ id: "session" }] }; } },
    userStore: { async resolveVerifiedIdentity() { return "11111111-1111-4111-8111-111111111111"; } },
    audience: "app",
    now: () => Number.NaN,
    makeToken: () => { tokenCalls++; return "C".repeat(43); }
  });

  await assert.rejects(
    () => service.issueCsrfToken("S".repeat(43)),
    /Session clock unavailable/
  );
  assert.equal(tokenCalls, 0);
  assert.equal(databaseCalls, 0);
});

test("rejects an invalid generated CSRF token before database persistence", async () => {
  let databaseCalls = 0;
  const service = new PostgresSessionService({
    pool: { async query() { databaseCalls++; return { rows: [{ id: "session" }] }; } },
    userStore: { async resolveVerifiedIdentity() { return "11111111-1111-4111-8111-111111111111"; } },
    audience: "app",
    now: () => 100,
    makeToken: () => "short"
  });

  await assert.rejects(
    () => service.issueCsrfToken("S".repeat(43)),
    /CSRF token generation failed/
  );
  assert.equal(databaseCalls, 0);
});
