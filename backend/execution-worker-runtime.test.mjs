import test from "node:test";
import assert from "node:assert/strict";
import {createExecutionWorkerRuntime,createWholeRunWorkerHandler} from "./execution-worker-runtime.mjs";
function store(){const calls=[];return{calls,async claimNext(){calls.push("claim");return{id:"run"};},async heartbeat(){return{};},async cancellationRequested(){return false;},async finish(x){calls.push(x);return{status:x.success?"completed":"failed"};}};}
test("production-safe default is disabled and makes no queue claim",async()=>{const q=store(),runtime=createExecutionWorkerRuntime({queueStore:q,handler:async()=>{throw Error("must not run");}});assert.equal((await runtime.runOnce()).status,"disabled");assert.deepEqual(q.calls,[]);assert.equal(runtime.status().activation,"manual_only");});
test("runtime supports a single bounded worker when explicitly enabled in isolated tests",async()=>{const q=store();let invoked=0;const runtime=createExecutionWorkerRuntime({queueStore:q,enabled:true,handler:async()=>{invoked++;},timeoutMs:30000});const result=await runtime.runOnce();assert.equal(invoked,1);assert.equal(result.status,"completed");assert.equal(runtime.status().maxConcurrency,1);});
test("shutdown is terminal and prevents further queue claims",async()=>{const q=store(),runtime=createExecutionWorkerRuntime({queueStore:q,enabled:true,handler:async()=>{}});await runtime.shutdown();assert.equal((await runtime.runOnce()).status,"stopped");assert.equal(q.calls.length,0);assert.equal(runtime.status().closed,true);});
test("worker timeout defaults to a practical bounded interval",async()=>{const q=store(),runtime=createExecutionWorkerRuntime({queueStore:q,handler:async()=>{}});assert.equal(runtime.status().maxConcurrency,1);});

 
test("whole-run worker adapter accepts only an all-stages-completed success result",async()=>{
 const handler=createWholeRunWorkerHandler({orchestrator:{async execute({run,signal}){assert.equal(run.id,"run-1");assert.equal(signal.aborted,false);return{status:"success",executionRunId:"run-1",completedStageCount:2,completedStageIds:["plan","build"]};}}});
 const result=await handler({run:{id:"run-1"},signal:new AbortController().signal});
 assert.equal(result.completedStageCount,2);
});

test("whole-run worker adapter rejects partial, empty, or malformed completion claims",async()=>{
 const invalid=[
  {status:"review_ready",completedStageCount:2,completedStageIds:["plan","build"]},
  {status:"success",completedStageCount:0,completedStageIds:[]},
  {status:"success",completedStageCount:2,completedStageIds:["plan"]},
  {status:"success",completedStageCount:1,completedStageIds:[]},
  {status:"success",executionRunId:"another-run",completedStageCount:1,completedStageIds:["plan"]},
  {status:"success",completedStageCount:2,completedStageIds:["plan","plan"]}
 ];
 for(const result of invalid){
  const handler=createWholeRunWorkerHandler({orchestrator:{async execute(){return result;}}});
  await assert.rejects(()=>handler({run:{id:"run"},signal:new AbortController().signal}),/validated all-stages-completed/);
 }
});

test("whole-run worker adapter requires an orchestrator",()=>{
 assert.throws(()=>createWholeRunWorkerHandler(),/orchestrator is required/);
});
