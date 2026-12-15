import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubSourceBrowserApi } from "./github-source-browser-api.mjs";

const account = { id: "acct-1", userId: "user-1", revokedAt: null };
const repository = { id: "123", fullName: "owner/project", defaultBranch: "main" };
const sha = "a".repeat(40);
function fixture({ owner = "user-1", accountRow = account, entries = [
  { type: "dir", path: "src", size: 0 },
  { type: "file", path: "README.md", size: 20 },
  { type: "file", path: ".env", size: 10 },
  { type: "symlink", path: "linked.mjs", size: 8 },
  { type: "file", path: "package.json", size: 40 }
] } = {}) {
  const calls = [];
  const api = createGitHubSourceBrowserApi({
    accountStore: { async getForUser(userId, id) { calls.push(["account", userId, id]); return userId === owner && id === account.id ? accountRow : null; } },
    accountApi: { async listRepositories({ auth, params }) { calls.push(["repositories", auth.userId, params.accountId]); return { status: 200, body: { repositories: [repository] } }; } },
    async createInstallationClient({ userId, account: row }) {
      calls.push(["client", userId, row.id]);
      return {
        async getRepositoryBranch(args) { calls.push(["branch", args]); return { data: { name: "main", commit: { sha } } }; },
        async getRepositoryDirectory(args) { calls.push(["directory", args]); return { data: entries }; }
      };
    }
  });
  return { api, calls };
}
const request = { auth: { userId: "user-1" }, params: { accountId: "acct-1", repositoryId: "123" }, query: { path: "src" } };

test("resolves selected repository default branch to immutable SHA and lists only safe metadata", async () => {
  const f = fixture({ entries: [
    { type: "dir", path: "src/components", size: 0 },
    { type: "file", path: "src/app.mjs", size: 120 },
    { type: "file", path: "src/.env", size: 12 },
    { type: "symlink", path: "src/link.mjs", size: 8 },
    { type: "submodule", path: "src/vendor", size: 0 }
  ] });
  const result = await f.api.browse(request);
  assert.equal(result.status, 200);
  assert.equal(result.body.ref, sha);
  assert.deepEqual(result.body.entries.map(x => [x.path, x.type]), [["src/components", "directory"], ["src/app.mjs", "file"]]);
  assert.equal(result.body.policy.sourceContentsReturned, false);
  assert.deepEqual(f.calls[4], ["directory", { owner: "owner", repo: "project", path: "src", ref: sha }]);
});

test("does not create an installation client for a foreign or revoked account", async () => {
  const foreign = fixture({ owner: "another-user" });
  assert.equal((await foreign.api.browse(request)).status, 404);
  assert.equal(foreign.calls.some(x => x[0] === "client"), false);
  const revoked = fixture({ accountRow: { ...account, revokedAt: "now" } });
  assert.equal((await revoked.api.browse(request)).status, 404);
});

test("rejects unsafe paths before any GitHub request", async () => {
  const f = fixture();
  assert.equal((await f.api.browse({ ...request, query: { path: "../secrets" } })).status, 400);
  assert.equal(f.calls.some(x => x[0] === "client"), false);
});

test("rejects non-directory and oversized directory responses", async () => {
  const notDir = fixture({ entries: { type: "file" } });
  assert.equal((await notDir.api.browse(request)).status, 400);
  const large = fixture({ entries: Array.from({ length: 201 }, (_, i) => ({ type: "dir", path: "src/d" + i, size: 0 })) });
  assert.equal((await large.api.browse(request)).status, 413);
});

test("fails closed when the selected installation lacks read-only branch/tree methods", async () => {
  const api = createGitHubSourceBrowserApi({
    accountStore: { getForUser: async () => account },
    accountApi: { listRepositories: async () => ({ status: 200, body: { repositories: [repository] } }) },
    createInstallationClient: async () => ({})
  });
  assert.equal((await api.browse(request)).status, 503);
});

test("folder navigation reuses the pinned SHA without resolving a moving branch again", async () => {
 const f = fixture();
 const result = await f.api.browse({ ...request, query: { path: "src/components", ref: sha } });
 assert.equal(result.status, 200);
 assert.equal(f.calls.some(x => x[0] === "branch"), false);
 assert.deepEqual(f.calls[3], ["directory", { owner: "owner", repo: "project", path: "src/components", ref: sha }]);
});
