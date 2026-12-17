const TRANSITIONS = Object.freeze({
  queued: new Set(["planning", "cancelled"]),
  planning: new Set(["awaiting_approval", "failed", "cancelled"]),
  awaiting_approval: new Set(["approved", "cancelled"]),
  approved: new Set(["executing", "cancelled"]),
  executing: new Set(["verifying", "failed", "cancelled"]),
  verifying: new Set(["completed", "failed"]),
  completed: new Set(),
  failed: new Set(),
  cancelled: new Set()
});

export function canTransitionTask(from, to) {
  return Boolean(TRANSITIONS[from]?.has(to));
}

export function transitionTask(task, nextStatus) {
  if (!task || typeof task !== "object" || Array.isArray(task)) {
    return { ok: false, error: "A task record is required." };
  }
  if (!canTransitionTask(task.status, nextStatus)) {
    return { ok: false, error: `Invalid task transition: ${String(task.status)} -> ${String(nextStatus)}.` };
  }
  return {
    ok: true,
    value: Object.freeze({ ...task, status: nextStatus, updatedAt: new Date().toISOString() })
  };
}
