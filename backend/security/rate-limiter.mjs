import { createHash } from "node:crypto";

export function createRateLimiter({ storage }) {
  if (!storage || typeof storage.consume !== "function") {
    throw new TypeError("A shared rate-limit storage adapter is required.");
  }

  return Object.freeze({
    async consume({ key, limit, windowMs }) {
      if (typeof key !== "string" || !key.trim() || key.length > 1024) {
        throw new TypeError("A non-empty rate-limit key is required.");
      }
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100_000) {
        throw new TypeError("Rate limit must be a positive integer no greater than 100000.");
      }
      if (!Number.isSafeInteger(windowMs) || windowMs < 1000 || windowMs > 30 * 24 * 60 * 60 * 1000) {
        throw new TypeError("Rate-limit window must be between one second and 30 days.");
      }
      const scopeKey = createHash("sha256").update(key, "utf8").digest("hex");
      const result = await storage.consume(scopeKey, limit, windowMs);
      if (!result || typeof result.allowed !== "boolean") {
        throw new Error("Rate-limit storage returned an invalid result.");
      }
      return Object.freeze({
        allowed: result.allowed,
        remaining: Number.isSafeInteger(result.remaining) ? result.remaining : 0,
        retryAfterMs: Number.isSafeInteger(result.retryAfterMs) ? Math.max(0, result.retryAfterMs) : null
      });
    }
  });
}
