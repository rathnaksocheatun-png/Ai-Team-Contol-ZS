import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/railway-staging.yml", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("./package.json", import.meta.url), "utf8"));

test("staging deployment is never triggered by a push", () => {
  assert.doesNotMatch(workflow, /^\\s+push:/m);
  assert.match(workflow, /^  workflow_dispatch:/m);
});

test("staging deployment requires explicit manual boolean approval", () => {
  assert.match(workflow, /confirm_staging_deploy:/);
  assert.match(workflow, /required: true\\s+type: boolean\\s+default: false/);
  assert.match(workflow, /if:\\s*>-[\\s\\S]*?inputs\\.confirm_staging_deploy == true/);
  assert.match(workflow, /github\\.ref == 'refs\\/heads\\/staging'/);
});

test("staging deployment requires reviewed runtime and isolated database readiness", () => {
  assert.match(workflow, /vars\\.STAGING_RUNTIME_READY == 'true'/);
  assert.match(workflow, /vars\\.STAGING_DATABASE_ISOLATED == 'true'/);
  assert.match(workflow, /test -f staging-runtime\\.mjs/);
  assert.match(workflow, /test -f staging-runtime\\.test\\.mjs/);
  assert.match(workflow, /test -f staging-server\\.mjs/);
  assert.match(workflow, /node --check staging-server\\.mjs/);
  assert.match(workflow, /p\\.scripts\\?\\.start !== "node server\\.mjs" \\|\\| p\\.scripts\\?\\.\\["start:staging"\\] !== "node staging-server\\.mjs"/);
  assert.match(workflow, /node --test staging-runtime\\.test\\.mjs/);
});

test("production and staging use separate explicit process commands", () => {
  assert.equal(packageJson.scripts.start, "node server.mjs");
  assert.equal(packageJson.scripts["start:staging"], "node staging-server.mjs");
  assert.match(workflow, /npm test/);
  assert.match(workflow, /start:staging/);
});

test("staging deploy requires explicit Railway project and service targets", () => {
  assert.match(workflow, /RAILWAY_PROJECT_ID: \\$\\{\\{ vars\\.RAILWAY_PROJECT_ID \\}\\}/);
  assert.match(workflow, /RAILWAY_SERVICE_ID: \\$\\{\\{ vars\\.RAILWAY_SERVICE_ID \\}\\}/);
  assert.match(workflow, /Missing RAILWAY_PROJECT_ID/);
  assert.match(workflow, /Missing RAILWAY_SERVICE_ID/);
  assert.match(workflow, /railway up --project "\\$\\{RAILWAY_PROJECT_ID\\}" --service "\\$\\{RAILWAY_SERVICE_ID\\}" --environment staging --ci/);
});

test("staging deployment remains behind tests and protected environment", () => {
  assert.match(workflow, /deploy-staging:[\\s\\S]*?needs: test/);
  assert.match(workflow, /deploy-staging:[\\s\\S]*?environment: railway-staging/);
  assert.doesNotMatch(workflow, /--environment production/);
});

test("workflow uses read-only GitHub repository permissions", () => {
  assert.match(workflow, /permissions:\\s+contents: read/);
  assert.doesNotMatch(workflow, /pull-requests:\\s+write|contents:\\s+write/);
});
