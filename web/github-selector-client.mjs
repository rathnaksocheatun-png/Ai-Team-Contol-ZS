import { csrfHeaders } from "./csrf-client.mjs";
const API = "/api/github";
async function requestJson(fetchImpl, path, options = {}) {
  let response;
  try {
    const method=(options.method??"GET").toUpperCase();
    const headers={Accept:"application/json",...(options.headers??{})};
    const requestHeaders=["GET","HEAD","OPTIONS"].includes(method)?headers:await csrfHeaders(headers,fetchImpl);
    response = await fetchImpl(API + path, {credentials:"same-origin",...options,headers:requestHeaders});
  } catch {
    throw new Error("Cannot reach the GitHub connection service.");
  }
  let body = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) {
    const messages = {401:"Sign in to continue.",403:"GitHub request was blocked by security checks.",404:"The selected GitHub account is unavailable.",503:"GitHub connection is not configured on the server."};
    throw new Error(messages[response.status] ?? "GitHub request failed safely.");
  }
  return body;
}
export function createGitHubApiClient(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required.");
  return Object.freeze({
    beginConnect: () => requestJson(fetchImpl, "/connect"),
    listAccounts: () => requestJson(fetchImpl, "/accounts"),
    listRepositories: accountId => {
      if (typeof accountId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(accountId)) throw new TypeError("Invalid GitHub account selection.");
      return requestJson(fetchImpl, "/accounts/" + encodeURIComponent(accountId) + "/repositories");
    },
    disconnect: accountId => {
      if (typeof accountId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(accountId)) throw new TypeError("Invalid GitHub account selection.");
      return requestJson(fetchImpl, "/accounts/" + encodeURIComponent(accountId), { method: "DELETE", headers: {} });
    }
  });
}
