import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { validateTaskRequest } from "./task-validation.mjs";
import { getProviderCatalog } from "./providers/catalog.mjs";

const MAX_BODY_BYTES = 12 * 1024;
const STATIC_ASSETS = new Map([
  ["/", { url: new URL("../index.html", import.meta.url), type: "text/html; charset=utf-8" }],
  ["/index.html", { url: new URL("../index.html", import.meta.url), type: "text/html; charset=utf-8" }],
  ["/app.js", { url: new URL("../app.js", import.meta.url), type: "text/javascript; charset=utf-8" }],
  ["/styles.css", { url: new URL("../styles.css", import.meta.url), type: "text/css; charset=utf-8" }]
]);

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(JSON.stringify(payload));
}

function applySecurityHeaders(response) {
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("x-frame-options", "DENY");
  response.setHeader("referrer-policy", "no-referrer");
  response.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
}

function isSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error("Request body is too large."), { statusCode: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must contain valid JSON."), { statusCode: 400 });
  }
}

export function createServer() {
  return createHttpServer(async (request, response) => {
    applySecurityHeaders(response);

    if (!isSameOrigin(request)) {
      sendJson(response, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }

    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "GET" && STATIC_ASSETS.has(url.pathname)) {
      const asset = STATIC_ASSETS.get(url.pathname);
      try {
        const content = await readFile(asset.url);
        response.writeHead(200, {
          "content-type": asset.type,
          "cache-control": "no-store"
        });
        response.end(content);
      } catch {
        sendJson(response, 500, { error: "Unable to load the application asset." });
      }
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/health") {
      sendJson(response, 200, {
        status: "ok",
        service: "ai-team-control-center",
        executionEnabled: false,
        providersConnected: false
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/providers") {
      sendJson(response, 200, {
        providers: getProviderCatalog(),
        message: "Provider adapters are not connected; no provider API calls can be made."
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/tasks/validate") {
      if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
        sendJson(response, 415, { error: "Content-Type must be application/json." });
        return;
      }
      try {
        const result = validateTaskRequest(await readJson(request));
        if (!result.ok) {
          sendJson(response, 400, { error: result.error });
          return;
        }
        sendJson(response, 200, {
          task: result.value,
          message: "Preflight passed. No AI provider or GitHub operation was started."
        });
      } catch (error) {
        sendJson(response, error.statusCode ?? 400, { error: error.message ?? "Invalid request." });
      }
      return;
    }

    sendJson(response, 404, { error: "Not found." });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number.parseInt(process.env.PORT || "3000", 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  createServer().listen(port, host, () => {
    process.stdout.write(`AI Team Control Center listening on http://${host}:${port}\n`);
  });
}
