const byId = (id) => document.getElementById(id);
const statusEl = byId("status");
const activityEl = byId("activity");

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

byId("start").addEventListener("click", () => {
  const account = byId("account").value.trim();
  const repo = byId("repo").value.trim();
  const task = byId("task").value.trim();
  const approved = byId("approve").checked;
  if (!account) { statusEl.textContent = "Enter the GitHub account owner for this run."; byId("account").focus(); return; }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) { statusEl.textContent = "Enter a repository in owner/name format."; byId("repo").focus(); return; }
  if (repo.split("/")[0].toLowerCase() !== account.toLowerCase()) { statusEl.textContent = "The repository owner must match the selected account owner."; byId("repo").focus(); return; }
  if (!task) { statusEl.textContent = "Describe the task before reviewing it."; byId("task").focus(); return; }
  if (!approved) { statusEl.textContent = "Confirm approval of the complete task plan first."; byId("approve").focus(); return; }
  statusEl.textContent = "Preview validated: account, repository, task and approval are present. No AI or GitHub work was started.";
  addActivity("Preview check passed for " + repo + ". No remote action was performed.");
});

byId("stop").addEventListener("click", () => {
  statusEl.textContent = "Preview stopped. No background jobs existed, and no remote work was running.";
  addActivity("Preview stopped locally. No live job cancellation was needed.");
});

// Provider controls remain disabled until authenticated HTTP routes, durable
// encrypted storage, and production transport protections are connected.
// Never persist API credentials in browser storage or log/echo them.


// Same-origin session controls. The HttpOnly session cookie is never read by JavaScript.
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
