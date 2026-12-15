const MAX_TIMEOUT_MS=120000;
export function createBoundedBackgroundWorker({queueStore,handler,enabled=false,workerId="dry-run-worker",timeoutMs=30000,maxConcurrency=1,heartbeatIntervalMs=30000,clock=()=>Date.now()}={}) {
 if(!queueStore)throw new TypeError("queueStore is required.");
 if(typeof handler!=="function")throw new TypeError("A worker handler is required.");
 if(typeof enabled!=="boolean")throw new TypeError("enabled must be boolean.");
 if(typeof workerId!=="string"||!workerId.trim()||workerId.length>128)throw new TypeError("workerId is invalid.");
 if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>MAX_TIMEOUT_MS)throw new RangeError("timeoutMs must be between 1 and 120 seconds.");
 if(!Number.isInteger(maxConcurrency)||maxConcurrency!==1)throw new RangeError("This phase permits one worker slot only.");
 if(!Number.isInteger(heartbeatIntervalMs)||heartbeatIntervalMs<10||heartbeatIntervalMs>60000||heartbeatIntervalMs>=timeoutMs)throw new RangeError("heartbeatIntervalMs must be from 10ms to less than the worker timeout.");
 let stopped=false;
 const active=new Map();
 async function runOnce() {
  if(!enabled||stopped)return Object.freeze({status:"disabled",handled:false});
  if(active.size>=maxConcurrency)return Object.freeze({status:"at_capacity",handled:false});
  const run=await queueStore.claimNext({workerId});
  if(!run)return Object.freeze({status:"idle",handled:false});
  const controller=new AbortController(),startedAt=clock();
  active.set(run.id,controller);
  let timer,heartbeatTimer,timeout=false,abortKind=null,heartbeatInFlight=false;
  try {
   const work=Promise.resolve().then(()=>handler(Object.freeze({run,signal:controller.signal,heartbeat:()=>queueStore.heartbeat({runId:run.id,workerId})})));
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{timeout=true;controller.abort(new Error("worker_timeout"));reject(new Error("worker_timeout"));},timeoutMs);});
   await Promise.race([work,deadline]);
   if(controller.signal.aborted)throw new Error("worker_cancelled");
   const cancelled=await queueStore.cancellationRequested({runId:run.id,workerId});
   const result=await queueStore.finish({runId:run.id,workerId,success:!cancelled,failureCode:cancelled?"worker_cancelled":"worker_failed"});
   return Object.freeze({status:result?.status??"lease_lost",handled:true,durationMs:Math.max(0,clock()-startedAt)});
  } catch(error) {
   const cancelled=controller.signal.aborted&&!timeout;
   const result=await queueStore.finish({runId:run.id,workerId,success:false,failureCode:timeout?"worker_timeout":cancelled?"worker_cancelled":"worker_failed"});
   return Object.freeze({status:result?.status??"lease_lost",handled:true,durationMs:Math.max(0,clock()-startedAt)});
  } finally {clearTimeout(timer);clearInterval(heartbeatTimer);active.delete(run.id);}
 }
 async function cancel(runId) {const controller=active.get(runId);if(!controller)return false;controller.abort(new Error("worker_cancelled"));return true;}
 async function shutdown() {stopped=true;for(const controller of active.values())controller.abort(new Error("worker_shutdown"));}
 return Object.freeze({runOnce,cancel,shutdown,status:()=>Object.freeze({enabled,stopped,activeCount:active.size,maxConcurrency,heartbeatIntervalMs})});
}
