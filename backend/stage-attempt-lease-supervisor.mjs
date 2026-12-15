const MAX_LEASE_MS = 120000;

function validateAttempt(attempt) {
  if (!attempt || typeof attempt !== "object") throw new TypeError("A claimed stage attempt is required.");
  for (const key of ["executionRunId", "userId", "stageId", "id", "workerId", "leaseToken"]) {
    if (typeof attempt[key] !== "string" || !attempt[key].trim()) throw new TypeError("Stage attempt " + key + " is required.");
  }
}

export function createStageAttemptLeaseSupervisor({
  stageStore,
  attempt,
  heartbeatIntervalMs = 30000,
  leaseMs = MAX_LEASE_MS
} = {}) {
  if (!stageStore || typeof stageStore.renewStageAttemptLease !== "function") {
    throw new TypeError("A durable stage store with renewStageAttemptLease is required.");
  }
  validateAttempt(attempt);
  if (!Number.isInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 10 || heartbeatIntervalMs > 60000) {
    throw new RangeError("heartbeatIntervalMs must be from 10ms to 60 seconds.");
  }
  if (!Number.isInteger(leaseMs) || leaseMs < 1000 || leaseMs > MAX_LEASE_MS || heartbeatIntervalMs >= leaseMs) {
    throw new RangeError("leaseMs must be 1 to 120 seconds and exceed the heartbeat interval.");
  }

  let stopped = false;
  let heartbeatInFlight = null;
  let timer = null;
  let lastLeaseExpiresAt = attempt.leaseExpiresAt ?? null;
  const controller = new AbortController();

  async function heartbeat() {
    if (stopped || controller.signal.aborted) return false;
    if (heartbeatInFlight) return heartbeatInFlight;
    heartbeatInFlight = (async () => {
      try {
        const renewed = await stageStore.renewStageAttemptLease({
          executionRunId: attempt.executionRunId,
          userId: attempt.userId,
          stageId: attempt.stageId,
          attemptId: attempt.id,
          workerId: attempt.workerId,
          leaseToken: attempt.leaseToken,
          leaseMs
        });
        if (!renewed) throw new Error("stage_attempt_lease_lost");
        lastLeaseExpiresAt = renewed.leaseExpiresAt ?? lastLeaseExpiresAt;
        return true;
      } catch {
        if (!controller.signal.aborted) controller.abort(new Error("stage_attempt_heartbeat_failed"));
        return false;
      } finally {
        heartbeatInFlight = null;
      }
    })();
    return heartbeatInFlight;
  }

  function assertHealthy() {
    if (controller.signal.aborted) {
      throw controller.signal.reason instanceof Error
        ? controller.signal.reason
        : new Error("stage_attempt_cancelled");
    }
    if (stopped) throw new Error("stage_attempt_supervisor_stopped");
  }

  async function run(handler, { signal } = {}) {
    if (typeof handler !== "function") throw new TypeError("A stage handler is required.");
    if (stopped || timer) throw new Error("A stage-attempt supervisor can run only once.");
    if (signal && typeof signal.addEventListener !== "function") throw new TypeError("signal must be an AbortSignal.");
    const abortFromParent = () => controller.abort(signal.reason ?? new Error("stage_attempt_cancelled"));
    if (signal?.aborted) abortFromParent();
    else signal?.addEventListener("abort", abortFromParent, { once: true });

    let abortListener;
    const aborted = new Promise((_, reject) => {
      abortListener = () => reject(controller.signal.reason ?? new Error("stage_attempt_cancelled"));
      if (controller.signal.aborted) abortListener();
      else controller.signal.addEventListener("abort", abortListener, { once: true });
    });

    timer = setInterval(() => { void heartbeat(); }, heartbeatIntervalMs);
    try {
      const work = Promise.resolve().then(() => handler({
        attempt,
        signal: controller.signal,
        heartbeat,
        assertHealthy
      }));
      const result = await Promise.race([work, aborted]);
      assertHealthy();
      if (heartbeatInFlight) await heartbeatInFlight;
      assertHealthy();
      return result;
    } finally {
      stopped = true;
      clearInterval(timer);
      timer = null;
      if (signal) signal.removeEventListener("abort", abortFromParent);
      if (abortListener) controller.signal.removeEventListener("abort", abortListener);
      if (heartbeatInFlight) await heartbeatInFlight;
    }
  }

  return Object.freeze({
    run,
    heartbeat,
    assertHealthy,
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      timer = null;
      if (!controller.signal.aborted) controller.abort(new Error("stage_attempt_supervisor_stopped"));
    },
    status() {
      return Object.freeze({
        stopped,
        heartbeatIntervalMs,
        leaseMs,
        heartbeatInFlight: Boolean(heartbeatInFlight),
        leaseExpiresAt: lastLeaseExpiresAt,
        healthy: !controller.signal.aborted
      });
    }
  });
}
