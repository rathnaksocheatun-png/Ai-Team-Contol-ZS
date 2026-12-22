import { createHash, timingSafeEqual } from "node:crypto";

const MAX_PLAN_BYTES = 128 * 1024;
const MAX_DEPTH = 20;

function validateIdentifier(name, value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new TypeError(name + " must be a non-empty identifier of at most 256 characters.");
  }
}

function canonicalJson(value, depth = 0) {
  if (depth > MAX_DEPTH) throw new TypeError("Task plan exceeds the maximum nesting depth.");
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Task plan numbers must be finite.");
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) return "[" + value.map(item => canonicalJson(item, depth + 1)).join(",") + "]";
  if (typeof value !== "object" || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new TypeError("Task plan must contain only plain JSON data.");
  }
  if (Object.getOwnPropertySymbols(value).length) throw new TypeError("Task plan cannot contain symbol keys.");
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Object.keys(descriptors).sort();
  const fields = keys.map(key => {
    const descriptor = descriptors[key];
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
      throw new TypeError("Task plan cannot contain accessors or non-enumerable fields.");
    }
    return JSON.stringify(key) + ":" + canonicalJson(descriptor.value, depth + 1);
  });
  return "{" + fields.join(",") + "}";
}

export function createTaskApprovalDigest({ ownerId, githubAccountId, repository, taskId, taskVersion, plan }) {
  validateIdentifier("ownerId", ownerId);
  validateIdentifier("githubAccountId", githubAccountId);
  validateIdentifier("taskId", taskId);
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || repository.includes("..")) {
    throw new TypeError("repository must be an explicit owner/repository identifier.");
  }
  if (!Number.isSafeInteger(taskVersion) || taskVersion < 1) {
    throw new TypeError("taskVersion must be a positive safe integer.");
  }
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
    throw new TypeError("Task plan must be a JSON object.");
  }

  const canonicalPlan = canonicalJson(plan);
  if (Buffer.byteLength(canonicalPlan, "utf8") > MAX_PLAN_BYTES) {
    throw new TypeError("Task plan exceeds the 128 KiB limit.");
  }
  const binding = canonicalJson({ ownerId, githubAccountId, repository, taskId, taskVersion, plan: JSON.parse(canonicalPlan) });
  return createHash("sha256").update("AITCC_TASK_APPROVAL_V1\0", "utf8").update(binding, "utf8").digest("hex");
}

export function matchesTaskApprovalDigest(expected, supplied) {
  if (typeof expected !== "string" || typeof supplied !== "string" || !/^[a-f0-9]{64}$/.test(expected) || !/^[a-f0-9]{64}$/.test(supplied)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(supplied, "hex"));
}
