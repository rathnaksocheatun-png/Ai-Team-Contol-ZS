import test from "node:test";
import assert from "node:assert/strict";
import {createLogoutHandler} from "./logout-client.mjs";

test("clears approval review synchronously before awaiting sign-out prerequisites",async()=>{
 const events=[];
 let resolveHeaders;
 const handler=createLogoutHandler({
  clearReview:()=>events.push("clear-review"),
  setDisabled:value=>events.push("disabled:"+value),
  getCsrfHeaders:()=>{events.push("get-csrf");return new Promise(resolve=>{resolveHeaders=resolve;});},
  sendLogout:async headers=>{events.push("logout:"+headers.marker);},
  refreshAuthStatus:async()=>{events.push("refresh-auth");},
  onFailure:()=>events.push("failure")
 });
 const pending=handler();
 assert.deepEqual(events,["clear-review","disabled:true","get-csrf"]);
 assert.equal(typeof resolveHeaders,"function");
 resolveHeaders({marker:"csrf"});
 await pending;
 assert.deepEqual(events,["clear-review","disabled:true","get-csrf","logout:csrf","refresh-auth","disabled:false"]);
});

test("keeps approval review cleared and re-enables sign-out when logout fails",async()=>{
 const events=[];
 const handler=createLogoutHandler({
  clearReview:()=>events.push("clear-review"),
  setDisabled:value=>events.push("disabled:"+value),
  getCsrfHeaders:async()=>({}),
  sendLogout:async()=>{throw new Error("network failure");},
  refreshAuthStatus:async()=>events.push("refresh-auth"),
  onFailure:()=>events.push("failure")
 });
 await handler();
 assert.deepEqual(events,["clear-review","disabled:true","failure","disabled:false"]);
});

test("rejects incomplete sign-out wiring",()=>{
 assert.throws(()=>createLogoutHandler({}),/clearReview callback is required/);
});
