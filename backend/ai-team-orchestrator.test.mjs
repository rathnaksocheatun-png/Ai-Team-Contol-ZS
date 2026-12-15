import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createAITeamOrchestrator,validateTeamAssignments} from "./ai-team-orchestrator.mjs";
import {MASTER_AI_COLLABORATION_PROMPT} from "./ai-team-master-prompt.mjs";
const task={id:"task-1",status:"approved",prompt:"Improve accessibility",plan:"Add labels and keyboard tests",planDigest:createHash("sha256").update("Add labels and keyboard tests").digest("hex")};
const profiles=["openai","anthropic","google","xai"].map((providerId,i)=>({id:"p"+i,providerId,model:"test-model",status:"ready",enabled:true,billingMode:"free_tier"}));
const assignments=["planner","developer","reviewer","coordinator"].map((role,i)=>({role,profileId:"p"+i}));
const signal=()=>new AbortController().signal;
test("requires exactly four unique verified profiles and all named roles",()=>{assert.equal(validateTeamAssignments({task,profiles,assignments}).length,4);assert.throws(()=>validateTeamAssignments({task,profiles,assignments:assignments.slice(0,3)}));assert.throws(()=>validateTeamAssignments({task,profiles,assignments:assignments.map(x=>({...x,profileId:"p0"}))}));assert.throws(()=>validateTeamAssignments({task,profiles:profiles.map((p,i)=>i===2?{...p,status:"error"}:p),assignments}));});
test("rejects unapproved tasks and changed plans before provider calls",()=>{assert.throws(()=>validateTeamAssignments({task:{...task,status:"draft"},profiles,assignments}));assert.throws(()=>validateTeamAssignments({task:{...task,plan:"changed"},profiles,assignments}));});
test("runs three specialist reports then one coordinator synthesis",async()=>{const calls=[];const gateway={async generate(args){calls.push(args);return{providerId:"test",model:"mock",content:JSON.stringify({findings:["Reviewed scope"],evidence:["Local fixture evidence"],assumptions:[],risks:[],proposedChange:"Keep implementation within approved plan",tests:["Add regression coverage"],conflicts:[]})};}};const team=createAITeamOrchestrator({gateway});const result=await team.execute({userId:"user-1",task,taskDescription:"Improve accessibility",profiles,assignments,signal:signal()});assert.equal(calls.length,4);assert.deepEqual(calls.slice(0,3).map(x=>x.profileId).sort(),["p0","p1","p2"]);assert.equal(calls[3].profileId,"p3");assert.equal(result.status,"review_ready");assert.equal(result.reports.length,3);assert.equal(result.executionSideEffects,false);assert.match(calls[3].prompt,/Structured collaboration review/);});
test("forwards Website App Bot UX UI task type and exact role to every selected provider",async()=>{
 const calls=[];
 const team=createAITeamOrchestrator({gateway:{async generate(args){calls.push(args);return{providerId:"test",model:"mock",content:"ok"};}}});
 await team.execute({userId:"user-1",task,taskDescription:"Create a modern responsive website",profiles,assignments,taskType:"website_app_bot",signal:signal()});
 assert.equal(calls.length,4);
 assert.deepEqual(calls.map(x=>x.role),["planner","developer","reviewer","coordinator"]);
 assert.ok(calls.every(x=>x.taskType==="website_app_bot"));
});
test("rejects unsupported task types before calling providers",async()=>{
 let calls=0;
 const team=createAITeamOrchestrator({gateway:{async generate(){calls++;throw Error("must not call");}}});
 await assert.rejects(team.execute({userId:"user-1",task,taskDescription:"Task",profiles,assignments,taskType:"unknown",signal:signal()}),/Unsupported AI team task type/);
 assert.equal(calls,0);
});

test("forwards cancellation signal to all provider calls and rejects pre-cancelled runs",async()=>{const controller=new AbortController();controller.abort();const team=createAITeamOrchestrator({gateway:{async generate(){throw Error("must not call");}}});await assert.rejects(team.execute({userId:"user-1",task,taskDescription:"Improve accessibility",profiles,assignments,signal:controller.signal}),/cancelled/);});
test("aborts remaining team work when a specialist fails",async()=>{let started=0,release;const allStarted=new Promise(resolve=>{release=resolve;});const team=createAITeamOrchestrator({gateway:{async generate({profileId,signal}){started++;if(started===3)release();if(profileId==="p0"){await allStarted;throw Error("mock failure");}await new Promise((resolve,reject)=>{signal.addEventListener("abort",()=>reject(Error("aborted")),{once:true});});return{content:"ok",providerId:"test",model:"mock"};}}});await assert.rejects(team.execute({userId:"user-1",task,taskDescription:"Improve accessibility",profiles,assignments,signal:signal()}));assert.equal(started,3);});
test("rejects duplicate provider profiles and does not expose profile credentials",()=>{const secretProfile={...profiles[0],secretRef:"vault-reference-not-for-output"};const result=validateTeamAssignments({task,profiles:[secretProfile,...profiles.slice(1)],assignments});assert.equal(JSON.stringify(result).includes("vault-reference"),false);});
test("requires four distinct provider vendors, not merely four profile ids",()=>{const sameVendor=profiles.map((p,i)=>({...p,providerId:i===3?"openai":p.providerId}));assert.throws(()=>validateTeamAssignments({task,profiles:sameVendor,assignments}),/different provider/);});

test("injects the master collaboration and defensive security prompt into every specialist brief",async()=>{const calls=[];const team=createAITeamOrchestrator({gateway:{async generate(args){calls.push(args.prompt);return{providerId:"test",model:"mock",content:"ok"};}}});await team.execute({userId:"user-1",task,taskDescription:"Build a website",profiles,assignments,signal:signal()});assert.equal(calls.length,4);for(const p of calls){assert.match(p,/MASTER AI COLLABORATION/);assert.match(p,/Defensive cybersecurity and privacy review/);assert.match(p,/User alone approves merges and deployments/);assert.match(p,/<approved_task>/);assert.match(p,/<approved_plan>/);}});

test("master prompt forbids unauthorized exploitation and claims of perfect security",()=>{assert.match(MASTER_AI_COLLABORATION_PROMPT,/authorized defensive work only/);assert.match(MASTER_AI_COLLABORATION_PROMPT,/Never claim that any system is "unhackable"/);assert.match(MASTER_AI_COLLABORATION_PROMPT,/Never merge, deploy, publish/);});

test("marks malformed specialist output for human review without retrying or switching providers",async()=>{const calls=[];const team=createAITeamOrchestrator({gateway:{async generate(args){calls.push(args);return{providerId:"test",model:"mock",content:"not structured JSON"};}}});const result=await team.execute({userId:"user-1",task,taskDescription:"Build a website",profiles,assignments,signal:signal()});assert.equal(result.status,"human_review_required");assert.equal(result.collaboration.automaticFollowUp,false);assert.equal(result.collaboration.automaticProviderSwitch,false);assert.equal(calls.length,4);});


test("requires one consistent explicit Free or Paid mode across all four roles",()=>{
 const mixed=profiles.map((p,i)=>i===2?{...p,billingMode:"paid"}:p);
 assert.throws(()=>validateTeamAssignments({task,profiles:mixed,assignments}),/same explicitly selected Free or Paid/);
 const mismatched=assignments.map((item,i)=>i===0?{...item,billingMode:"paid"}:item);
 assert.throws(()=>validateTeamAssignments({task,profiles,assignments:mismatched}),/does not match its saved profile/);
});
