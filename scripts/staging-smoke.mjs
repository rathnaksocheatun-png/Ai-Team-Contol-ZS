const base = process.env.STAGING_BASE_URL;
if (!base) throw new Error("Set STAGING_BASE_URL to the HTTPS staging origin.");
const origin = new URL(base);
if (origin.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(origin.hostname)) {
  throw new Error("Staging smoke checks require HTTPS.");
}
const request = async (path, options = {}) => {
  const response = await fetch(new URL(path, origin), {
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(path + " returned HTTP " + response.status + ": " + (data.error || "request failed"));
  }
  return { response, data };
};
const health = (await request("/api/health")).data;
if (
  health.status !== "ok" ||
  !health.persistenceConfigured ||
  !health.githubOAuthConfigured ||
  health.executionEnabled !== false
) {
  throw new Error("Staging readiness failed: PostgreSQL and GitHub OAuth must be configured, and code execution must remain disabled.");
}
const me = await request("/api/me");
const csrf = me.data.csrfToken;
const cookie = me.response.headers.get("set-cookie")?.split(";")[0];
if (!csrf || !cookie) throw new Error("Staging did not issue a CSRF token and session cookie.");
const oauth = await request("/auth/github/start", {
  method: "POST",
  headers: {
    cookie,
    origin: origin.origin,
    "x-csrf-token": csrf,
    "content-type": "application/json"
  },
  body: "{}"
});
const authUrl = new URL(oauth.data.url);
if (
  authUrl.origin !== "https://github.com" ||
  authUrl.pathname !== "/login/oauth/authorize" ||
  authUrl.searchParams.get("code_challenge_method") !== "S256" ||
  authUrl.searchParams.get("redirect_uri") !== new URL("/auth/github/callback", origin).toString()
) {
  throw new Error("GitHub OAuth authorization URL did not match the configured Staging callback and PKCE policy.");
}
const providers = (await request("/api/providers")).data.providers || [];
const expected = ["openai", "anthropic", "google", "deepseek", "xai"];
if (expected.some(id => !providers.some(provider => provider.id === id && provider.chatEnabled === false))) {
  throw new Error("Provider catalog is incomplete or unexpectedly enables execution.");
}
process.stdout.write("Staging smoke passed: PostgreSQL, GitHub OAuth/PKCE start, provider catalog, and execution-off safety gate.\\n");
