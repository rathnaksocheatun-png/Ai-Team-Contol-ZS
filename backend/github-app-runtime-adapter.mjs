// Adapter boundary for a maintained GitHub App SDK. The host supplies the SDK-backed
// factories and the configured App identity privately; this module never handles
// browser-visible credentials or personal access tokens.
export function createGitHubAppRuntimeAdapter({appSlug, createAppClient, createInstallationClient}) {
  if (typeof appSlug !== "string" || !/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(appSlug)) throw new TypeError("A configured GitHub App slug is required.");
  if (typeof createAppClient !== "function" || typeof createInstallationClient !== "function") throw new TypeError("Maintained GitHub App SDK client factories are required.");
  return Object.freeze({
    appSlug,
    async inspectInstallation({installationId}) {
      if (typeof installationId !== "string" || !/^\d{1,20}$/.test(installationId)) throw new TypeError("Installation id is invalid.");
      const client = await createAppClient();
      if (!client || typeof client.getInstallation !== "function") throw new Error("GitHub App SDK installation inspector is unavailable.");
      const result = await client.getInstallation({installationId});
      const installation = result?.data ?? result;
      return {
        id: String(installation?.id ?? ""),
        accountId: String(installation?.account?.id ?? ""),
        login: installation?.account?.login,
        accountType: installation?.account?.type
      };
    },
    async createInstallationClient({installationId}) {
      if (typeof installationId !== "string" || !/^\d{1,20}$/.test(installationId)) throw new TypeError("Installation id is invalid.");
      const client = await createInstallationClient({installationId});
      if (!client || typeof client.listRepositories !== "function") throw new Error("GitHub App installation client is unavailable.");
      const contentApi = client.rest?.repos ?? client.repos ?? null;
      const gitApi = client.rest?.git ?? client.git ?? null;
      const getContent = contentApi?.getContent ?? client.getRepositoryContent;
      const getBranch = contentApi?.getBranch ?? client.getRepositoryBranch;
      return Object.freeze({
        async getRepositoryContent({owner, repo, path, ref} = {}) {
          if (typeof getContent !== "function") throw new Error("GitHub App SDK read-only repository contents API is unavailable.");
          if (typeof owner !== "string" || !/^[A-Za-z0-9_.-]+$/.test(owner) || typeof repo !== "string" || !/^[A-Za-z0-9_.-]+$/.test(repo) || typeof path !== "string" || !path || typeof ref !== "string" || !/^[a-f0-9]{40,64}$/i.test(ref)) throw new TypeError("Repository content request is invalid.");
          return await getContent.call(contentApi ?? client, {owner, repo, path, ref});
        },
        async getRepositoryBranch({owner, repo, branch} = {}) {
          if (typeof getBranch !== "function") throw new Error("GitHub App SDK read-only branch API is unavailable.");
          if (typeof owner !== "string" || !/^[A-Za-z0-9_.-]+$/.test(owner) || typeof repo !== "string" || !/^[A-Za-z0-9_.-]+$/.test(repo) || typeof branch !== "string" || !branch.trim() || branch.length > 255 || /[\\u0000-\\u001f\\u007f]/.test(branch)) throw new TypeError("Repository branch request is invalid.");
          return await getBranch.call(contentApi ?? client, {owner, repo, branch});
        },
        async getRepositoryDirectory({owner, repo, path = "", ref} = {}) {
          if (typeof getContent !== "function") throw new Error("GitHub App SDK read-only repository contents API is unavailable.");
          if (typeof owner !== "string" || !/^[A-Za-z0-9_.-]+$/.test(owner) || typeof repo !== "string" || !/^[A-Za-z0-9_.-]+$/.test(repo) || typeof path !== "string" || path.length > 1024 || path.startsWith("/") || path.includes("\\\\") || path.split("/").some(part => part === ".." || part === "." || part === "" && path !== "") || typeof ref !== "string" || !/^[a-f0-9]{40,64}$/i.test(ref)) throw new TypeError("Repository directory request is invalid.");
          const args = {owner, repo, ref, ...(path ? {path} : {})};
          return await getContent.call(contentApi ?? client, args);
        },
        async listRepositories({perPage = 100} = {}) {
          const result = await client.listRepositories({perPage: Math.min(Math.max(Number(perPage) || 100, 1), 100)});
          const data = result?.data ?? result;
          return Array.isArray(data) ? data : data?.repositories;
        }
      });
    }
  });
}
