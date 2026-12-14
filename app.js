const statusEl = document.querySelector("#status");
document.querySelector("#start").addEventListener("click", () => {
  const repo = document.querySelector("#repo").value.trim();
  const task = document.querySelector("#task").value.trim();
  const approved = document.querySelector("#approve").checked;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    statusEl.textContent = "Enter a valid repository in owner/name format.";
    return;
  }
  if (!task) {
    statusEl.textContent = "Describe the task first.";
    return;
  }
  if (!approved) {
    statusEl.textContent = "Approve the complete task plan before starting.";
    return;
  }
  statusEl.textContent = "Preview only: request validated. No AI API or GitHub operation was started.";
});
document.querySelector("#stop").addEventListener("click", () => {
  statusEl.textContent = "Preview only: standby. No background jobs exist in this starter.";
});
