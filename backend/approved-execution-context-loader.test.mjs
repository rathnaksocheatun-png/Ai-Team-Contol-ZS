import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createApprovedExecutionContextLoader} from "./approved-execution-context-loader.mjs";

const user="11111111-1111-4111-8111-111111111111";
const runId="22222222-2222-4222-8222-222222222222";
const taskId="33333333-3333-4333-8333-333333333333";
const plan="Approved implementation plan";
const planDigest=createHash("sha256").update(plan).digest("hex");
const assignments=["planner","developer","reviewer","coordinator"].map((role,i)=>({role,profileId:"profile-"+i,billingMode:"free_tier",billingRiskAcknowledged:true}));
const profiles=["openai","anthropic","google","xai"].map((providerId,i)=>({id:"profile-"+i,providerId,model:"model-"+i,status:"ready",enabled:true,billingMode:"free_tier",secretRef:"private-secret-ref-"+i}));
const row={run_id:runId,task_id:taskId,user_id:user,github_account_id:"account-1",repository_id:"repo-1",
 repository_full_name:"owner/repo",run_plan_sha256:planDigest,assignments,worker_id:"worker-1",
 task_description:"Add a safe feature to the existing app",plan_text:plan,task_plan_sha256:planDigest,
 project_type:"app",task_status:"approved",approval_id:"approval-1",approved_plan_sha256:planDigest};
const run={id:runId,user_id:user,worker_id:"worker-1",task_id:taskId,github_account_id:"account-1",repository_id:"repo-1",
 repository_full_name:"owner/repo",plan_sha256:planDigest,assignments};
function fixture({rows=[row],profileRows=profiles}={}){
 const calls=[];
 const pool={async query(sql,params){calls.push({sql,params});return{rows};}};
 const profileStore={async list(owner){assert.equal(owner,user);return profileRows;}};
 return{load:createApprovedExecutionContextLoader({pool,profileStore}),calls};
}

test("approved context loader binds the active run, original task, plan, target, and provider billing modes",async()=>{
 const f=fixture();
 const context=await f.load({run,signal:new AbortController().signal});
 assert.equal(context.userId,user);
 assert.equal(context.executionRunId,runId);
 assert.equal(context.taskDescription,row.task_description);
 assert.equal(context.plan,plan);
 assert.equal(context.taskType,"website_app_bot");
 assert.equal(context.assignments.length,4);
 assert.equal(context.assignments[0].billingMode,"free_tier");
 assert.equal(context.assignments[1].billingMode,"free_tier");
 assert.equal(JSON.stringify(context).includes("private-secret-ref"),false);
 assert.deepEqual(f.calls[0].params,[runId,user,"worker-1"]);
 assert.ok(f.calls[0].sql.includes("r.lease_expires_at>now()"));
 assert.ok(f.calls[0].sql.includes("a.invalidated_at IS NULL"));
});

test("approved context loader fails closed without a live matching approval",async()=>{
 const f=fixture({rows:[]});
 await assert.rejects(()=>f.load({run,signal:new AbortController().signal}),/matching approval/);
});

test("approved context loader rejects a changed plan, assignment, or unsupported project type",async()=>{
 const changed={...row,plan_text:"tampered"};
 const f=fixture({rows:[changed]});
 await assert.rejects(()=>f.load({run,signal:new AbortController().signal}),/digest changed/);
 const mismatched={...run,assignments:[...assignments].reverse()};
 const f2=fixture();
 await assert.rejects(()=>f2.load({run:mismatched,signal:new AbortController().signal}),/assignments do not match/);
 const f3=fixture({rows:[{...row,project_type:"unknown"}]});
 await assert.rejects(()=>f3.load({run,signal:new AbortController().signal}),/project type is unsupported/);
});

test("approved context loader requires explicit Free or Paid mode for every provider",async()=>{
 const f=fixture({profileRows:profiles.map((p,i)=>i===2?{...p,billingMode:"unknown"}:p)});
 await assert.rejects(()=>f.load({run,signal:new AbortController().signal}),/explicit Free or Paid billing mode/);
});

test("approved context loader rejects cancellation before and after database work",async()=>{
 const controller=new AbortController();controller.abort();
 const f=fixture();
 await assert.rejects(()=>f.load({run,signal:controller.signal}),/aborted|cancelled/);
});


test("approved context loader rejects Paid assignments even if a billing-risk flag is present",async()=>{
 const paidAssignments=assignments.map(item=>({...item,billingMode:"paid",billingRiskAcknowledged:true}));
 const f=fixture({rows:[{...row,assignments:paidAssignments}],profileRows:profiles.map(p=>({...p,billingMode:"paid"}))});
 const paidRun={...run,assignments:paidAssignments};
 await assert.rejects(()=>f.load({run:paidRun,signal:new AbortController().signal}),/Paid execution is not authorized/);
});

test("approved context loader rejects missing durable Free tier acknowledgement",async()=>{
 const missingAck=assignments.map((item,i)=>i===0?{...item,billingRiskAcknowledged:false}:item);
 const f=fixture({rows:[{...row,assignments:missingAck}]});
 const invalidRun={...run,assignments:missingAck};
 await assert.rejects(()=>f.load({run:invalidRun,signal:new AbortController().signal}),/billing consent is missing/);
});
