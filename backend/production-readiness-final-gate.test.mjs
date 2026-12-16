import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
test("final gate documents that production approval and write paths remain disabled",async()=>{
 const source=await readFile(new URL("./production-runtime.mjs",import.meta.url),"utf8");
 assert.match(source,/githubWriteApprovalApiEnabled:\s*false/);
 assert.match(source,/githubWritesEnabled:\s*false/);
 assert.match(source,/createExecutionWorkerRuntime\(\{\s*queueStore:\s*executionQueueStore,\s*enabled:\s*false/);
 assert.doesNotMatch(source,/createGithubPullRequestExecutor|createGithubMergeExecutor|createDeploymentExecutor/);
});
test("final gate names all human-only activation prerequisites",async()=>{
 const source=await readFile(new URL("./PHASE231_PRODUCTION_READINESS_FINAL_GATE.md",import.meta.url),"utf8");
 for(const term of ["Database readiness","Trusted evidence","Runtime composition","Independent security review","Separate explicit approvals","No production DB migrations were applied"])assert.ok(source.includes(term),term);
});
