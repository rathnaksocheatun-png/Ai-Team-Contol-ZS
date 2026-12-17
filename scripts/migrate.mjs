import { createConfiguredPostgresPool, ensurePostgresSchema } from "../backend/storage/postgres.mjs";

const connectionString = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Set MIGRATION_DATABASE_URL (preferred) or DATABASE_URL before running migrations.");
}

const pool = await createConfiguredPostgresPool({ connectionString });
try {
  await ensurePostgresSchema(pool);
  process.stdout.write("AI Team Control Center PostgreSQL schema is up to date.\n");
} finally {
  await pool.end();
}
