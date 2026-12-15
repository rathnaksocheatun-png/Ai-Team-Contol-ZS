import { randomUUID } from "node:crypto";
import { createStageAttemptLeaseSupervisor } from "./stage-attempt-lease-supervisor.mjs";

const MAX_STAGES = 32;
const required = (value, label) => {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(label + " is required.");
  return value.trim();
};

export function createBoundedWholeRunOrchestrator({
  stageStore,
  failoverStore,
  queueStore,
  loadContext,
  executeAttempt,
  reconcileProviderAssignments = null,
  heartbeatIntervalMs = 30000,
  leaseMs = 120000
} = {}) {
  if (!stageStore || typeof stageStore.listForRun !== "function" ||
      typeof stageStore.claimStageAttempt !== "function" ||
      typeof stageStore.completeStageAttempt !== "function" ||
      typeof stageStore.failStageAttempt !== "function" ||
      typeof stageStore.cancelIncompleteStages !== "function") {
    throw new TypeError("A complete durable execution stage store is required.");
  }
  if (!failoverStore || typeof failoverStore.listPendingOutboxForRun !== "function" ||
      typeof failoverStore.processOutboxEvent !== "function") {
    throw new TypeError("A durable provider failover outbox store is required.");
  }
  if (!queueStore || typeof queueStore.cancellationRequested !== "function") {
    throw new TypeError("A durable execution queue store is required.");
  }
  if (typeof loadContext !== "function" || typeof executeAttempt !== "function") {
    throw new TypeError("Trusted context loading and stage execution adapters are required.");
  }
  if (reconcileProviderAssignments !== null && typeof reconcileProviderAssignments !== "function") {
    throw new TypeError("Provider recovery reconciliation must be a trusted function when configured.");
  }

  async function execute({ run, signal }) {
    if (!run || typeof run !== "object") throw new TypeError("A claimed execution run is required.");
    const executionRunId = required(run.id, "run.id");
    const userId = required(run.user_id ?? run.userId, "run.user_id");
    const workerId = required(run.worker_id ?? run.workerId, "run.worker_id");
    if (!signal || typeof signal.addEventListener !== "function") throw new TypeError("An explicit worker cancellation signal is required.");

    const context = await loadContext({ run, signal });
    if (!context || context.userId !== userId || context.executionRunId !== executionRunId) {
      throw new Error("Trusted execution context does not match the claimed run owner and ID.");
    }

    const checkCancellation = async () => {
      if (signal.aborted) throw signal.reason ?? new Error("worker_cancelled");
      const cancelled = await queueStore.cancellationRequested({ runId: executionRunId, workerId });
      if (cancelled) {
        await stageStore.cancelIncompleteStages({ executionRunId, userId });
        throw new Error("run_cancelled");
      }
    };

    await checkCancellation();

    // Recover durable failover events before any retry claim. This closes the
    // crash window between recording a failed attempt and consuming its outbox.
    const pendingEvents = await failoverStore.listPendingOutboxForRun(userId, executionRunId, MAX_STAGES * 4);
    for (const event of pendingEvents) {
      await checkCancellation();
      const processed = await failoverStore.processOutboxEvent({ eventId: event.eventId });
      if (!["processed", "already_processed"].includes(processed?.status)) {
        throw new Error(processed?.status === "cancelled" || processed?.status === "already_cancelled"
          ? "run_cancelled"
          : "failover_outbox_not_processed");
      }
    }

    const stages = await stageStore.listForRun({ executionRunId, userId });
    if (!Array.isArray(stages) || stages.length < 1 || stages.length > MAX_STAGES) {
      throw new Error("The durable run must contain between 1 and 32 stages.");
    }
    const ordered = [...stages].sort((a, b) => a.sequenceNo - b.sequenceNo);
    if (new Set(ordered.map(stage => stage.stageId)).size !== ordered.length ||
        new Set(ordered.map(stage => stage.sequenceNo)).size !== ordered.length) {
      throw new Error("The durable stage plan contains duplicate stage identities or sequence numbers.");
    }

    for (const stage of ordered) {
      await checkCancellation();
      if (stage.status === "completed") {
        if (reconcileProviderAssignments) {
          await reconcileProviderAssignments({ context, run, stage, signal });
          await checkCancellation();
        }
        continue;
      }
      if (!Number.isInteger(stage.maxAttempts) || stage.maxAttempts < 1 || stage.maxAttempts > 5) {
        throw new Error("Durable stage attempt budget is invalid.");
      }

      let completed = false;
      while (!completed) {
        await checkCancellation();
        const attempt = await stageStore.claimStageAttempt({
          executionRunId,
          userId,
          stageId: stage.stageId,
          workerId,
          idempotencyKey: randomUUID(),
          leaseMs
        });

        const supervisor = createStageAttemptLeaseSupervisor({
          stageStore,
          attempt,
          heartbeatIntervalMs,
          leaseMs
        });

        let outcome;
        try {
          outcome = await supervisor.run(
            ({ signal: attemptSignal, assertHealthy }) => executeAttempt({
              context,
              run,
              stage,
              attempt,
              signal: attemptSignal,
              assertHealthy
            }),
            { signal }
          );
        } catch (error) {
          if (!signal.aborted) {
            try {
              await stageStore.failStageAttempt({
                executionRunId,
                userId,
                stageId: stage.stageId,
                attemptId: attempt.id,
                workerId,
                leaseToken: attempt.leaseToken,
                failureCategory: "provider_error"
              });
            } catch {
              // A lost lease or concurrent cancellation already fenced this attempt.
            }
          }
          throw error;
        }

        if (outcome?.status === "failover_pending") {
          const eventId = required(outcome.eventId, "failover eventId");
          const processed = await failoverStore.processOutboxEvent({ eventId });
          if (!["processed", "already_processed"].includes(processed?.status)) {
            throw new Error(processed?.status === "cancelled" || processed?.status === "already_cancelled"
              ? "run_cancelled"
              : "failover_outbox_not_processed");
          }
          continue;
        }

        if (outcome?.status !== "success" ||
            typeof outcome.resultRef !== "string" || !outcome.resultRef.trim() ||
            typeof outcome.outputDigest !== "string" || !/^[a-f0-9]{64}$/i.test(outcome.outputDigest)) {
          try {
            await stageStore.failStageAttempt({
              executionRunId,
              userId,
              stageId: stage.stageId,
              attemptId: attempt.id,
              workerId,
              leaseToken: attempt.leaseToken,
              failureCategory: "provider_error"
            });
          } catch {}
          throw new Error("Stage output did not pass the required result reference and SHA-256 validation.");
        }

        await stageStore.completeStageAttempt({
          executionRunId,
          userId,
          stageId: stage.stageId,
          attemptId: attempt.id,
          workerId,
          leaseToken: attempt.leaseToken,
          resultRef: outcome.resultRef,
          outputDigest: outcome.outputDigest
        });
        completed = true;
        if (reconcileProviderAssignments) {
          await checkCancellation();
          await reconcileProviderAssignments({ context, run, stage, signal });
          await checkCancellation();
        }
      }
    }

    await checkCancellation();
    const finalStages = await stageStore.listForRun({ executionRunId, userId });
    if (finalStages.length !== ordered.length || finalStages.some(stage => stage.status !== "completed")) {
      throw new Error("Whole-run completion is blocked until every required durable stage is completed.");
    }
    return Object.freeze({
      status: "success",
      executionRunId,
      completedStageCount: finalStages.length,
      completedStageIds: Object.freeze(finalStages.map(stage => stage.stageId))
    });
  }

  return Object.freeze({ execute });
}
