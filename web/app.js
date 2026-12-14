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
