import {createGithubApprovalConfirmationService} from "./github-approval-confirmation-service.mjs";
import {createGithubApprovalReviewResolver} from "./github-approval-review-resolver.mjs";

/** Auth identity is supplied only by the server's trusted session middleware. */
export function createGithubApprovalConfirmationApi({store,verifyReview,changePlanVerifier,now=()=>new Date(),randomToken}={}){
 if(verifyReview!==undefined&&changePlanVerifier!==undefined)throw new TypeError("Provide either verifyReview or changePlanVerifier, not both.");
 const trustedReviewVerifier=changePlanVerifier?createGithubApprovalReviewResolver({changePlanVerifier}):verifyReview;
 return createGithubApprovalConfirmationService({
  store,
  authenticate:async request=>request?.auth??null,
  verifyReview:trustedReviewVerifier,
  now,
  ...(randomToken?{randomToken}:{})
 });
}
