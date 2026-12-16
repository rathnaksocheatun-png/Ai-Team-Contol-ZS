const TASK_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OWNER=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Bridges the approval API's verifier callback to the owner-scoped server plan
 * verifier. The browser may select a task ID, but every review field is rebuilt
 * from the server-side plan and read-only GitHub verification.
 */
export function createGithubApprovalReviewResolver({changePlanVerifier}={}){
 if(!changePlanVerifier||typeof changePlanVerifier.verify!=="function")throw new TypeError("A server-side GitHub task change-plan verifier is required.");
 return async function verifyReview({userId,submittedReview}={}){
  const taskId=submittedReview?.taskId;
  if(typeof userId!=="string"||!OWNER.test(userId)||typeof taskId!=="string"||!TASK_UUID.test(taskId))return null;
  const verified=await changePlanVerifier.verify({userId,taskId});
  if(!verified||verified.taskId!==taskId)return null;
  return Object.freeze({
   taskId:verified.taskId,
   accountId:verified.accountId,
   repositoryId:verified.repositoryId,
   baseRef:verified.baseRef,
   baseSha:verified.baseSha,
   planDigest:verified.planDigest,
   manifestDigest:verified.manifestDigest,
   changes:verified.changes,
   totalFiles:verified.totalFiles,
   totalBytes:verified.totalBytes,
   expiresAt:verified.expiresAt
  });
 };
}
