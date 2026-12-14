import { createGitHubApiClient } from "./github-selector-client.mjs";
const byId = (id) => document.getElementById(id);
const statusEl = byId("status");
const activityEl = byId("activity");
const githubStatus = byId("github-connection-status");
const accountSelect = byId("github-account-select");
const repositorySelect = byId("github-repository-select");
const accountInput = byId("account");
const repositoryInput = byId("repo");
const selectedSummary = byId("github-selected-summary");
const githubApi = createGitHubApiClient();

let connectedAccounts = [];
let selectedAccountId = "";
let selectedRepository = "";

function addActivity(message) {
  const entry = document.createElement("div");
  entry.className = "activity-entry";
  entry.textContent = message;
  if (activityEl.classList.contains("empty-state")) {
    activityEl.className = "";
    activityEl.replaceChildren();
  }
  activityEl.prepend(entry);
}
function setOptions(select, placeholder, items, valueOf, labelOf) {
  select.replaceChildren();
  const first = document.createElement("option");
  first.value = "";
  first.textContent = placeholder;
  select.append(first);
  for (const item of items) {
    const option = document.createElement("option");
    option.value = valueOf(item);
    option.textContent = labelOf(item);
    select.append(option);
  }
}
function updateSelectionSummary() {
  const account = connectedAccounts.find(item => item.id === selectedAccountId);
  const repository = selectedRepository;
  accountInput.value = account?.login ?? "";
  repositoryInput.value = repository;
  selectedSummary.textContent = account && repository
    ? "Task destination: " + account.login + " / " + repository.split("/").at(-1)
    : account ? "Account selected: " + account.login + ". Choose a repository."
    : "No GitHub account or repository selected.";
  byId("github-disconnect-button").disabled = !account;
}
async function loadRepositories(accountId, preferredRepository = "") {
  selectedRepository = "";
  setOptions(repositorySelect, "Loading repositories…", [], x => x.fullName, x => x.fullName);
  repositorySelect.disabled = true;
  updateSelectionSummary();
  if (!accountId) {
    setOptions(repositorySelect, "Select an account first", [], x => x.fullName, x => x.fullName);
    return;
  }
  try {
    const result = await githubApi.listRepositories(accountId);
    const repos = result.repositories ?? [];
    setOptions(repositorySelect, repos.length ? "Choose a repository" : "No repositories available", repos, x => x.fullName, x => x.fullName + (x.private ? " · Private" : " · Public"));
    repositorySelect.disabled = repos.length === 0;
    if (preferredRepository && repos.some(x => x.fullName === preferredRepository)) {
      repositorySelect.value = preferredRepository;
      selectedRepository = preferredRepository;
    }
    updateSelectionSummary();
  } catch (error) {
    setOptions(repositorySelect, "Could not load repositories", [], x => x.fullName, x => x.fullName);
    githubStatus.textContent = error.message;
  }
}
async function loadAccounts() {
  githubStatus.textContent = "Loading connected GitHub accounts…";
  byId("github-refresh-button").disabled = true;
  try {
    const result = await githubApi.listAccounts();
    connectedAccounts = result.accounts ?? [];
    const previous = selectedAccountId;
    setOptions(accountSelect, connectedAccounts.length ? "Choose a connected account" : "No connected account", connectedAccounts, x => x.id, x => x.login + " · " + x.accountType);
    accountSelect.disabled = connectedAccounts.length === 0;
    selectedAccountId = connectedAccounts.some(x => x.id === previous) ? previous : "";
    accountSelect.value = selectedAccountId;
    githubStatus.textContent = connectedAccounts.length + " connected account(s) available.";
    if (selectedAccountId) await loadRepositories(selectedAccountId, selectedRepository);
    else {
      selectedRepository = "";
      setOptions(repositorySelect, "Select an account first", [], x => x.fullName, x => x.fullName);
      repositorySelect.disabled = true;
      updateSelectionSummary();
    }
  } catch (error) {
    connectedAccounts = [];
    selectedAccountId = "";
    selectedRepository = "";
    accountSelect.disabled = true;
    repositorySelect.disabled = true;
    setOptions(accountSelect, "GitHub connection unavailable", [], x => x.id, x => x.login);
    setOptions(repositorySelect, "Connect an account first", [], x => x.fullName, x => x.fullName);
    githubStatus.textContent = error.message + " — the server may not have GitHub App configuration yet.";
    updateSelectionSummary();
  } finally {
    byId("github-refresh-button").disabled = false;
  }
}
byId("github-connect-button").addEventListener("click", async () => {
  const button = byId("github-connect-button");
  button.disabled = true;
  githubStatus.textContent = "Preparing secure GitHub connection…";
  try {
    const result = await githubApi.beginConnect();
    window.location.assign(result.redirectUrl);
  } catch (error) {
    githubStatus.textContent = error.message;
    button.disabled = false;
  }
});
byId("github-refresh-button").addEventListener("click", loadAccounts);
accountSelect.addEventListener("change", async () => {
  selectedAccountId = accountSelect.value;
  selectedRepository = "";
  await loadRepositories(selectedAccountId);
});
repositorySelect.addEventListener("change", () => {
  selectedRepository = repositorySelect.value;
  updateSelectionSummary();
});
byId("github-disconnect-button").addEventListener("click", async () => {
  if (!selectedAccountId) return;
  const account = connectedAccounts.find(x => x.id === selectedAccountId);
  if (!account || !window.confirm("Disconnect the GitHub App from " + account.login + "? This does not delete repositories.")) return;
  const button = byId("github-disconnect-button");
  button.disabled = true;
  try {
    await githubApi.disconnect(selectedAccountId);
    githubStatus.textContent = "GitHub account disconnected.";
    selectedAccountId = "";
    selectedRepository = "";
    await loadAccounts();
  } catch (error) {
    githubStatus.textContent = error.message;
    button.disabled = false;
  }
});

byId("start").addEventListener("click", () => {
  const account = accountInput.value.trim();
  const repo = repositoryInput.value.trim();
  const task = byId("task").value.trim();
  const approved = byId("approve").checked;
  if (!account || !repo) { statusEl.textContent = "Connect GitHub and explicitly select an account and repository first."; byId("github-connect").scrollIntoView({behavior:"smooth"}); return; }
  if (!task) { statusEl.textContent = "Describe the task before reviewing it."; byId("task").focus(); return; }
  if (!approved) { statusEl.textContent = "Confirm approval of the complete task plan first."; byId("approve").focus(); return; }
  statusEl.textContent = "Preview validated for " + repo + ". No AI or GitHub work was started.";
  addActivity("Preview destination selected: " + repo + ". No remote action was performed.");
});
byId("stop").addEventListener("click", () => {
  statusEl.textContent = "Preview stopped. No background jobs existed, and no remote work was running.";
  addActivity("Preview stopped locally. No live job cancellation was needed.");
});

// Provider controls remain disabled until authenticated HTTP routes, durable
// encrypted storage, and production transport protections are connected.
const authStatus = byId("auth-status");
const loginButton = byId("login-button");
const logoutButton = byId("logout-button");
async function refreshAuthStatus() {
  try {
    const response = await fetch("/auth/status", { credentials: "same-origin", headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("status unavailable");
    const result = await response.json();
    authStatus.textContent = result.authenticated ? "Signed in" : "Not signed in";
    loginButton.hidden = Boolean(result.authenticated);
    logoutButton.hidden = !result.authenticated;
  } catch {
    authStatus.textContent = "Authentication unavailable";
    loginButton.hidden = true;
    logoutButton.hidden = true;
  }
}
loginButton.addEventListener("click", () => { window.location.assign("/auth/login"); });
logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;
  try {
    const response = await fetch("/auth/logout", { method: "POST", credentials: "same-origin", headers: { Origin: window.location.origin } });
    if (!response.ok) throw new Error("sign out failed");
    await refreshAuthStatus();
  } catch { authStatus.textContent = "Sign out failed. Please retry."; }
  finally { logoutButton.disabled = false; }
});
refreshAuthStatus();
loadAccounts();
