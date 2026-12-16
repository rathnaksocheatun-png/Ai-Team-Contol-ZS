import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import pg from "pg";
import { createPostgresAuthRateLimiter } from "../postgres-auth-rate-limiter.mjs";

if (process.env.PGDATABASE !== "ai_team_ci" || process.env.PGHOST !== "127.0.0.1") {
  throw new Error("Rate-limit integration tests may run only against the disposable local ai_team_ci PostgreSQL service.");
}

const { Pool } = pg;
const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 12,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 5000
});
const keyMaterial = "ci-only-rate-limit-key-" + randomUUID();
const clientIdentity = "ci-synthetic-client-" + randomUUID();
const now = 2_000_000_000_000;
const limit = 7;
const windowMs = 60_000;

function makeLimiter(identity, clock = () => now) {
  return createPostgresAuthRateLimiter({
    pool,
    resolveClientKey: async () => identity,
    keyMaterial,
    limits: {
      login: { limit, windowMs },
      callback: { limit: 3, windowMs },
      default: { limit: 5, windowMs }
    },
    now: clock
  });
}

function digest(action, identity) {
  return createHmac("sha256", keyMaterial)
    .update(action, "utf8").update("\0", "utf8")
    .update(identity, "utf8").digest("hex");
}

try {
  const limiter = makeLimiter(clientIdentity);
  const results = await Promise.all(
    Array.from({ length: 48 }, () => limiter({ request: {}, action: "login" }))
  );
  assert.equal(results.filter(Boolean).length, limit,
    "concurrent requests across independent PostgreSQL connections must admit exactly the configured limit");
  assert.equal(results.filter(value => value === false).length, 48 - limit);

  const stored = await pool.query(
    "SELECT client_key_sha256, action, request_count FROM auth_rate_limit_windows WHERE client_key_sha256=$1 AND action='login'",
    [digest("login", clientIdentity)]
  );
  assert.equal(stored.rowCount, 1);
  assert.equal(Number(stored.rows[0].request_count), 48);
  assert.equal(stored.rows[0].client_key_sha256, digest("login", clientIdentity));

  const separateAction = makeLimiter(clientIdentity);
  const callbackResults = await Promise.all(
    Array.from({ length: 5 }, () => separateAction({ request: {}, action: "callback" }))
  );
  assert.equal(callbackResults.filter(Boolean).length, 3,
    "callback policy must have an independent action bucket");

  const otherIdentity = "ci-synthetic-client-" + randomUUID();
  const otherClient = makeLimiter(otherIdentity);
  assert.equal(await otherClient({ request: {}, action: "login" }), true,
    "another client identity must receive an independent bucket");

  const oldIdentity = "ci-expired-client-" + randomUUID();
  const oldTime = now - 120_000;
  const oldLimiter = makeLimiter(oldIdentity, () => oldTime);
  assert.equal(await oldLimiter({ request: {}, action: "login" }), true);
  const oldHash = digest("login", oldIdentity);
  const oldRow = await pool.query(
    "SELECT count(*)::int AS count FROM auth_rate_limit_windows WHERE client_key_sha256=$1",
    [oldHash]
  );
  assert.equal(oldRow.rows[0].count, 1);

  const currentLimiter = makeLimiter("ci-prune-trigger-" + randomUUID());
  assert.equal(await currentLimiter({ request: {}, action: "login" }), true);
  const pruned = await pool.query(
    "SELECT count(*)::int AS count FROM auth_rate_limit_windows WHERE client_key_sha256=$1",
    [oldHash]
  );
  assert.equal(pruned.rows[0].count, 0,
    "an expired rate-limit bucket must be pruned by the bounded cleanup CTE");

  process.stdout.write(
    "Actual PostgreSQL authentication rate limiter: 48-way concurrent admission, action isolation, client isolation, HMAC persistence, and bounded expiry cleanup passed.\n"
  );
} finally {
  await pool.end();
}
