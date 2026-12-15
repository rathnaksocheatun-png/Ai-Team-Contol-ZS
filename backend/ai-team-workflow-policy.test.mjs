import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/ai-team.yml", import.meta.url), "utf8");

test("AI Team workflow is manually dispatched only", () => {
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^\s+push:|^\s+pull_request:/m);
});

test("AI Team task plan requires an explicit approval boolean", () => {
  assert.match(workflow, /plan_approved:[\s\S]*?required: true[\s\S]*?type: boolean/);
  assert.match(workflow, /if \[\[ "\$PLAN_APPROVED" != "true" \]\]/);
});

test("AI Team scaffold cannot write repositories or access secrets", () => {
  assert.match(workflow, /permissions:\s+contents: read/);
  assert.doesNotMatch(workflow, /contents:\s+write|pull-requests:\s+write|issues:\s+write/);
  assert.doesNotMatch(workflow, /secrets\.[A-Z0-9_]+/);
  assert.match(workflow, /Scaffold only: no AI APIs were called and no repository files were changed\./);
  assert.match(workflow, /Merge and deployment are never performed by this workflow\./);
});
