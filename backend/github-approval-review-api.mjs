const TASK_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OWNER=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/** Read-only, owner-scoped endpoint for the exact review that the UI must display. */
export function createGithubApprovalReviewApi({changePlanVerifier}={}){
 if(!changePlanVerifier||typeof changePlanVerifier.verify!=="function")throw new TypeError("A server-side GitHub task change-plan verifier is required.");
 return Object.freeze({
  async get(request={}){
   const userId=request.auth?.userId,taskId=request.params?.taskId;
   if(typeof userId!=="string"||!OWNER.test(userId))return{status:401,body:{error:"Authentication required."}};
   if(typeof taskId!=="string"||!TASK_UUID.test(taskId))return{status:400,body:{error:"Invalid Build task identifier."}};
   try{
    const review=await changePlanVerifier.verify({userId,taskId});
    return review&&review.taskId===taskId?{status:200,body:{review}}:{status:404,body:{error:"Approval review is unavailable for this task."}};
   }catch{return{status:503,body:{error:"Approval review is temporarily unavailable."}};}
  }
 });
}
