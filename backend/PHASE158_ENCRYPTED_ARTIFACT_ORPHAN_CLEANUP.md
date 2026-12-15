# Phase 158 — Encrypted Artifact Orphan Cleanup Boundary

Status: implementation and tests added; exact-head CI validation pending.

- Encrypted artifact storage now requires a durable cleanup-queue adapter.
- If metadata persistence fails after a private object was created, the adapter attempts confirmed private-object deletion.
- If deletion fails or is unconfirmed, it enqueues only the owner, run, artifact ID, opaque object key, and safe reason code. No file content, API credential, or prompt is placed in the queue.
- If the cleanup queue itself fails, the operation returns a safe fail-closed error rather than silently losing track of the orphan.
- Production composition refuses to build without the cleanup queue.
- Tests cover successful rollback, durable orphan enqueue, and cleanup-queue failure.

The queue implementation and private object provider remain deployment-injected. No worker or cleanup scheduler is activated by this phase.
