import { randomUUID } from "node:crypto";
import { isTrustedProviderFailureError } from "./ai-provider-adapters.mjs";

const TRUSTED_EVIDENCE = new WeakSet();
const ROLES = new Set(["planner", "developer", "reviewer", "coordinator"]);
const BILLING_MODES = new Set(["free_tier", "paid"]);

function required(value, label, max = 128) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(label + " is invalid.");
  }
  return value.trim();
}

// Evidence is an in-process capability, issued only from a real adapter response
// classified as a rate limit or exhausted quota.
export function createProviderFailureEvidence(error, context) {
  if (!isTrustedProviderFailureError(error)) return null;
  if (!["rate_limited", "quota_exceeded"].includes(error.category)) return null;
  if (!context || !BILLING_MODES.has(context.billingMode) || !ROLES.has(context.role)) return null;
  const providerId = required(context.providerId, "providerId", 32);
  if (error.providerId !== providerId) return null;
  const evidence = Object.freeze({
    evidenceId: randomUUID(),
    userId: required(context.userId, "userId"),
    profileId: required(context.profileId, "profileId"),
    providerId,
    role: context.role,
    billingMode: context.billingMode,
    category: error.category,
    httpStatus: Number.isInteger(error.status) ? error.status : null,
    retryAfterMs: Number.isSafeInteger(error.retryAfterMs) ? error.retryAfterMs : null,
    observedAt: new Date().toISOString()
  });
  TRUSTED_EVIDENCE.add(evidence);
  return evidence;
}

export function isTrustedProviderFailureEvidence(value) {
  return Boolean(value && typeof value === "object" && TRUSTED_EVIDENCE.has(value));
}