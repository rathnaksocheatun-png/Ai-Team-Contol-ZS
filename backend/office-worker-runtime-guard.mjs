const REQUIRED_CHECKS = Object.freeze([
  "databaseMigrationApplied",
  "postgresConcurrencyRehearsalPassed",
  "trustedSupervisorRuntimeAudited",
  "durableAttestationNonceStore",
  "outputDigestRecheckedFromStoredBytes",
  "privateQuarantineStorageReady",
  "authenticatedUploadAndOwnershipReady",
  "cancellationBoundaryVerified",
  "operationalMonitoringReady"
]);
const WORKER_ID = /^[A-Za-z0-9_-]{1,128}$/;

export class OfficeWorkerRuntimeGuardError extends Error {
  constructor(code) {
    super(code);
    this.name = "OfficeWorkerRuntimeGuardError";
    this.code = code;
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Reports whether prerequisites for a future worker have evidence.
 * This is deliberately a readiness report, not an activation switch.
 */
export function evaluateOfficeWorkerRuntimeReadiness(evidence) {
  if (!isRecord(evidence)) {
    return Object.freeze({
      workerEnabled: false,
      canEnable: false,
      status: "blocked",
      missingChecks: REQUIRED_CHECKS
    });
  }
  const missingChecks = REQUIRED_CHECKS.filter((key) => evidence[key] !== true);
  return Object.freeze({
    workerEnabled: false,
    canEnable: false,
    status: missingChecks.length ? "blocked" : "ready_for_separate_security_review",
    missingChecks: Object.freeze(missingChecks),
    activationRequiresSeparateHumanApproval: true
  });
}

/**
 * Phase 95 intentionally exposes a disabled runtime guard only.
 * It does not claim jobs, start parsers, recover leases, or mutate the queue.
 */
export function createOfficeWorkerRuntimeGuard({ workerId, enabled = false } = {}) {
  if (typeof workerId !== "string" || !WORKER_ID.test(workerId)) {
    throw new OfficeWorkerRuntimeGuardError("office_worker_identity_invalid");
  }
  if (enabled !== false) {
    throw new OfficeWorkerRuntimeGuardError("office_worker_enablement_not_authorized");
  }
  return Object.freeze({
    workerId,
    enabled: false,
    async runOnce() {
      return Object.freeze({
        status: "worker_disabled",
        claimed: false,
        queueMutated: false,
        parserInvoked: false
      });
    },
    async recoverExpiredLeases() {
      return Object.freeze({
        status: "worker_disabled",
        recovered: 0,
        queueMutated: false
      });
    }
  });
}

export const OFFICE_WORKER_RUNTIME_GUARD = Object.freeze({
  workerEnabled: false,
  activationSwitchAvailable: false,
  leaseRecoveryEnabled: false,
  parserExecutionEnabled: false,
  requiredChecks: REQUIRED_CHECKS
});
