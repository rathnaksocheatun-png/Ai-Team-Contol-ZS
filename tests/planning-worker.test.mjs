import test from "node:test";
import assert from "node:assert/strict";
import { runPlanningWorkerOnce } from "../backend/workers/planning-worker.mjs";
test("worker stores planner output as approval-pending and makes no repository write",async()=>{
 const calls=[]; const queue={
  async claimNext(){return{id:"t1",ownerId:"o1",githubAccountId:"1",repository:"org/repo",description:"Build",leaseToken:"lease"};},
  async savePlan(input){calls.push(["save",input]);return{taskVersion:4};},
  async releaseClaim(input){calls.push(["release",input]);}
 };
 const result=await runPlanningWorkerOnce({queue,planner:async input=>{calls.push(["plan",input]);return{summary:"Plan",steps:["Inspect","Propose"]};}});
 assert.equal(result.status,"awaiting_approval");assert.deepEqual(calls.map(x=>x[0]),["plan","save"]);
});
test("worker releases failed planning claim for bounded retry",async()=>{
 let released;const queue={async claimNext(){return{id:"t2",ownerId:"o2",leaseToken:"lease2"};},async savePlan(){throw Error("unused");},async releaseClaim(input){released=input;return{status:"queued"};}};
 const result=await runPlanningWorkerOnce({queue,planner:async()=>{throw Error("provider unavailable");}});
 assert.equal(result.status,"queued");assert.equal(released.reason,"planner_error");
});
test("worker still releases claim when onError callback throws",async()=>{
 let released;const queue={async claimNext(){return{id:"t3",ownerId:"o3",leaseToken:"lease3"};},async savePlan(){throw Error("unused");},async releaseClaim(input){released=input;return{status:"queued"};}};
 const result=await runPlanningWorkerOnce({queue,planner:async()=>{throw Error("boom");},onError:async()=>{throw Error("logger failed");}});
 assert.equal(result.status,"queued");assert.equal(released.taskId,"t3");
});
