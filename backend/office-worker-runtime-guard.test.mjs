import test from "node:test";
import assert from "node:assert/strict";
import {
  createOfficeWorkerRuntimeGuard,
  evaluateOfficeWorkerRuntimeReadiness,
  OFFICE_WORKER_RUNTIME_GUARD
} from "./office-worker-runtime-guard.mjs";

const workerId = "office-worker-test";
const allEvidence = Object.fromEntries(
  OFFICE_WORKER_RUNTIME_GUARD.requiredChecks.map((key) => [key, true])
);

test("runtime guard cannot be enabled by caller configuration", () => {
  assert.throws(
    () => createOfficeWorkerRuntimeGuard({ workerId, enabled: true }),
    { code: "office_worker_enablement_not_authorized" }
  );
});

test("runtime guard remains disabled and does not claim or mutate jobs", async () => {
  const runtime = createOfficeWorkerRuntimeGuard({ workerId });
  assert.equal(runtime.enabled, false);
  assert.deepEqual(await runtime.runOnce(), {
    status: "worker_disabled",
    claimed: false,
    queueMutated: false,
    parserInvoked: false
  });
  assert.deepEqual(await runtime.recoverExpiredLeases(), {
    status: "worker_disabled",
    recovered: 0,
    queueMutated: false
  });
});

test("invalid worker identities are rejected", () => {
  assert.throws(
    () => createOfficeWorkerRuntimeGuard({ workerId: "../worker" }),
    { code: "office_worker_identity_invalid" }
  );
});

test("readiness fails closed when evidence is absent", () => {
  const report = evaluateOfficeWorkerRuntimeReadiness({});
  assert.equal(report.workerEnabled, false);
  assert.equal(report.canEnable, false);
  assert.equal(report.status, "blocked");
  assert.equal(report.missingChecks.length, OFFICE_WORKER_RUNTIME_GUARD.requiredChecks.length);
});

test("complete evidence only permits a separate security review, never activation", () => {
  const report = evaluateOfficeWorkerRuntimeReadiness(allEvidence);
  assert.equal(report.status, "ready_for_separate_security_review");
  assert.deepEqual(report.missingChecks, []);
  assert.equal(report.workerEnabled, false);
  assert.equal(report.canEnable, false);
  assert.equal(report.activationRequiresSeparateHumanApproval, true);
});

test("one missing prerequisite keeps runtime blocked", () => {
  const evidence = { ...allEvidence, durableAttestationNonceStore: false };
  const report = evaluateOfficeWorkerRuntimeReadiness(evidence);
  assert.equal(report.status, "blocked");
  assert.deepEqual(report.missingChecks, ["durableAttestationNonceStore"]);
  assert.equal(report.workerEnabled, false);
});
