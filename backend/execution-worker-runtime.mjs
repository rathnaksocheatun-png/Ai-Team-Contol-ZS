import {createBoundedBackgroundWorker} from "./bounded-background-worker.mjs";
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
