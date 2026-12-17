import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../backend/server.mjs";

test("health endpoint reports execution is disabled", async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.executionEnabled, false);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("task endpoint validates but never starts execution", async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repository: "owner/repo", task: "Inspect backend", approved: true })
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.task.execution, "not_started");
  assert.match(body.message, /No AI provider or GitHub operation/);
});

test("rejects cross-origin task requests", async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://attacker.invalid" },
    body: JSON.stringify({ repository: "owner/repo", task: "Inspect", approved: true })
  });
  assert.equal(response.status, 403);
});
