const invalid = () => {
  const error = new Error("Session is invalid.");
  error.code = "unauthorized";
  return error;
};
const matchesAudience = (aud, expected) => Array.isArray(aud) ? aud.includes(expected) : aud === expected;

export function createOidcSessionVerifier({
  readSessionToken, verifyToken, issuer, audience,
  now = () => Math.floor(Date.now() / 1000),
  clockToleranceSeconds = 60,
  maxSessionAgeSeconds = 43200
}) {
  if (typeof readSessionToken !== "function" || typeof verifyToken !== "function") {
    throw new TypeError("A secure-cookie token reader and maintained token verifier are required.");
  }
  if (typeof issuer !== "string" || !issuer.trim() || typeof audience !== "string" || !audience.trim()) {
    throw new TypeError("OIDC issuer and audience are required.");
  }
  if (!Number.isInteger(clockToleranceSeconds) || clockToleranceSeconds < 0 || clockToleranceSeconds > 300 ||
      !Number.isInteger(maxSessionAgeSeconds) || maxSessionAgeSeconds < 300 || maxSessionAgeSeconds > 86400) {
    throw new RangeError("Session verifier limits are invalid.");
  }

  return async function verifyRequestSession(request) {
    let token;
    try {
      token = await readSessionToken(request);
    } catch {
      throw invalid();
    }
    if (typeof token !== "string" || token.length < 20 || token.length > 16384 || /[\r\n]/.test(token)) throw invalid();
    let claims;
    try {
      claims = await verifyToken(token, { issuer, audience });
    } catch {
      throw invalid();
    }
    let current;
    try {
      current = now();
    } catch {
      throw invalid();
    }
    if (!Number.isInteger(current) || !claims || typeof claims !== "object" ||
        claims.iss !== issuer || !matchesAudience(claims.aud, audience) ||
        typeof claims.sub !== "string" || !claims.sub.trim() || claims.sub.length > 255 ||
        !Number.isInteger(claims.exp) || !Number.isInteger(claims.iat) ||
        claims.exp <= current - clockToleranceSeconds ||
        claims.iat > current + clockToleranceSeconds ||
        claims.exp <= claims.iat ||
        claims.exp - claims.iat > maxSessionAgeSeconds + clockToleranceSeconds ||
        (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > current + clockToleranceSeconds))) {
      throw invalid();
    }
    return Object.freeze({
      issuer: claims.iss, subject: claims.sub, audience: claims.aud,
      expiresAt: claims.exp, issuedAt: claims.iat
    });
  };
}
