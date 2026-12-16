import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { PostgresGithubWriteApprovalStore } from "../postgres-github-write-approval-store.mjs";

const { Pool } = pg;
const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 8,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 5000
});

const ownerId = "10000000-0000-4000-8000-000000000001";
const accountId = "20000000-0000-4000-8000-000000000001";
const scopes = ["contents:write", "pull_requests:write"];
const store = new PostgresGithubWriteApprovalStore({ pool });

function approvalInput({ id = randomUUID(), expiresAt = new Date(Date.now() + 60_000).toISOString() } = {}) {
  const createdAt = new Date(Date.now() - 60_000).toISOString();
  return {
    id, userId: ownerId, accountId, repositoryId: "repo-ci-approval",
    baseRef: "main", baseSha: "a".repeat(40),
    planDigest: "b".repeat(64), manifestDigest: "c".repeat(64),
    scopes, createdAt, expiresAt
  };
}

function consumeInput(v, consumedAt = new Date().toISOString()) {
  return {
    approvalId: v.id, ownerId, accountId, repositoryId: v.repositoryId,
    baseRef: v.baseRef, baseSha: v.baseSha, planDigest: v.planDigest,
    manifestDigest: v.manifestDigest, consumedAt
  };
}

async function stateFor(id) {
  const result = await pool.query(
    `SELECT a.status,
       (SELECT count(*)::int FROM github_write_approval_events e
        WHERE e.approval_id=a.id AND e.event_type='consumed') AS consumed_events,
       (SELECT count(*)::int FROM github_write_approval_events e
        WHERE e.approval_id=a.id AND e.event_type='expired') AS expired_events,
       (SELECT count(*)::int FROM github_write_approval_events e
        WHERE e.approval_id=a.id AND e.event_type='revoked') AS revoked_events
     FROM github_write_approvals a WHERE a.id=$1 AND a.user_id=$2`,
    [id, ownerId]
  );
  assert.equal(result.rowCount, 1, "approval row must remain owner-bound and present");
  return result.rows[0];
}

try {
  // Independent PostgreSQL connections race to consume one approval.
  const once = approvalInput();
  await store.createApproval(once);
  const outcomes = await Promise.all([
    store.consumeOnce(consumeInput(once)),
    store.consumeOnce(consumeInput(once))
  ]);
  assert.equal(outcomes.filter(Boolean).length, 1,
    "exactly one concurrent consumer may consume an approval");
  let state = await stateFor(once.id);
  assert.equal(state.status, "consumed");
  assert.equal(state.consumed_events, 1);
  assert.equal(state.expired_events, 0);
  assert.equal(state.revoked_events, 0);

  // An expired approval is transitioned durably and audited, not merely refused.
  const expired = approvalInput({
    expiresAt: new Date(Date.now() - 2_000).toISOString()
  });
  await store.createApproval(expired);
  assert.equal(await store.consumeOnce(consumeInput(expired)), false);
  state = await stateFor(expired.id);
  assert.equal(state.status, "expired");
  assert.equal(state.expired_events, 1);
  assert.equal(state.consumed_events, 0);

  // Revocation and consumption race on independent sessions. Whichever obtains
  // the row lock first, the final grant must be revoked and never re-consumable.
  const revokeRace = approvalInput();
  await store.createApproval(revokeRace);
  const [consumed, revoked] = await Promise.all([
    store.consumeOnce(consumeInput(revokeRace)),
    store.revoke({ approvalId: revokeRace.id, userId: ownerId })
  ]);
  assert.equal(revoked, true);
  assert.ok(consumed === true || consumed === false);
  assert.equal(await store.consumeOnce(consumeInput(revokeRace)), false);
  state = await stateFor(revokeRace.id);
  assert.equal(state.status, "revoked");
  assert.equal(state.revoked_events, 1);
  assert.equal(state.consumed_events, consumed ? 1 : 0,
    "the consume result must match the single committed consumption audit event");
  assert.ok(state.consumed_events <= 1);

  // Repeated revocation is idempotent: only the first call changes state
  // and creates an audit event.
  const repeatedRevoke = approvalInput();
  await store.createApproval(repeatedRevoke);
  assert.equal(await store.revoke({ approvalId: repeatedRevoke.id, userId: ownerId }), true);
  assert.equal(await store.revoke({ approvalId: repeatedRevoke.id, userId: ownerId }), false);
  state = await stateFor(repeatedRevoke.id);
  assert.equal(state.status, "revoked");
  assert.equal(state.revoked_events, 1);

  // A different owner cannot revoke the approval or create an audit event.
  const ownerIsolation = approvalInput();
  await store.createApproval(ownerIsolation);
  assert.equal(await store.revoke({ approvalId: ownerIsolation.id, userId: "10000000-0000-4000-8000-000000000002" }), false);
  state = await stateFor(ownerIsolation.id);
  assert.equal(state.status, "approved");
  assert.equal(state.revoked_events, 0);

  process.stdout.write(
    "Actual PostgreSQL GitHub approval lifecycle: concurrent single-use, durable expiry audit, and revoke/consume race passed.\\n"
  );
} finally {
  await pool.end();
}
