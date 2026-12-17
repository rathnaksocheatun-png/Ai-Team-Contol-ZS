const statusEl = document.querySelector("#status");
const systemStatus = document.querySelector("#system-status");
const providerList = document.querySelector("#provider-list");
const accountSelect = document.querySelector("#account");
const repoSelect = document.querySelector("#repo");
const connectLink = document.querySelector("#github-connect");
const logoutButton = document.querySelector("#github-logout");
let csrfToken = null;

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

function setOptions(select, placeholder, options) {
  select.replaceChildren(new Option(placeholder, ""));
  for (const item of options) select.add(new Option(item.label, item.value));
}

async function loadRepositories() {
  const selected = accountSelect.selectedOptions[0];
  const accountId = selected?.dataset.accountId;
  setOptions(repoSelect, accountId ? "Loading repositories…" : "Select a GitHub account first", []);
  repoSelect.disabled = true;
  if (!accountId) return;
  try {
    const response = await fetch("/api/github/repos?accountId=" + encodeURIComponent(accountId), {
      headers: { accept: "application/json" }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to load repositories.");
    setOptions(repoSelect, "Choose a repository", result.repositories.map((repo) => ({
      label: repo.fullName + (repo.private ? " · Private" : ""),
      value: repo.fullName
    })));
    repoSelect.disabled = false;
  } catch (error) {
    setOptions(repoSelect, "Repository list unavailable", []);
    statusEl.textContent = error.message || "Unable to load repositories.";
  }
}

async function loadBackendStatus() {
  try {
    const [healthResponse, providerResponse, meResponse] = await Promise.all([
      fetch("/api/health", { headers: { accept: "application/json" } }),
      fetch("/api/providers", { headers: { accept: "application/json" } }),
      fetch("/api/me", { headers: { accept: "application/json" } })
    ]);
    if (!healthResponse.ok || !providerResponse.ok || !meResponse.ok) throw new Error("Backend status unavailable.");
    const health = await healthResponse.json();
    const providerData = await providerResponse.json();
    const me = await meResponse.json();
    systemStatus.textContent = health.status === "ok"
      ? (health.persistenceConfigured ? "Backend online · PostgreSQL ready" : "Backend online · preview mode")
      : "Backend status unknown";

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

    if (me.authenticated) {
      csrfToken = me.csrfToken;
      connectLink.textContent = "Link another account";
      logoutButton.hidden = false;
      const accounts = Array.isArray(me.accounts) ? me.accounts : [];
      setOptions(accountSelect, "Choose a GitHub account", accounts.map((item) => ({
        label: item.login,
        value: item.login,
        accountId: item.account_id
      })));
      for (const option of accountSelect.options) {
        const found = accounts.find((item) => item.login === option.value);
        if (found) option.dataset.accountId = found.account_id;
      }
      if (accounts.length) {
        accountSelect.selectedIndex = 1;
        await loadRepositories();
      }
      await loadTrainingNotes();
    } else {
      connectLink.textContent = "Connect GitHub";
      logoutButton.hidden = true;
      setOptions(accountSelect, "Connect GitHub first", []);
      setOptions(repoSelect, "Select a GitHub account first", []);
      repoSelect.disabled = true;
    }
  } catch {
    systemStatus.textContent = "Backend not connected";
  }
}

async function loadTrainingNotes() {
  const container = document.querySelector("#training-notes");
  if (!container || !csrfToken) return;
  try {
    const response = await fetch("/api/training/notes", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error("Private training storage is not configured.");
    const result = await response.json();
    container.replaceChildren();
    for (const note of result.notes) {
      const item = document.createElement("article");
      const title = document.createElement("b");
      const content = document.createElement("p");
      const remove = document.createElement("button");
      title.textContent = note.title;
      content.textContent = note.content;
      remove.textContent = "Delete";
      remove.className = "secondary";
      remove.type = "button";
      remove.addEventListener("click", async () => {
        const deleted = await fetch("/api/training/notes/" + encodeURIComponent(note.note_id), { method: "DELETE", headers: { "x-csrf-token": csrfToken } });
        if (deleted.ok) await loadTrainingNotes();
      });
      item.append(title, content, remove);
      container.append(item);
    }
    document.querySelector("#training-status").textContent = "Private notes loaded for this signed-in account.";
  } catch (error) { document.querySelector("#training-status").textContent = error.message; }
}

document.querySelector("#save-training")?.addEventListener("click", async () => {
  const title = document.querySelector("#training-title").value.trim();
  const content = document.querySelector("#training-content").value.trim();
  const status = document.querySelector("#training-status");
  if (!csrfToken) { status.textContent = "Connect GitHub first."; return; }
  try {
    const response = await fetch("/api/training/notes", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
      body: JSON.stringify({ title, content })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to save note.");
    document.querySelector("#training-title").value = "";
    document.querySelector("#training-content").value = "";
    status.textContent = "Private note saved.";
    await loadTrainingNotes();
  } catch (error) { status.textContent = error.message; }
});

document.querySelectorAll("[data-save-provider]").forEach((button) => {
  button.addEventListener("click", async () => {
    const providerId = button.dataset.saveProvider;
    const status = document.querySelector("#provider-settings-status");
    const apiKey = document.querySelector("#key-" + providerId).value;
    if (!csrfToken) { status.textContent = "Connect GitHub first."; return; }
    if (!apiKey) { status.textContent = "Paste the provider API key first."; return; }
    button.disabled = true;
    try {
      const response = await fetch("/api/providers/" + providerId + "/credential", {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ apiKey })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save provider key.");
      document.querySelector("#key-" + providerId).value = "";
      status.textContent = providerId + " key encrypted and saved.";
      await loadBackendStatus();
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });
});

document.querySelectorAll("[data-test-provider]").forEach((button) => {
  button.addEventListener("click", async () => {
    const providerId = button.dataset.testProvider;
    const model = document.querySelector("#model-" + providerId).value.trim();
    const status = document.querySelector("#provider-settings-status");
    if (!csrfToken) { status.textContent = "Connect GitHub first."; return; }
    button.disabled = true;
    try {
      const response = await fetch("/api/providers/" + providerId + "/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ model, prompt: "Reply with a short connection confirmation and the provider name." })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Provider test failed.");
      status.textContent = providerId + " connection test succeeded: " + result.text.slice(0, 240);
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });
});

accountSelect.addEventListener("change", loadRepositories);

logoutButton.addEventListener("click", async () => {
  if (!csrfToken) return;
  logoutButton.disabled = true;
  try {
    const response = await fetch("/auth/logout", {
      method: "POST",
      headers: { "x-csrf-token": csrfToken, accept: "application/json" }
    });
    if (!response.ok && response.status !== 204) throw new Error("Sign out failed.");
    csrfToken = null;
    await loadBackendStatus();
    statusEl.textContent = "Signed out. No background tasks were running.";
  } catch (error) {
    statusEl.textContent = error.message || "Sign out failed.";
  } finally {
    logoutButton.disabled = false;
  }
});

document.querySelector("#start").addEventListener("click", async () => {
  const account = accountSelect.value.trim();
  const repository = repoSelect.value.trim();
  const task = document.querySelector("#task").value.trim();
  const approved = document.querySelector("#approve").checked;

  if (!account) {
    statusEl.textContent = "Connect and select a GitHub account first.";
    return;
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || repository.includes("..")) {
    statusEl.textContent = "Select an accessible repository first.";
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
    statusEl.textContent = "Preflight passed. Task execution is not enabled yet.";
  } catch (error) {
    statusEl.textContent = error.message || "Backend is unavailable. No task was started.";
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#stop").addEventListener("click", () => {
  statusEl.textContent = "Cancelled. No background jobs exist in this preview.";
});

const authResult = new URLSearchParams(location.search).get("auth");
if (authResult === "connected") statusEl.textContent = "GitHub account connected successfully.";
if (authResult === "failed") statusEl.textContent = "GitHub sign-in failed. Check App configuration and try again.";
if (authResult === "denied") statusEl.textContent = "GitHub authorization was cancelled.";
loadBackendStatus();
