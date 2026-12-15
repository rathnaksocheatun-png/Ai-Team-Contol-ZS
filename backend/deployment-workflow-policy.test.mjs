import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/railway-staging.yml", import.meta.url), "utf8");

test("staging deployment is never triggered by a push", () => {
  assert.doesNotMatch(workflow, /^\s+push:/m);
  assert.match(workflow, /^  workflow_dispatch:/m);
});

test("staging deployment requires explicit manual boolean approval", () => {
  assert.match(workflow, /confirm_staging_deploy:/);
  assert.match(workflow, /required: true\s+type: boolean\s+default: false/);
  assert.match(workflow, /if: inputs\.confirm_staging_deploy == true && github\.ref == 'refs\/heads\/staging'/);
});

test("staging deployment remains behind tests and protected environment", () => {
  assert.match(workflow, /deploy-staging:[\s\S]*?needs: test/);
  assert.match(workflow, /deploy-staging:[\s\S]*?environment: railway-staging/);
  assert.match(workflow, /railway up --service "\$\{RAILWAY_SERVICE_ID\}" --environment staging --ci/);
  assert.doesNotMatch(workflow, /--environment production/);
});

test("workflow uses read-only GitHub repository permissions", () => {
  assert.match(workflow, /permissions:\s+contents: read/);
  assert.doesNotMatch(workflow, /pull-requests:\s+write|contents:\s+write/);
});
