import {createGithubApprovalConfirmationService} from "./github-approval-confirmation-service.mjs";

/** Auth identity is supplied only by the server's trusted session middleware. */
export function createGithubApprovalConfirmationApi({store,verifyReview,now=()=>new Date(),randomToken}={}){
 return createGithubApprovalConfirmationService({
  store,
  authenticate:async request=>request?.auth??null,
  verifyReview,
  now,
  ...(randomToken?{randomToken}:{})
 });
}
