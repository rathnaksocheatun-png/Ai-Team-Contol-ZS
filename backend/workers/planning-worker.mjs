export async function runPlanningWorkerOnce({queue,planner,workerId,onError=()=>{}}) {
  if(!queue||typeof queue.claimNext!=="function"||typeof queue.savePlan!=="function"||typeof queue.releaseClaim!=="function") throw new TypeError("A durable planning queue is required.");
  if(typeof planner!=="function") throw new TypeError("A planning adapter function is required.");
  const task=await queue.claimNext({workerId}); if(!task) return Object.freeze({worked:false});
  try {
    const plan=await planner(Object.freeze({taskId:task.id,ownerId:task.ownerId,githubAccountId:task.githubAccountId,repository:task.repository,description:task.description,planningAttempts:task.planningAttempts}));
    const saved=await queue.savePlan({ownerId:task.ownerId,taskId:task.id,leaseToken:task.leaseToken,plan});
    return saved?Object.freeze({worked:true,status:"awaiting_approval",taskId:task.id,taskVersion:saved.taskVersion}):Object.freeze({worked:true,status:"lease_lost"});
  } catch(error) {
    try { await onError(error); } catch {}
    const released=await queue.releaseClaim({ownerId:task.ownerId,taskId:task.id,leaseToken:task.leaseToken,reason:"planner_error"});
    return Object.freeze({worked:true,status:released?.status??"lease_lost",taskId:task.id});
  }
}
