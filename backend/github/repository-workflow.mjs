import { timingSafeEqual } from "node:crypto";

const API = "https://api.github.com";
const MAX_FILES = 50, MAX_FILE_BYTES = 512 * 1024, MAX_TOTAL_BYTES = 2 * 1024 * 1024;
function validateRepository(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value) || value.includes("..")) throw new TypeError("Select an explicit owner/repository.");
  return value;
}
function validateFiles(files) {
  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_FILES) throw new TypeError("A PR must contain between 1 and 50 files.");
  let total = 0;
  const seen = new Set();
  return files.map(file => {
    if (!file || typeof file.path !== "string" || typeof file.content !== "string") throw new TypeError("Each file needs a path and UTF-8 text content.");
    const path = file.path;
    const parts = path.split("/");
    if (path.length > 240 || path.startsWith("/") || path.includes("\\") || parts.some(p => !p || p === "." || p === "..") ||
        parts.some(p => p.toLowerCase() === ".git") || path.startsWith(".github/workflows/") || /[\u0000-\u001f\u007f]/.test(path)) {
      throw new TypeError("Unsafe repository file path: " + path);
    }
    if (seen.has(path)) throw new TypeError("Duplicate repository file path: " + path);
    seen.add(path);
    const bytes = Buffer.byteLength(file.content, "utf8");
    if (bytes > MAX_FILE_BYTES) throw new TypeError("A generated file exceeds 512 KiB.");
    total += bytes;
    if (total > MAX_TOTAL_BYTES) throw new TypeError("Generated files exceed the 2 MiB pull-request limit.");
    return Object.freeze({ path, content: file.content });
  });
}
export function createTaskApprovalGuard({ taskStore }) {
  if (!taskStore || typeof taskStore.get !== "function") throw new TypeError("An owner-scoped task store is required.");
  return async ({ ownerId, taskId, taskVersion, approvalDigest }) => {
    const task = await taskStore.get(ownerId, taskId);
    if (!task || task.status !== "approved" || task.taskVersion !== taskVersion ||
        typeof task.approvalDigest !== "string" || !/^[a-f0-9]{64}$/.test(task.approvalDigest) ||
        typeof approvalDigest !== "string" || !/^[a-f0-9]{64}$/.test(approvalDigest)) return false;
    return timingSafeEqual(Buffer.from(task.approvalDigest, "hex"), Buffer.from(approvalDigest, "hex"));
  };
}
export function createGitHubRepositoryWorkflow({ getAccessToken, isTaskApproved, fetchImpl = fetch, makeId = () => crypto.randomUUID() }) {
  if (typeof getAccessToken !== "function" || typeof isTaskApproved !== "function" || typeof fetchImpl !== "function") throw new TypeError("Token, approval and fetch adapters are required.");
  async function request(token, path, { method = "GET", body } = {}) {
    const response = await fetchImpl(API + path, {
      method,
      headers: {
        accept: "application/vnd.github+json", authorization: "Bearer " + token,
        "x-github-api-version": "2022-11-28",
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15_000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("GitHub repository operation failed (" + response.status + ").");
    return data;
  }
  return Object.freeze({
    async createPullRequest({ ownerId, accountId, repository, taskId, taskVersion, approvalDigest, title, summary, files }) {
      const repo = validateRepository(repository), [repoOwner, repoName] = repo.split("/");
      if (typeof ownerId !== "string" || !ownerId || !/^\d{1,20}$/.test(String(accountId))) throw new TypeError("Signed-in owner and selected GitHub account are required.");
      if (typeof taskId !== "string" || !/^[a-f0-9-]{36}$/i.test(taskId) || !Number.isSafeInteger(taskVersion) || taskVersion < 1 ||
          typeof approvalDigest !== "string" || !/^[a-f0-9]{64}$/.test(approvalDigest)) throw new TypeError("A version-bound approved task is required.");
      if (typeof title !== "string" || !title.trim() || title.length > 120 || typeof summary !== "string" || summary.length > 8000) throw new TypeError("A bounded pull-request title and summary are required.");
      const approved = await isTaskApproved({ ownerId, taskId, taskVersion, approvalDigest });
      if (approved !== true) throw new Error("The task is not approved at the requested plan version.");
      const validatedFiles = validateFiles(files);
      const token = await getAccessToken({ ownerId, accountId: String(accountId) });
      const repoData = await request(token, "/repos/" + encodeURIComponent(repoOwner) + "/" + encodeURIComponent(repoName));
      if (repoData.permissions?.push !== true || typeof repoData.default_branch !== "string") throw new Error("The selected GitHub account does not have repository push permission.");
      const base = repoData.default_branch;
      const ref = await request(token, "/repos/" + encodeURIComponent(repoOwner) + "/" + encodeURIComponent(repoName) + "/git/ref/heads/" + encodeURIComponent(base));
      const baseSha = ref.object?.sha;
      if (typeof baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(baseSha)) throw new Error("Unable to resolve the selected repository base branch.");
      const branch = "aitcc/task-" + taskId.slice(0, 8) + "-v" + taskVersion;
      if (!/^[a-z0-9/-]{10,80}$/.test(branch)) throw new Error("Unable to create a safe task branch name.");
      const prefix = "/repos/" + encodeURIComponent(repoOwner) + "/" + encodeURIComponent(repoName);
      const existingPulls = await request(token, prefix + "/pulls?state=open&head=" + encodeURIComponent(repoOwner + ":" + branch) + "&base=" + encodeURIComponent(base));
      if (Array.isArray(existingPulls) && existingPulls.length) {
        const existing = existingPulls[0];
        return Object.freeze({ repository: repo, branch, base, commitSha: existing.head?.sha ?? null, pullRequestNumber: existing.number, pullRequestUrl: existing.html_url, merged: false, deployed: false, idempotent: true });
      }
      await request(token, prefix + "/git/refs", { method: "POST", body: { ref: "refs/heads/" + branch, sha: baseSha } });
      const tree = [];
      for (const file of validatedFiles) {
        const blob = await request(token, prefix + "/git/blobs", { method: "POST", body: { content: file.content, encoding: "utf-8" } });
        if (typeof blob.sha !== "string" || !/^[a-f0-9]{40}$/i.test(blob.sha)) throw new Error("GitHub returned an invalid file object.");
        tree.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
      }
      const newTree = await request(token, prefix + "/git/trees", { method: "POST", body: { base_tree: baseSha, tree } });
      const commit = await request(token, prefix + "/git/commits", { method: "POST", body: {
        message: "AI Team Control Center: " + title.trim(), tree: newTree.sha, parents: [baseSha]
      } });
      await request(token, prefix + "/git/refs/heads/" + encodeURIComponent(branch), { method: "PATCH", body: { sha: commit.sha, force: false } });
      const pull = await request(token, prefix + "/pulls", { method: "POST", body: {
        title: title.trim(), head: branch, base,
        body: summary.trim() + "\n\n---\nCreated by AI Team Control Center after explicit task-plan approval. This PR is not merged or deployed automatically.",
        draft: true
      } });
      return Object.freeze({ repository: repo, branch, base, commitSha: commit.sha, pullRequestNumber: pull.number, pullRequestUrl: pull.html_url, merged: false, deployed: false });
    }
  });
}
