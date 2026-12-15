import assert from "node:assert/strict";
import pg from "pg";

const { Pool } = pg;
const adminUserId = "10000000-0000-4000-8000-000000000001";
const memberUserId = "10000000-0000-4000-8000-000000000002";
const adminRecordId = "c0000000-0000-4000-8000-000000000001";
const privateRecordA = "c1000000-0000-4000-8000-000000000001";
const privateRecordB = "c1000000-0000-4000-8000-000000000002";
const roleName = "train_ai_rls_test";
const rolePassword = "ci-only-train-ai-rls-password";
const adminPool = new Pool({
  host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER, password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE, max: 3
});
let appPool;

async function asUser(pool, userId, fn, adminId = adminUserId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL app.authenticated_user_id = $1", [userId]);
    await client.query("SET LOCAL app.admin_user_id = $1", [adminId]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

try {
  await adminPool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${roleName}') THEN
        CREATE ROLE ${roleName} LOGIN PASSWORD '${rolePassword}';
      END IF;
    END $$;
  `);
  await adminPool.query("ALTER ROLE " + roleName + " WITH LOGIN PASSWORD $1", [rolePassword]);
  await adminPool.query("GRANT USAGE ON SCHEMA public TO " + roleName);
  await adminPool.query("GRANT SELECT, INSERT, UPDATE, DELETE ON admin_private_training_submissions, personal_ai_training_submissions TO " + roleName);
  await adminPool.query(
    "INSERT INTO admin_private_training_submissions(id,admin_user_id,instructions,asset_manifest) VALUES($1,$2,$3,$4::jsonb)",
    [adminRecordId,adminUserId,"admin-only synthetic content",'[{"type":"image","assetId":"admin-secret-image"}]']
  );
  await adminPool.query(
    "INSERT INTO personal_ai_training_submissions(id,owner_user_id,category,training_mode,instructions) VALUES($1,$2,'design_ux_ui','similar_to_example','private A')",
    [privateRecordA,adminUserId]
  );
  await adminPool.query(
    "INSERT INTO personal_ai_training_submissions(id,owner_user_id,category,training_mode,instructions) VALUES($1,$2,'writing_content','follow_example','private B')",
    [privateRecordB,memberUserId]
  );

  appPool = new Pool({
    host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432),
    user: roleName, password: rolePassword, database: process.env.PGDATABASE, max: 2
  });

  const memberAdminRows = await asUser(appPool, memberUserId, client =>
    client.query("SELECT id,asset_manifest FROM admin_private_training_submissions")
  );
  assert.equal(memberAdminRows.rows.length, 0, "member must not see Admin training media or metadata");

  const memberPersonalRows = await asUser(appPool, memberUserId, client =>
    client.query("SELECT id FROM personal_ai_training_submissions ORDER BY id")
  );
  assert.deepEqual(memberPersonalRows.rows.map(row => row.id), [privateRecordB], "member sees only their own personal training");

  const adminPersonalRows = await asUser(appPool, adminUserId, client =>
    client.query("SELECT id FROM personal_ai_training_submissions")
  );
  assert.deepEqual(adminPersonalRows.rows.map(row => row.id), [privateRecordA], "Admin does not gain access to another user's personal training");

  await assert.rejects(
    () => asUser(appPool, memberUserId, client =>
      client.query(
        "INSERT INTO personal_ai_training_submissions(id,owner_user_id,category,training_mode) VALUES($1,$2,'custom','custom_instructions')",
        ["c1000000-0000-4000-8000-000000000003",adminUserId]
      )
    ),
    error => error.code === "42501"
  );

  await assert.rejects(
    () => asUser(appPool, memberUserId, client =>
      client.query(
        "INSERT INTO admin_private_training_submissions(id,admin_user_id,instructions) VALUES($1,$2,'forbidden')",
        ["c0000000-0000-4000-8000-000000000002",memberUserId]
      )
    ),
    error => error.code === "42501"
  );

  console.log("Train AI PostgreSQL RLS isolation verified for Admin and separate user records.");
} finally {
  await appPool?.end();
  await adminPool.query("DROP ROLE IF EXISTS " + roleName).catch(() => {});
  await adminPool.end();
}
