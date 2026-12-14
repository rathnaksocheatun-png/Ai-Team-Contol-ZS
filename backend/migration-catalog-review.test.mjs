import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { reviewMigrationCatalog } from "./migration-catalog-review.mjs";

const directory = new URL("./migrations/", import.meta.url);

async function loadCatalog() {
  const names = (await readdir(directory)).filter(name => name.endsWith(".sql"));
  return Promise.all(names.map(async filename => ({
    filename,
    sql: await readFile(new URL(filename, directory), "utf8")
  })));
}

test("migration catalog has a contiguous ordered sequence and required predecessor objects", async () => {
  const report = reviewMigrationCatalog(await loadCatalog());
  assert.equal(report.count, 12);
  assert.deepEqual(report.duplicates, []);
  assert.deepEqual(report.gaps, []);
  assert.deepEqual(report.dependencyIssues, []);
  assert.equal(report.valid, true);
  assert.deepEqual(report.orderedFiles.map(name => name.slice(0, 3)), [
    "001","002","003","004","005","006","007","008","009","010","011","012"
  ]);
});

test("catalog review rejects duplicate versions and sequence gaps", () => {
  const report = reviewMigrationCatalog([
    { filename: "001_base.sql", sql: "CREATE TABLE base(id int);" },
    { filename: "003_later.sql", sql: "SELECT 1;" },
    { filename: "003_duplicate.sql", sql: "SELECT 2;" }
  ]);
  assert.deepEqual(report.duplicates, [3]);
  assert.deepEqual(report.gaps, [{ expected: 2, found: 3 }, { expected: 3, found: 3 }]);
  assert.equal(report.valid, false);
});

test("catalog review rejects unsafe filenames", () => {
  assert.throws(() => reviewMigrationCatalog([
    { filename: "../001_base.sql", sql: "SELECT 1;" }
  ]), /Invalid migration filename/);
});
