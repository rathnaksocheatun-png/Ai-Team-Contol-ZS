const statusEl = document.querySelector("#status");
const systemStatus = document.querySelector("#system-status");
const providerList = document.querySelector("#provider-list");

const roles = {
  openai: "Coordinator",
  anthropic: "Architecture & security",
  google: "Research & analysis",
  deepseek: "Code & debugging",
  xai: "Independent review"
};

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item === tab));
    document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === `view-${tab.dataset.tab}`));
  });
});

async function loadBackendStatus() {
  try {
    const [healthResponse, providerResponse] = await Promise.all([
      fetch("/api/health", { headers: { accept: "application/json" } }),
      fetch("/api/providers", { headers: { accept: "application/json" } })
    ]);
    if (!healthResponse.ok || !providerResponse.ok) throw new Error("Backend status unavailable.");
    const health = await healthResponse.json();
    const providerData = await providerResponse.json();
    systemStatus.textContent = health.status === "ok" ? "Backend online · execution disabled" : "Backend status unknown";
    if (Array.isArray(providerData.providers)) {
      providerList.replaceChildren(...providerData.providers.map((provider) => {
        const article = document.createElement("article");
        const name = document.createElement("b");
        const role = document.createElement("span");
        const state = document.createElement("i");
        name.textContent = provider.name;
        role.textContent = roles[provider.id] || "Specialist";
        state.textContent = provider.connected ? "Connected" : "Not connected";
        article.append(name, role, state);
        return article;
      }));
    }
  } catch {
    systemStatus.textContent = "Backend not connected";
  }
}

document.querySelector("#start").addEventListener("click", async () => {
  const account = document.querySelector("#account").value.trim();
  const repository = document.querySelector("#repo").value.trim();
  const task = document.querySelector("#task").value.trim();
  const approved = document.querySelector("#approve").checked;

  if (!account) {
    statusEl.textContent = "Select the GitHub account explicitly first.";
    return;
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || repository.includes("..")) {
    statusEl.textContent = "Enter a valid repository in owner/name format.";
    return;
  }
  if (!task) {
    statusEl.textContent = "Describe the task first.";
    return;
  }
  if (!approved) {
    statusEl.textContent = "Approve preflight validation and planning before continuing.";
    return;
  }

  const button = document.querySelector("#start");
  button.disabled = true;
  statusEl.textContent = "Validating request with the backend…";
  try {
    const response = await fetch("/api/tasks/validate", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ account, repository, task, approved: true })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Task validation failed.");
    statusEl.textContent = "Preflight passed. No AI provider, GitHub operation, code execution or deployment was started.";
  } catch (error) {
    statusEl.textContent = error.message || "Backend is unavailable. No task was started.";
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#stop").addEventListener("click", () => {
  statusEl.textContent = "Cancelled. No background jobs exist in this preview.";
});

loadBackendStatus();
