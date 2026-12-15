const ROLES=Object.freeze(["planner","developer","reviewer"]);
const ALL_ROLES=new Set([...ROLES,"coordinator"]);
export const TEAM_COLLABORATION_LIMITS=Object.freeze({maxFollowUpRounds:1,maxFollowUpCalls:1,maxInitialSpecialistCalls:3,automaticFollowUp:false,automaticProviderSwitch:false});
const fields=["findings","evidence","assumptions","risks","tests"];
function cleanList(value,label){
 if(!Array.isArray(value)||value.length>20)throw new TypeError(label+" must be an array of at most 20 items.");
 return Object.freeze(value.map((item)=>{if(typeof item!=="string"||!item.trim()||item.length>1000)throw new TypeError(label+" contains an invalid item.");return item.trim();}));
}
export function parseStructuredTeamReport(content,role){
 if(!ALL_ROLES.has(role))throw new TypeError("Unknown AI team role.");
 let parsed;
 try{parsed=JSON.parse(content);}catch{return Object.freeze({role,structured:false,findings:Object.freeze([]),evidence:Object.freeze([]),assumptions:Object.freeze([]),risks:Object.freeze(["Report was not valid JSON; human review is required."]),proposedChange:"",tests:Object.freeze([]),conflicts:Object.freeze([])});}
 if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new TypeError("Structured report must be a JSON object.");
 const normalized={role,structured:true};
 for(const field of fields)normalized[field]=cleanList(parsed[field]??[],field);
 if(typeof parsed.proposedChange!=="string"||!parsed.proposedChange.trim()||parsed.proposedChange.length>3000)throw new TypeError("proposedChange must be a non-empty bounded string.");
 normalized.proposedChange=parsed.proposedChange.trim();
 if(!Array.isArray(parsed.conflicts)||parsed.conflicts.length>10)throw new TypeError("conflicts must be an array of at most 10 items.");
 normalized.conflicts=Object.freeze(parsed.conflicts.map(item=>{
  if(!item||!ROLES.includes(item.withRole)||item.withRole===role||typeof item.reason!=="string"||!item.reason.trim()||item.reason.length>1000)throw new TypeError("Conflict declaration is invalid.");
  return Object.freeze({withRole:item.withRole,reason:item.reason.trim()});
 }));
 return Object.freeze(normalized);
}
export function evaluateTeamReports(reports,limits=TEAM_COLLABORATION_LIMITS){
 if(!Array.isArray(reports)||reports.length!==3)throw new TypeError("Exactly three specialist reports are required.");
 const byRole=new Map(reports.map(r=>[r?.role,r]));
 if(ROLES.some(role=>!byRole.has(role))||byRole.size!==3)throw new TypeError("Each specialist role must report exactly once.");
 const scores=reports.map(report=>{
  if(!report.structured)return Object.freeze({role:report.role,score:0,missing:["structured report","evidence","tests"]});
  const checks=[["findings",report.findings.length>0],["evidence",report.evidence.length>0],["assumptions",Array.isArray(report.assumptions)],["risks",Array.isArray(report.risks)],["proposedChange",Boolean(report.proposedChange)],["tests",report.tests.length>0]];
  const score=Math.round(checks.filter(([,ok])=>ok).length/checks.length*100);
  return Object.freeze({role:report.role,score,missing:Object.freeze(checks.filter(([,ok])=>!ok).map(([name])=>name))});
 });
 const conflicts=[];
 for(const report of reports)for(const item of report.conflicts){
  conflicts.push(Object.freeze({fromRole:report.role,withRole:item.withRole,reason:item.reason}));
 }
 const lowEvidence=scores.filter(s=>s.score<70).map(s=>s.role);
 const humanReviewRequired=conflicts.length>0||lowEvidence.length>0||reports.some(r=>!r.structured)||reports.some(r=>r.risks.length>0);
 const followUpTargets=Object.freeze([...new Set([...lowEvidence,...conflicts.flatMap(c=>[c.fromRole,c.withRole])])].filter(r=>ROLES.includes(r)));
 return Object.freeze({scores:Object.freeze(scores),conflicts:Object.freeze(conflicts),lowEvidenceRoles:Object.freeze(lowEvidence),humanReviewRequired,followUpTargets,maxFollowUpRounds:limits.maxFollowUpRounds,maxFollowUpCalls:limits.maxFollowUpCalls,automaticFollowUp:false,automaticProviderSwitch:false,decision:humanReviewRequired?"Human review required before implementation.":"Reports meet the minimum evidence checklist; user approval is still required before implementation."});
}
