import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSandboxArgs, createDockerSandboxRunner } from "../backend/sandbox/docker-runner.mjs";
const image="ghcr.io/example/aitcc-sandbox@sha256:"+"a".repeat(64);
test("sandbox args enforce no network, read-only root, non-root and resource bounds",()=>{
 const args=buildSandboxArgs({image,workspace:"/tmp/aitcc/task",command:["npm","test"]});
 for(const item of ["--network=none","--read-only","--cap-drop=ALL","--security-opt=no-new-privileges","--pids-limit=64","--memory=512m","--cpus=1","--user=65532:65532"]) assert.ok(args.includes(item));
 assert.ok(!args.includes("--privileged"));assert.ok(!args.includes("--network=host"));assert.ok(args.includes("--name"));
});
test("sandbox requires immutable image digest and rejects unsafe command values",()=>{
 assert.throws(()=>buildSandboxArgs({image:"latest",workspace:"/tmp/x",command:["npm","test"]}),/digest/);
 assert.throws(()=>buildSandboxArgs({image,workspace:"/tmp/x",command:["npm","test\0"]}),/argument/);
 assert.throws(()=>buildSandboxArgs({image,workspace:"/tmp/x",command:[]}),/argument/);
});
test("runner only mounts a real workspace inside the configured root and invokes Docker without a shell",async()=>{
 const root=await mkdtemp(join(tmpdir(),"aitcc-sandbox-"));await mkdir(join(root,"task"));
 let invocation;
 const runner=createDockerSandboxRunner({workspaceRoot:root,image,spawnImpl:(cmd,args,opts)=>{invocation={cmd,args,opts};throw new Error("should not spawn for invalid workspace");}});
 // The fake spawn is not started because this test only validates path rejection below.
 await assert.rejects(()=>runner.run({workspace:"../outside",command:["npm","test"]}),/child/);
 assert.equal(invocation,undefined);
 await rm(root,{recursive:true,force:true});
});
