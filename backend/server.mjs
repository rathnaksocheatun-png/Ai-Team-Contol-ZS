import { createServer } from "node:http";

const SECURITY_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cache-Control": "no-store",
};

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(payload));
}

export function createBackendServer() {
  const server = createServer((request, response) => {
    if (request.url === "/health" && request.method === "GET") {
      return sendJson(response, 200, {
        status: "ok",
        service: "ai-team-control-center",
        phase: "backend-security-foundation",
        integrations: "disabled",
      });
    }

    if (request.url === "/health" && request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return sendJson(response, 405, { error: "method_not_allowed" });
    }

    return sendJson(response, 404, { error: "not_found" });
  }, { maxHeaderSize: 8 * 1024 });

  server.headersTimeout = 5_000;
  server.requestTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

export function startBackend() {
  const port = Number.parseInt(process.env.PORT ?? "3000", 10);
  const host = process.env.HOST ?? "127.0.0.1";

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535.");
  }

  const server = createBackendServer();
  server.listen(port, host, () => {
    console.log(`Backend foundation listening on ${host}:${port}`);
    console.log("Only GET /health is enabled; AI and GitHub integrations are disabled.");
  });

  const shutdown = () => server.close(() => process.exit(0));
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return server;
}

if (process.argv[1] && process.argv[1] === new URL(import.meta.url).pathname) {
  startBackend();
}
