import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../backend/server.mjs";

async function withServer(t) {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("serves the dashboard and its same-origin assets", async t => {
  const base = await withServer(t);
  const page = await fetch(base);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  assert.match(html, /AI Team Control Center/);
  const script = await fetch(`${base}/app.js`);
  assert.equal(script.status, 200);
  assert.match(await script.text(), /loadBackendStatus/);
  const style = await fetch(`${base}/styles.css`);
  assert.equal(style.status, 200);
  assert.match(style.headers.get("content-type"), /text\/css/);
});

test("health endpoint reports execution is disabled", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/health`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.executionEnabled, false);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("provider endpoint lists all five planned providers without enabling calls", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/providers`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.providers.map(provider => provider.id), ["openai", "anthropic", "google", "deepseek", "xai"]);
  assert.ok(body.providers.every(provider => provider.connected === false && provider.executionEnabled === false));
  assert.match(body.message, /no provider API calls/);
});

test("task endpoint validates but never starts execution", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ account: "owner", repository: "owner/repo", task: "Inspect backend", approved: true })
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.task.execution, "not_started");
  assert.match(body.message, /No AI provider or GitHub operation/);
});

test("rejects cross-origin task requests", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://attacker.invalid" },
    body: JSON.stringify({ repository: "owner/repo", task: "Inspect", approved: true })
  });
  assert.equal(response.status, 403);
});

test("rejects task requests with a non-JSON content type", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "not-json"
  });
  assert.equal(response.status, 415);
});

test("rejects malformed JSON", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{broken"
  });
  assert.equal(response.status, 400);
});

test("rejects oversized JSON bodies", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repository: "owner/repo", task: "x".repeat(13 * 1024), approved: true })
  });
  assert.equal(response.status, 413);
});
