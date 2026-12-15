import {createBoundedBackgroundWorker} from "./bounded-background-worker.mjs";
export function createWholeRunWorkerHandler({ orchestrator } = {}) {
 if(!orchestrator||typeof orchestrator.execute!=="function")throw new TypeError("A bounded whole-run orchestrator is required.");
 return async ({run,signal}) => {
  const result=await orchestrator.execute({run,signal});
  if(!result||result.status!=="success"||result.executionRunId!==run?.id||!Number.isInteger(result.completedStageCount)||
     result.completedStageCount<1||!Array.isArray(result.completedStageIds)||
     result.completedStageIds.length!==result.completedStageCount||
     result.completedStageIds.some(id=>typeof id!=="string"||!id.trim())||
     new Set(result.completedStageIds).size!==result.completedStageIds.length) {
   throw new Error("Whole-run orchestrator did not return a validated all-stages-completed result.");
  }
  return result;
 };
}

export function createExecutionWorkerRuntime({queueStore,enabled=false,workerId="ai-team-control-worker",timeoutMs=120000,heartbeatIntervalMs=Math.min(30000,Math.floor(timeoutMs/2)),handler}={}){
 if(typeof enabled!=="boolean")throw new TypeError("enabled must be boolean.");
 if(typeof handler!=="function")throw new TypeError("A worker handler is required.");
 const worker=createBoundedBackgroundWorker({queueStore,enabled,workerId,timeoutMs,heartbeatIntervalMs,maxConcurrency:1,handler});
 let closed=false;
 return Object.freeze({
  runOnce(){if(closed)return Promise.resolve(Object.freeze({status:"stopped",handled:false}));return worker.runOnce();},
  async shutdown(){closed=true;await worker.shutdown();},
  status(){return Object.freeze({...worker.status(),closed,activation:"manual_only"});}
 });
}
