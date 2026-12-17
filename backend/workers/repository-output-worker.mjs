export function createRepositoryOutputWorker({ taskStore, artifactStore, repositoryWorkflow }) {
  if (!taskStore || typeof taskStore.get !== "function" ||
      !artifactStore || typeof artifactStore.getForTask !== "function" ||
      !repositoryWorkflow || typeof repositoryWorkflow.createPullRequest !== "function") {
    throw new TypeError("Owner-scoped task, private artifact and GitHub workflow adapters are required.");
  }
  return Object.freeze({
    async publishApprovedTask({ ownerId, taskId, taskVersion, approvalDigest }) {
      const task = await taskStore.get(ownerId, taskId);
      if (!task || task.status !== "approved" || task.taskVersion !== taskVersion ||
          task.approvalDigest !== approvalDigest) throw new Error("Only the exact approved task version can be published.");
      const artifact = await artifactStore.getForTask({ ownerId, taskId, taskVersion });
      if (!artifact || artifact.ownerId !== ownerId || artifact.taskId !== taskId ||
          artifact.taskVersion !== taskVersion || !Array.isArray(artifact.files)) {
        throw new Error("No matching private worker artifact is available for this approved task.");
      }
      return repositoryWorkflow.createPullRequest({
        ownerId, accountId: task.githubAccountId, repository: task.repository,
        taskId, taskVersion, approvalDigest,
        title: artifact.title, summary: artifact.summary, files: artifact.files
      });
    }
  });
}
