const statusEl = document.querySelector("#status");
const systemStatus = document.querySelector("#system-status");
const providerList = document.querySelector("#provider-list");
const accountSelect = document.querySelector("#account");
const repoSelect = document.querySelector("#repo");
const connectLink = document.querySelector("#github-connect");
const logoutButton = document.querySelector("#github-logout");
const trainingStatus = document.querySelector("#training-status");
const trainingNotes = document.querySelector("#training-notes");
const taskList = document.querySelector("#task-list");
let csrfToken = null;
let isAuthenticated = false;
let taskIdempotencyKey = null;

const providerKeyPages = {
  openai: "https://platform.openai.com/api-keys",
  anthropic: "https://console.anthropic.com/settings/keys",
  google: "https://aistudio.google.com/app/apikey",
  deepseek: "https://platform.deepseek.com/api_keys",
  xai: "https://console.x.ai/"
};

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
  for (const item of options) {
    const option = new Option(item.label, item.value);
    if (item.accountId) option.dataset.accountId = item.accountId;
    select.add(option);
  }
}

async function loadRepositories() {
  const accountId = accountSelect.selectedOptions[0]?.dataset.accountId;
  const previous = repoSelect.value;
  setOptions(repoSelect, accountId ? "Loading repositories…" : "Select a GitHub account first", []);
  repoSelect.disabled = true;
  if (!accountId) return;
  try {
    const response = await fetch("/api/github/repos?accountId=" + encodeURIComponent(accountId), {
      headers: { accept: "application/json" }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to load repositories.");
    const repositories = Array.isArray(result.repositories) ? result.repositories : [];
    setOptions(repoSelect, repositories.length ? "Choose a repository" : "No accessible repositories", repositories.map((repo) => ({
      label: repo.fullName + (repo.private ? " · Private" : ""),
      value: repo.fullName
    })));
    repoSelect.disabled = repositories.length === 0;
    if (repositories.some(repo => repo.fullName === previous)) repoSelect.value = previous;
  } catch (error) {
    setOptions(repoSelect, "Repository list unavailable", []);
    statusEl.textContent = error.message || "Unable to load repositories.";
  }
}

async function saveProviderCredential(providerId, input, button) {
  if (!isAuthenticated || !csrfToken || !input.value.trim()) {
    statusEl.textContent = "Sign in and enter an API key first.";
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch("/api/providers/" + encodeURIComponent(providerId) + "/credential", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": csrfToken, accept: "application/json" },
      body: JSON.stringify({ apiKey: input.value })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to save API key.");
    input.value = "";
    statusEl.textContent = providerId + " key saved encrypted. Provider execution remains disabled pending cost controls.";
    await loadBackendStatus();
  } catch (error) {
    statusEl.textContent = error.message || "Unable to save API key.";
  } finally {
    button.disabled = false;
  }
}

async function removeProviderCredential(providerId, button) {
  if (!isAuthenticated || !csrfToken) return;
  button.disabled = true;
  try {
    const response = await fetch("/api/providers/" + encodeURIComponent(providerId) + "/credential", {
      method: "DELETE",
      headers: { "x-csrf-token": csrfToken, accept: "application/json" }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to remove API key.");
    statusEl.textContent = result.removed ? providerId + " key removed." : "No saved key was found.";
    await loadBackendStatus();
  } catch (error) {
    statusEl.textContent = error.message || "Unable to remove API key.";
  } finally {
    button.disabled = false;
  }
}

function renderProviders(providers) {
  providerList.replaceChildren(...providers.map((provider) => {
    const article = document.createElement("article");
    const name = document.createElement("b");
    const role = document.createElement("span");
    const state = document.createElement("i");
    const controls = document.createElement("div");
    const input = document.createElement("input");
    const save = document.createElement("button");
    const remove = document.createElement("button");
    const getKey = document.createElement("a");

    name.textContent = provider.name;
    role.textContent = roles[provider.id] || "Specialist";
    state.textContent = provider.connected ? "Key saved · execution off" : "Not connected";
    controls.className = "provider-controls";
    input.type = "password";
    input.autocomplete = "new-password";
    input.placeholder = "Paste API key";
    input.setAttribute("aria-label", provider.name + " API key");
    save.type = "button";
    save.className = "secondary";
    save.textContent = "Save key";
    save.disabled = !isAuthenticated;
    save.addEventListener("click", () => saveProviderCredential(provider.id, input, save));
    remove.type = "button";
    remove.className = "secondary";
    remove.textContent = "Remove";
    remove.hidden = !provider.connected;
    remove.disabled = !isAuthenticated;
    remove.addEventListener("click", () => removeProviderCredential(provider.id, remove));

    const providerKeyPage = providerKeyPages[provider.id];
    if (providerKeyPage) {
      getKey.href = providerKeyPage;
      getKey.target = "_blank";
      getKey.rel = "noopener noreferrer";
      getKey.className = "secondary";
      getKey.textContent = "Get API key";
      getKey.setAttribute("aria-label", "Open official " + provider.name + " API key page in a new tab");
      controls.append(input, getKey, save, remove);
    } else {
      controls.append(input, save, remove);
    }
    article.append(name, role, state, controls);
    return article;
  }));
}

async function loadTasks() {
  if (!isAuthenticated || !csrfToken) {
    taskList.textContent = "Sign in to view your private task queue.";
    return;
  }
  try {
    const response = await fetch("/api/tasks", { headers: { accept: "application/json" } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Task queue is unavailable.");
    const tasks = Array.isArray(result.tasks) ? result.tasks : [];
    if (!tasks.length) {
      taskList.textContent = "No queued tasks yet.";
      return;
    }
    taskList.replaceChildren(...tasks.map(task => {
      const card = document.createElement("article");
      const heading = document.createElement("div");
      const repo = document.createElement("b");
      const status = document.createElement("span");
      const description = document.createElement("p");
      const footer = document.createElement("div");
      card.className = "task-card";
      heading.className = "task-heading";
      repo.textContent = task.repository;
      status.className = "task-status";
      status.textContent = task.status.replaceAll("_", " ");
      description.textContent = task.description;
      footer.className = "task-footer";
      const created = new Date(task.createdAt);
      const date = document.createElement("small");
      date.textContent = Number.isNaN(created.getTime()) ? "" : created.toLocaleString();
      footer.append(date);

      if (task.plan && typeof task.plan === "object") {
        const review = document.createElement("section");
        const reviewTitle = document.createElement("b");
        const planContent = document.createElement("pre");
        review.className = "task-plan-review";
        reviewTitle.textContent = "AI plan · review before approval";
        planContent.className = "task-plan-content";
        planContent.textContent = JSON.stringify(task.plan, null, 2);
        review.append(reviewTitle, planContent);
        card.append(review);

        if (task.status === "awaiting_approval" &&
            Number.isSafeInteger(task.taskVersion) && task.taskVersion > 0 &&
            typeof task.approvalDigest === "string" && /^[a-f0-9]{64}$/.test(task.approvalDigest)) {
          const approve = document.createElement("button");
          approve.type = "button";
          approve.className = "secondary";
          approve.textContent = "Approve this plan";
          approve.addEventListener("click", () => approveTask(task.id, task.taskVersion, task.approvalDigest, approve));
          footer.append(approve);
        } else if (task.status === "approved") {
          const approved = document.createElement("small");
          approved.textContent = "Plan approved. Code execution and GitHub changes have not started.";
          footer.append(approved);
        }
      }

      if (["queued", "planning", "awaiting_approval", "approved", "executing"].includes(task.status)) {
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "secondary";
        cancel.textContent = "Cancel";
        cancel.addEventListener("click", () => cancelTask(task.id, cancel));
        footer.append(cancel);
      }
      heading.append(repo, status);
      card.append(heading, description, footer);
      return card;
    }));
  } catch (error) {
    taskList.textContent = error.message || "Task queue is unavailable.";
  }
}

async function approveTask(taskId, taskVersion, approvalDigest, button) {
  if (!isAuthenticated || !csrfToken) return;
  button.disabled = true;
  statusEl.textContent = "Submitting the exact plan version for approval…";
  try {
    const response = await fetch("/api/tasks/" + encodeURIComponent(taskId) + "/approve", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-csrf-token": csrfToken,
        accept: "application/json"
      },
      body: JSON.stringify({ taskVersion, approvalDigest })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to approve this plan.");
    statusEl.textContent = result.message || "Plan approved. No code execution or GitHub change has started.";
    await loadTasks();
  } catch (error) {
    statusEl.textContent = error.message || "Unable to approve this plan.";
    await loadTasks();
  } finally {
    button.disabled = false;
  }
}

async function cancelTask(taskId, button) {
  if (!isAuthenticated || !csrfToken) return;
  button.disabled = true;
  try {
    const response = await fetch("/api/tasks/" + encodeURIComponent(taskId) + "/cancel", {
      method: "POST",
      headers: { "x-csrf-token": csrfToken, accept: "application/json" }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to cancel task.");
    statusEl.textContent = "Task cancelled.";
    await loadTasks();
  } catch (error) {
    statusEl.textContent = error.message || "Unable to cancel task.";
  } finally {
    button.disabled = false;
  }
}

async function loadTrainingNotes() {
  if (!isAuthenticated || !csrfToken) {
    trainingStatus.textContent = "Sign in to use private training notes.";
    trainingNotes.replaceChildren();
    return;
  }
  try {
    const response = await fetch("/api/training/notes", { headers: { accept: "application/json" } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Private training storage is unavailable.");
    const notes = Array.isArray(result.notes) ? result.notes : [];
    trainingStatus.textContent = notes.length ? notes.length + " private note(s) saved." : "No private notes yet.";
    trainingNotes.replaceChildren(...notes.map(note => {
      const card = document.createElement("article");
      const title = document.createElement("b");
      const content = document.createElement("p");
      const remove = document.createElement("button");
      card.className = "note-card";
      title.textContent = note.title;
      content.textContent = note.content;
      remove.type = "button";
      remove.className = "secondary";
      remove.textContent = "Delete";
      remove.addEventListener("click", () => removeTrainingNote(note.note_id, remove));
      card.append(title, content, remove);
      return card;
    }));
  } catch (error) {
    trainingStatus.textContent = error.message || "Private training storage is unavailable.";
  }
}

async function saveTrainingNote() {
  const title = document.querySelector("#training-title").value.trim();
  const content = document.querySelector("#training-content").value.trim();
  const button = document.querySelector("#save-training-note");
  if (!isAuthenticated || !csrfToken) {
    trainingStatus.textContent = "Sign in first.";
    return;
  }
  if (!title || !content) {
    trainingStatus.textContent = "Enter a title and private note content.";
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch("/api/training/notes", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": csrfToken, accept: "application/json" },
      body: JSON.stringify({ title, content })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to save private note.");
    document.querySelector("#training-title").value = "";
    document.querySelector("#training-content").value = "";
    await loadTrainingNotes();
  } catch (error) {
    trainingStatus.textContent = error.message || "Unable to save private note.";
  } finally {
    button.disabled = false;
  }
}

async function removeTrainingNote(noteId, button) {
  if (!isAuthenticated || !csrfToken) return;
  button.disabled = true;
  try {
    const response = await fetch("/api/training/notes/" + encodeURIComponent(noteId), {
      method: "DELETE",
      headers: { "x-csrf-token": csrfToken, accept: "application/json" }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to delete note.");
    await loadTrainingNotes();
  } catch (error) {
    trainingStatus.textContent = error.message || "Unable to delete note.";
  } finally {
    button.disabled = false;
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

    isAuthenticated = me.authenticated === true;
    csrfToken = typeof me.csrfToken === "string" ? me.csrfToken : null;
    if (me.authenticated) {
      connectLink.textContent = "Link another account";
      logoutButton.hidden = false;
      const accounts = Array.isArray(me.accounts) ? me.accounts : [];
      const selectedLogin = accountSelect.value;
      setOptions(accountSelect, "Choose a GitHub account", accounts.map((item) => ({
        label: item.login,
        value: item.login,
        accountId: item.account_id
      })));
      if (accounts.length) {
        accountSelect.value = accounts.some(item => item.login === selectedLogin) ? selectedLogin : accounts[0].login;
        await loadRepositories();
      } else {
        setOptions(repoSelect, "Link a GitHub account first", []);
        repoSelect.disabled = true;
      }
      await loadTrainingNotes();
      await loadTasks();
    } else {
      connectLink.textContent = "Connect GitHub";
      logoutButton.hidden = true;
      setOptions(accountSelect, "Connect GitHub first", []);
      setOptions(repoSelect, "Select a GitHub account first", []);
      repoSelect.disabled = true;
      await loadTrainingNotes();
      await loadTasks();
    }
    renderProviders(Array.isArray(providerData.providers) ? providerData.providers : []);
  } catch {
    systemStatus.textContent = "Backend not connected";
  }
}

connectLink.addEventListener("click", async () => {
  if (!csrfToken) {
    await loadBackendStatus();
  }
  if (!csrfToken) {
    statusEl.textContent = "GitHub authentication is not configured yet.";
    return;
  }
  connectLink.disabled = true;
  try {
    const response = await fetch("/auth/github/start", {
      method: "POST",
      headers: { "x-csrf-token": csrfToken, accept: "application/json" }
    });
    const result = await response.json();
    if (!response.ok || typeof result.url !== "string") throw new Error(result.error || "Unable to start GitHub authorization.");
    location.assign(result.url);
  } catch (error) {
    statusEl.textContent = error.message || "Unable to start GitHub authorization.";
  } finally {
    connectLink.disabled = false;
  }
});

accountSelect.addEventListener("change", () => { taskIdempotencyKey = null; loadRepositories(); });
repoSelect.addEventListener("change", () => { taskIdempotencyKey = null; });
document.querySelector("#task").addEventListener("input", () => { taskIdempotencyKey = null; });
document.querySelector("#save-training-note").addEventListener("click", saveTrainingNote);

logoutButton.addEventListener("click", async () => {
  if (!isAuthenticated || !csrfToken) return;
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
    statusEl.textContent = "Approve adding this task to the private queue first.";
    return;
  }

  const button = document.querySelector("#start");
  button.disabled = true;
  statusEl.textContent = "Validating request with the backend…";
  try {
    const accountId = accountSelect.selectedOptions[0]?.dataset.accountId;
    if (!isAuthenticated || !csrfToken || !accountId) throw new Error("Sign in and select a linked GitHub account first.");
    const validationResponse = await fetch("/api/tasks/validate", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ account, repository, task, approved: true })
    });
    const validation = await validationResponse.json();
    if (!validationResponse.ok) throw new Error(validation.error || "Task validation failed.");
    taskIdempotencyKey ||= crypto.randomUUID();
    const response = await fetch("/api/tasks", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": csrfToken, accept: "application/json" },
      body: JSON.stringify({ account, accountId, repository, task, approved: true, idempotencyKey: taskIdempotencyKey })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to save task.");
    taskIdempotencyKey = null;
    statusEl.textContent = result.message || "Task saved to the private queue.";
    await loadTasks();
  } catch (error) {
    statusEl.textContent = error.message || "Backend is unavailable. No task was started.";
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#stop").addEventListener("click", () => {
  document.querySelector("#task").value = "";
  document.querySelector("#approve").checked = false;
  taskIdempotencyKey = null;
  statusEl.textContent = "Task form cleared. Saved tasks remain in your queue.";
});

const authResult = new URLSearchParams(location.search).get("auth");
if (authResult === "connected") statusEl.textContent = "GitHub account connected successfully.";
if (authResult === "failed") statusEl.textContent = "GitHub sign-in failed. Check App configuration and try again.";
if (authResult === "denied") statusEl.textContent = "GitHub authorization was cancelled.";
loadBackendStatus();
