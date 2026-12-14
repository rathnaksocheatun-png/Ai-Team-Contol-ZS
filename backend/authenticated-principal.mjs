// Only trusted session middleware may set request.auth after validating a session/token.
export function requireAuthenticatedUser(request){const userId=request?.auth?.userId;if(typeof userId!=="string"||!userId.trim()||userId.length>128){const e=Error("Authentication required.");e.code="unauthorized";throw e;}return userId;}
