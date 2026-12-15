import { SOURCE_CONTEXT_LIMITS, validateRepositorySourceSelection } from "./approved-repository-source-context.mjs";

const SHA = /^[a-f0-9]{40,64}$/i;
const MAX_ENTRIES = 200;
const SECRET_DIRECTORY = /^(?:\.git|\.ssh|\.aws|\.azure|\.config|\.terraform|secrets?|credentials?|private|certs?|certificates|node_modules|vendor|\.venv|venv)$/i;
const SAFE_SEGMENT = /^[A-Za-z0-9_.@+-]{1,180}$/;

function reject(status, error) { return { status, body: { error } }; }
function safePath(value) {
  if (typeof value !== "string" || value.length > 1024 || value.startsWith("/") || value.includes("\\") ||
      /[\u0000-\u001f\u007f]/.test(value)) return false;
  if (!value) return true;
  const parts = value.split("/");
  return parts.every(part => part && part !== "." && part !== ".." && SAFE_SEGMENT.test(part) && !SECRET_DIRECTORY.test(part));
}
function statusFor(error) {
  const status = error?.statusCode ?? error?.status;
  if (status === 401) return reject(401, "unauthorized");
  if (status === 403) return reject(403, "forbidden");
  if (status === 404) return reject(404, "not_found");
  return reject(503, "source_browser_unavailable");
}
function normalizeEntry(item, parent) {
  if (!item || typeof item.path !== "string" || !["dir", "file"].includes(item.type)) return null;
  const path = item.path;
  if (!safePath(path) || (parent ? !(path.startsWith(parent + "/") && !path.slice(parent.length + 1).includes("/")) : path.includes("/"))) return null;
  if (item.type === "dir") return Object.freeze({ name: path.split("/").at(-1), path, type: "directory" });
  try { validateRepositorySourceSelection([path]); } catch { return null; }
  if (!Number.isSafeInteger(item.size) || item.size < 1 || item.size > SOURCE_CONTEXT_LIMITS.maxFileBytes) return null;
  return Object.freeze({ name: path.split("/").at(-1), path, type: "file", size: item.size });
}

export function createGitHubSourceBrowserApi({ accountStore, accountApi, createInstallationClient } = {}) {
  if (!accountStore || typeof accountStore.getForUser !== "function" ||
      !accountApi || typeof accountApi.listRepositories !== "function" ||
      typeof createInstallationClient !== "function") throw new TypeError("Owner-scoped GitHub installation adapters are required.");
  return Object.freeze({
    browse: async request => {
      try {
        const userId = request?.auth?.userId;
        const accountId = request?.params?.accountId;
        const repositoryId = request?.params?.repositoryId;
        const requestedPath = request?.query?.path ?? "";
        const requestedRef = request?.query?.ref ?? "";
        if (typeof userId !== "string" || !userId.trim()) return reject(401, "unauthorized");
        if (typeof accountId !== "string" || !accountId.trim() || typeof repositoryId !== "string" || !repositoryId.trim() || !safePath(requestedPath) || (requestedRef && (typeof requestedRef !== "string" || !SHA.test(requestedRef)))) return reject(400, "invalid_request");
        const account = await accountStore.getForUser(userId, accountId);
        if (!account || account.revokedAt) return reject(404, "not_found");
        const listed = await accountApi.listRepositories({ auth: { userId }, params: { accountId } });
        if (listed.status !== 200) return listed.status === 404 ? reject(404, "not_found") : reject(403, "forbidden");
        const repository = (listed.body?.repositories ?? []).find(item => item.id === repositoryId);
        if (!repository || typeof repository.fullName !== "string" || typeof repository.defaultBranch !== "string" || !repository.defaultBranch) return reject(403, "repository_not_authorized");
        const [owner, repo] = repository.fullName.split("/");
        const client = await createInstallationClient({ userId, account });
        if (!client || typeof client.getRepositoryBranch !== "function" || typeof client.getRepositoryDirectory !== "function") return reject(503, "source_browser_unavailable");
        let commitSha = requestedRef;
        if (!commitSha) {
          const branchResult = await client.getRepositoryBranch({ owner, repo, branch: repository.defaultBranch });
          const branchData = branchResult?.data ?? branchResult;
          commitSha = branchData?.commit?.sha;
        }
        if (typeof commitSha !== "string" || !SHA.test(commitSha)) return reject(503, "source_browser_unavailable");
        const directoryResult = await client.getRepositoryDirectory({ owner, repo, path: requestedPath, ref: commitSha });
        const entriesData = directoryResult?.data ?? directoryResult;
        if (!Array.isArray(entriesData)) return reject(400, "not_a_directory");
        if (entriesData.length > MAX_ENTRIES) return reject(413, "directory_too_large");
        const entries = entriesData.map(item => normalizeEntry(item, requestedPath)).filter(Boolean)
          .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "directory" ? -1 : 1));
        return { status: 200, body: { repositoryFullName: repository.fullName, branch: repository.defaultBranch, ref: commitSha, path: requestedPath, entries, limits: { maxEntries: MAX_ENTRIES, maxFiles: SOURCE_CONTEXT_LIMITS.maxFiles, maxFileBytes: SOURCE_CONTEXT_LIMITS.maxFileBytes, maxTotalBytes: SOURCE_CONTEXT_LIMITS.maxTotalBytes }, policy: { readOnly: true, sourceContentsReturned: false, providerCallsEnabled: false, githubWritesEnabled: false } } };
      } catch (error) { return statusFor(error); }
    }
  });
}
