import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const SESSION_ID_BYTES = 32;
const CSRF_SECRET_BYTES = 32;
const MAX_COOKIE_HEADER_BYTES = 8192;

function validateSecret(secret) {
  if (!Buffer.isBuffer(secret) || secret.length !== CSRF_SECRET_BYTES) {
    throw new TypeError("CSRF signing secret must be a 32-byte Buffer.");
  }
}

function validateSessionId(sessionId) {
  if (typeof sessionId !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(sessionId)) {
    throw new TypeError("Invalid session identifier.");
  }
}

function csrfMac(sessionId, secret) {
  return createHmac("sha256", secret)
    .update("AITCC_CSRF_V1\0", "utf8")
    .update(sessionId, "utf8")
    .digest();
}

export function createSessionId() {
  return randomBytes(SESSION_ID_BYTES).toString("base64url");
}

export function createCsrfToken({ sessionId, secret }) {
  validateSessionId(sessionId);
  validateSecret(secret);
  return csrfMac(sessionId, secret).toString("base64url");
}

export function verifyCsrfToken({ sessionId, secret, suppliedToken }) {
  try {
    validateSessionId(sessionId);
    validateSecret(secret);
    if (typeof suppliedToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(suppliedToken)) return false;
    const supplied = Buffer.from(suppliedToken, "base64url");
    const expected = csrfMac(sessionId, secret);
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  } catch {
    return false;
  }
}

export function buildSessionCookie({ sessionId, secure = true, maxAgeSeconds = 3600 }) {
  validateSessionId(sessionId);
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1 || maxAgeSeconds > 86400) {
    throw new TypeError("Session cookie max-age must be between 1 and 86400 seconds.");
  }
  const attributes = [
    "__Host-aitcc_session=" + sessionId,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + maxAgeSeconds
  ];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

export function buildLogoutCookie({ secure = true } = {}) {
  const attributes = [
    "__Host-aitcc_session=",
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0"
  ];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

export function readSessionCookie(cookieHeader) {
  if (typeof cookieHeader !== "string" || Buffer.byteLength(cookieHeader, "utf8") > MAX_COOKIE_HEADER_BYTES) return null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (name !== "__Host-aitcc_session") continue;
    const value = part.slice(separator + 1).trim();
    return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
  }
  return null;
}
