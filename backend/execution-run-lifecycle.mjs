const TERMINAL=new Set(["completed","failed","cancelled"]);
const ALLOWED=Object.freeze({
 awaiting_execution_confirmation:new Set(["queued","cancelled"]),
 queued:new Set(["running","cancelled"]),
 running:new Set(["cancelling","completed","failed"]),
 cancelling:new Set(["cancelled"]),
 failed:new Set(["queued"]),
 completed:new Set(),
 cancelled:new Set()
});
const iso=(value,label)=>{const d=new Date(value);if(!Number.isFinite(d.getTime()))throw new TypeError(label+" must be a valid timestamp.");return d.toISOString();};
function validRun(run){if(!run||typeof run!=="object"||!ALLOWED[run.status])throw new TypeError("Execution run state is invalid.");if(!Number.isInteger(run.attemptCount??0)||(run.attemptCount??0)<0)throw new TypeError("Execution attempt count is invalid.");return run;}
export function transitionExecutionRun(run,nextStatus,{now=new Date(),workerId=null,leaseExpiresAt=null,failureCode=null,maxAttempts=2}={}){
 validRun(run);if(!ALLOWED[nextStatus]||!ALLOWED[run.status].has(nextStatus))throw new Error("Execution run transition is not allowed.");
 const at=iso(now,"now"),next={...run,status:nextStatus,updatedAt:at};
 if(nextStatus==="queued"){if(Date.parse(run.expiresAt)<=Date.parse(at))throw new Error("Execution preflight has expired.");if((run.attemptCount??0)>=maxAttempts)throw new Error("Execution retry limit reached.");next.failureCode=null;next.workerId=null;next.leaseExpiresAt=null;next.cancelRequestedAt=null;}
 if(nextStatus==="running"){if(typeof workerId!=="string"||!workerId.trim()||workerId.length>128)throw new TypeError("A valid worker id is required.");const lease=iso(leaseExpiresAt,"leaseExpiresAt");if(Date.parse(lease)<=Date.parse(at)||Date.parse(lease)-Date.parse(at)>120000)throw new Error("Worker lease must be in the next 120 seconds.");if(Date.parse(run.expiresAt)<=Date.parse(at))throw new Error("Execution preflight has expired.");next.workerId=workerId;next.leaseExpiresAt=lease;next.attemptCount=(run.attemptCount??0)+1;next.startedAt=run.startedAt??at;}
 if(nextStatus==="cancelling")next.cancelRequestedAt=at;
 if(nextStatus==="cancelled"){next.cancelledAt=at;next.workerId=null;next.leaseExpiresAt=null;}
 if(nextStatus==="completed"){next.completedAt=at;next.workerId=null;next.leaseExpiresAt=null;}
 if(nextStatus==="failed"){if(typeof failureCode!=="string"||!/^[a-z][a-z0-9_]{0,63}$/.test(failureCode))throw new TypeError("A safe failure code is required.");next.failureCode=failureCode;next.failedAt=at;next.workerId=null;next.leaseExpiresAt=null;}
 return Object.freeze(next);
}
export function requestExecutionCancellation(run,options={}){validRun(run);if(run.status==="queued"||run.status==="awaiting_execution_confirmation")return transitionExecutionRun(run,"cancelled",options);if(run.status==="running")return transitionExecutionRun(run,"cancelling",options);throw new Error("Execution run cannot be cancelled in its current state.");}
export function finalizeExecutionRun(run,{success=false,failureCode=null,...options}={}){validRun(run);if(run.status==="cancelling")return transitionExecutionRun(run,"cancelled",options);if(run.status!=="running")throw new Error("Only a running execution can be finalized.");return success?transitionExecutionRun(run,"completed",options):transitionExecutionRun(run,"failed",{...options,failureCode});}
export function retryExecutionRun(run,options={}){if(run.status!=="failed")throw new Error("Only failed runs can be retried.");return transitionExecutionRun(run,"queued",options);}
export function isTerminalExecutionStatus(status){return TERMINAL.has(status);}
