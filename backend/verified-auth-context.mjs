// The injected verifier must validate the session/token signature, issuer,
// audience, expiry, nonce/state as applicable, and revocation before returning claims.
const unauthorized = () => {
  const error = new Error("Authentication required.");
  error.code = "unauthorized";
  return error;
};

export function createVerifiedAuthContext({ verifySession, userStore, identityPolicy = null }) {
  if (typeof verifySession !== "function" || !userStore ||
      typeof userStore.resolveVerifiedIdentity !== "function") {
    throw new TypeError("A trusted session verifier and user store are required.");
  }

  return async function attachVerifiedAuthContext(request) {
    const claims = await verifySession(request);
    if (!claims || typeof claims !== "object" ||
        typeof claims.issuer !== "string" || !claims.issuer.trim() ||
        claims.issuer.length > 512 ||
        typeof claims.subject !== "string" || !claims.subject.trim() ||
        claims.subject.length > 255) {
      throw unauthorized();
    }

    // Reject unknown identities before the user store can create or resolve an account.
    if (identityPolicy !== null) {
      let allowed = false;
      try { allowed = identityPolicy.isAllowed({ issuer: claims.issuer, subject: claims.subject }) === true; } catch {}
      if (!allowed) throw unauthorized();
    }

    let userId;
    try {
      userId = await userStore.resolveVerifiedIdentity({
        issuer: claims.issuer,
        subject: claims.subject
      });
    } catch {
      throw unauthorized();
    }
    if (typeof userId !== "string" || !userId.trim() || userId.length > 128) {
      throw unauthorized();
    }

    // Never derive identity from request body, query parameters, or caller headers.
    request.auth = Object.freeze({ userId });
    return request.auth;
  };
};
