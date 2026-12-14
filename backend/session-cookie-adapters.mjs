const COOKIE_NAME = "__Host-ai-team-session";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,256}$/;
export function createSessionCookieAdapters({ maxAgeSeconds = 43200 } = {}) {
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 300 || maxAgeSeconds > 86400) throw new RangeError("Session cookie lifetime is invalid.");
  const attributes = `Path=/; HttpOnly; Secure; SameSite=Lax`;
  function readSessionToken(request) {
    const header = request?.headers?.cookie;
    if (typeof header !== "string" || header.length > 8192) return null;
    const matches = header.split(";").map(part => part.trim()).filter(part => part.startsWith(COOKIE_NAME + "="));
    if (matches.length !== 1) return null;
    const token = matches[0].slice(COOKIE_NAME.length + 1);
    return TOKEN_PATTERN.test(token) ? token : null;
  }
  function writeSessionCookie(response, token) {
    if (!response || typeof response.setHeader !== "function" || !TOKEN_PATTERN.test(token)) throw new TypeError("A valid response and session token are required.");
    response.setHeader("Set-Cookie", `${COOKIE_NAME}=${token}; ${attributes}; Max-Age=${maxAgeSeconds}`);
  }
  function clearSessionCookie(response) {
    if (!response || typeof response.setHeader !== "function") throw new TypeError("A response is required.");
    response.setHeader("Set-Cookie", `${COOKIE_NAME}=; ${attributes}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
  }
  return Object.freeze({ readSessionToken, writeSessionCookie, clearSessionCookie });
}
export const SESSION_COOKIE_NAME = COOKIE_NAME;
