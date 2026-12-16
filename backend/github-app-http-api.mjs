import { randomBytes } from "node:crypto";
const COOKIE = "__Host-ai-team-gh-install";
const ATTR = "Path=/; HttpOnly; Secure; SameSite=Lax";
function appendCookie(response, value) {
  const existing = response.getHeader?.("Set-Cookie");
  response.setHeader("Set-Cookie", [...(Array.isArray(existing) ? existing : existing ? [existing] : []), value]);
}
function readCookie(request) {
  const header = request?.headers?.cookie;
  if (typeof header !== "string" || header.length > 8192) return null;
  const values = header.split(";").map(v => v.trim()).filter(v => v.startsWith(COOKIE + "="));
  const value = values.length === 1 ? values[0].slice(COOKIE.length + 1) : "";
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
function setBinding(response, value) { appendCookie(response, COOKIE + "=" + value + "; " + ATTR + "; Max-Age=300"); }
function clearBinding(response) { appendCookie(response, COOKIE + "=; " + ATTR + "; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT"); }
function json(response, status, body, headers={}) {
  response.writeHead(status, {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",...headers});
  response.end(JSON.stringify(body));
}
function rateLimitAction(pathname, method) {
  if (pathname === "/api/github/connect" && method === "GET") return "github-app-connect";
  if (pathname === "/api/github/callback" && method === "GET") return "github-app-callback";
  if (pathname === "/api/github/accounts" && method === "GET") return "github-app-account-list";
  if (new RegExp("^/api/github/accounts/[A-Za-z0-9_-]{1,128}/repositories$").test(pathname) && method === "GET") return "github-app-repository-list";
  if (new RegExp("^/api/github/accounts/[A-Za-z0-9_-]{1,128}$").test(pathname) && method === "DELETE") return "github-app-disconnect";
  return "github-app-other";
}
export function createGitHubAppHttpApi({installationFlow, accountApi, authenticate, allowedOrigin, isSecureRequest, verifyCsrfToken, authRateLimiter}) {
  if (!installationFlow || typeof installationFlow.begin !== "function" || typeof installationFlow.complete !== "function" || typeof installationFlow.disconnect !== "function") throw new TypeError("GitHub installation flow is required.");
  if (!accountApi || typeof accountApi.listAccounts !== "function" || typeof accountApi.listRepositories !== "function") throw new TypeError("GitHub account API is required.");
  if (typeof authenticate !== "function" || typeof isSecureRequest !== "function" || typeof allowedOrigin !== "string") throw new TypeError("Trusted authentication, origin, and transport checks are required.");
  async function handle(request, response) {
    const url = new URL(request.url, "https://localhost");
    if (!url.pathname.startsWith("/api/github/")) return false;
    if (!isSecureRequest(request)) { json(response,403,{error:"secure_transport_required"}); return true; }
    const method = request.method;
    const read = method === "GET";
    if (request.headers.origin && request.headers.origin !== allowedOrigin || (!read && request.headers.origin !== allowedOrigin)) { json(response,403,{error:"origin_not_allowed"}); return true; }
    try {
      await authenticate(request);
      if (typeof request.auth?.userId !== "string" || !request.auth.userId) { json(response,401,{error:"unauthorized"}); return true; }
      if (typeof authRateLimiter !== "function") { json(response,503,{error:"github_app_rate_limit_unavailable"}); return true; }
      let allowed = false;
      try { allowed = await authRateLimiter({request,action:rateLimitAction(url.pathname,method)}) === true; }
      catch { json(response,503,{error:"github_app_rate_limit_unavailable"}); return true; }
      if (!allowed) { json(response,429,{error:"rate_limited"}); return true; }
      if (url.pathname === "/api/github/connect" && method === "GET") {
        const binding = randomBytes(32).toString("base64url");
        const result = await installationFlow.begin({userId:request.auth.userId,browserBinding:binding});
        setBinding(response,binding);
        json(response,200,{redirectUrl:result.redirectUrl});
        return true;
      }
      if (url.pathname === "/api/github/callback" && method === "GET") {
        const binding = readCookie(request);
        clearBinding(response);
        await installationFlow.complete({userId:request.auth.userId,state:url.searchParams.get("state"),browserBinding:binding,installationId:url.searchParams.get("installation_id"),setupAction:url.searchParams.get("setup_action")});
        response.writeHead(302,{"Cache-Control":"no-store","Referrer-Policy":"no-referrer","Location":allowedOrigin+"/?github=connected"});
        response.end();
        return true;
      }
      if (method === "DELETE" && (typeof verifyCsrfToken !== "function" || await verifyCsrfToken({request,auth:request.auth}) !== true)) { json(response,403,{error:"csrf_validation_failed"}); return true; }
      if (url.pathname === "/api/github/accounts" && method === "GET") {
        const result = await accountApi.listAccounts({auth:request.auth});
        json(response,result.status,result.body); return true;
      }
      const repos = url.pathname.match(new RegExp("^/api/github/accounts/([A-Za-z0-9_-]{1,128})/repositories$"));
      if (repos && method === "GET") {
        const result = await accountApi.listRepositories({auth:request.auth,params:{accountId:repos[1]}});
        json(response,result.status,result.body); return true;
      }
      const disconnect = url.pathname.match(new RegExp("^/api/github/accounts/([A-Za-z0-9_-]{1,128})$"));
      if (disconnect && method === "DELETE") {
        const result = await installationFlow.disconnect({userId:request.auth.userId,accountId:disconnect[1]});
        json(response,200,result); return true;
      }
      json(response,405,{error:"method_not_allowed"},{Allow:"GET, DELETE"});
      return true;
    } catch (error) {
      const status = error?.code === "unauthorized" ? 401 : 400;
      json(response,status,{error:status===401?"unauthorized":"github_request_failed"});
      return true;
    }
  }
  return Object.freeze({handle});
}
