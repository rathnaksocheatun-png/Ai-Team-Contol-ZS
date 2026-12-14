// The injected verifier must validate the session/token signature, issuer,
// audience, expiry, nonce/state as applicable, and revocation before returning claims.
export function createVerifiedAuthContext({ verifySession, userStore }) {
  if (typeof verifySession !== "function" || !userStore ||
      typeof userStore.resolveVerifiedIdentity !== "function") {
    throw new TypeError("A trusted session verifier and user store are required.");
  }

  return async function attachVerifiedAuthContext(request) {
    const claims = await verifySession(request);
    if (!claims || typeof claims !== "object") {
      const error = new Error("Authentication required.");
      error.code = "unauthorized";
      throw error;
    }
    const userId = await userStore.resolveVerifiedIdentity({
      issuer: claims.issuer,
      subject: claims.subject
    });
    request.auth = Object.freeze({ userId });
    return request.auth;
  };
}
