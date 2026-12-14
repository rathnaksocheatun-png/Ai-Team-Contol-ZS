const MAX_ACCOUNTS = 100;
const MAX_REPOSITORIES = 100;
function required(value, label, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new TypeError(label + " is invalid.");
  return value.trim();
}
function safeAccount(row) {
  return Object.freeze({ id: row.id, login: row.login, accountType: row.accountType, connectedAt: row.connectedAt });
}
function safeRepository(repo) {
  if (!repo || !Number.isSafeInteger(Number(repo.id)) || Number(repo.id) <= 0 || typeof repo.full_name !== "string" ||
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo.full_name) || typeof repo.default_branch !== "string") {
    throw new Error("GitHub returned an invalid repository record.");
  }
  return Object.freeze({ id: String(repo.id), fullName: repo.full_name, private: Boolean(repo.private), defaultBranch: repo.default_branch });
}

export function createGitHubAccountRepositoryApi({ accountStore, createInstallationClient }) {
  if (!accountStore || typeof accountStore.listForUser !== "function" || typeof accountStore.getForUser !== "function" ||
      typeof createInstallationClient !== "function") throw new TypeError("GitHub account store and installation client factory are required.");

  async function listAccounts(request) {
    const userId = required(request?.auth?.userId, "Authenticated user");
    const rows = await accountStore.listForUser(userId, MAX_ACCOUNTS);
    return { status: 200, body: { accounts: rows.slice(0, MAX_ACCOUNTS).map(safeAccount) } };
  }

  async function listRepositories(request) {
    const userId = required(request?.auth?.userId, "Authenticated user");
    const accountId = required(request?.params?.accountId, "GitHub account id", 128);
    const account = await accountStore.getForUser(userId, accountId);
    if (!account || account.revokedAt) return { status: 404, body: { error: "github_account_not_found" } };
    const client = await createInstallationClient({ userId, account });
    if (!client || typeof client.listRepositories !== "function") throw new Error("GitHub installation client is unavailable.");
    const result = await client.listRepositories({ perPage: MAX_REPOSITORIES });
    if (!Array.isArray(result)) throw new Error("GitHub repository response is invalid.");
    const repositories = result.slice(0, MAX_REPOSITORIES).map(safeRepository);
    return { status: 200, body: { account: safeAccount(account), repositories } };
  }

  return Object.freeze({ listAccounts, listRepositories });
}
