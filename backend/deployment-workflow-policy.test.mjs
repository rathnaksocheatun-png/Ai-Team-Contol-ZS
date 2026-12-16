import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/railway-staging.yml", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("./package.json", import.meta.url), "utf8"));

test("staging deployment is manual-only", () => {
  assert.ok(workflow.includes("  workflow_dispatch:"));
  assert.ok(!workflow.includes("\n  push:"));
  assert.ok(workflow.includes("confirm_staging_deploy:"));
  assert.ok(workflow.includes("required: true"));
  assert.ok(workflow.includes("type: boolean"));
  assert.ok(workflow.includes("default: false"));
  assert.ok(workflow.includes("inputs.confirm_staging_deploy == true"));
  assert.ok(workflow.includes("github.ref == 'refs/heads/staging'"));
});

test("staging deployment requires runtime and database isolation gates", () => {
  assert.ok(workflow.includes("vars.STAGING_RUNTIME_READY == 'true'"));
  assert.ok(workflow.includes("vars.STAGING_DATABASE_ISOLATED == 'true'"));
  assert.ok(workflow.includes("test -f staging-runtime.mjs"));
  assert.ok(workflow.includes("test -f staging-runtime.test.mjs"));
  assert.ok(workflow.includes("test -f staging-server.mjs"));
  assert.ok(workflow.includes("node --check staging-server.mjs"));
  assert.ok(workflow.includes('p.scripts?.start !== "node server.mjs"'));
  assert.ok(workflow.includes('p.scripts?.["start:staging"] !== "node staging-server.mjs"'));
  assert.ok(workflow.includes("node --test staging-runtime.test.mjs"));
});

test("production and staging use separate explicit process commands", () => {
  assert.equal(packageJson.scripts.start, "node server.mjs");
  assert.equal(packageJson.scripts["start:staging"], "node staging-server.mjs");
  assert.ok(workflow.includes("start:staging"));
});

test("staging deploy requires explicit Railway project and service targets", () => {
  assert.ok(workflow.includes("RAILWAY_PROJECT_ID: ${{ vars.RAILWAY_PROJECT_ID }}"));
  assert.ok(workflow.includes("RAILWAY_SERVICE_ID: ${{ vars.RAILWAY_SERVICE_ID }}"));
  assert.ok(workflow.includes("Missing RAILWAY_PROJECT_ID"));
  assert.ok(workflow.includes("Missing RAILWAY_SERVICE_ID"));
  assert.ok(workflow.includes('railway up --project "${RAILWAY_PROJECT_ID}" --service "${RAILWAY_SERVICE_ID}" --environment staging --ci'));
});

test("staging deployment remains behind tests and protected environment", () => {
  assert.ok(workflow.includes("needs: test"));
  assert.ok(workflow.includes("environment: railway-staging"));
  assert.ok(!workflow.includes("--environment production"));
});

test("workflow uses read-only GitHub repository permissions", () => {
  assert.ok(workflow.includes("contents: read"));
  assert.ok(!workflow.includes("contents: write"));
  assert.ok(!workflow.includes("pull-requests: write"));
});
