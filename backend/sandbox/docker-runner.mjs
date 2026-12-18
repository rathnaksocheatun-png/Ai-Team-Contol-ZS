import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";

const IMAGE_DIGEST = /^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/i;
const MAX_OUTPUT_BYTES = 1_048_576;

function validateCommand(command) {
  if (!Array.isArray(command) || command.length < 1 || command.length > 64 ||
      command.some(part => typeof part !== "string" || part.length < 1 || part.length > 4096 || part.includes("\0"))) {
    throw new TypeError("Sandbox command must be a bounded argument array.");
  }
}
function inside(root, target) {
  const rel = relative(root, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(".." + sep);
}
export function buildSandboxArgs({ image, workspace, command, containerName = "aitcc-sandbox-test" }) {
  if (typeof image !== "string" || !IMAGE_DIGEST.test(image)) throw new TypeError("Sandbox image must be pinned by an immutable sha256 digest.");
  if (typeof workspace !== "string" || !workspace.startsWith("/") || workspace.includes(",") || workspace.includes("\n")) {
    throw new TypeError("Sandbox workspace must be an absolute path without mount delimiters.");
  }
  validateCommand(command);
  if (typeof containerName !== "string" || !/^aitcc-[a-f0-9-]{36}$|^aitcc-sandbox-test$/.test(containerName)) throw new TypeError("A unique sandbox container name is required.");
  return [
    "run", "--rm", "--name", containerName, "--pull=never", "--network=none", "--read-only",
    "--cap-drop=ALL", "--security-opt=no-new-privileges",
    "--pids-limit=64", "--memory=512m", "--cpus=1",
    "--user=65532:65532", "--ipc=private",
    "--ulimit=nofile=1024:1024",
    "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m",
    "--tmpfs", "/workspace-output:rw,noexec,nosuid,nodev,size=128m",
    "--mount", "type=bind,src=" + workspace + ",dst=/workspace,readonly",
    "--workdir", "/workspace",
    "--env", "PATH=/usr/local/bin:/usr/bin:/bin",
    "--env", "HOME=/tmp",
    "--env", "TMPDIR=/tmp",
    image, ...command
  ];
}

export function createDockerSandboxRunner({ workspaceRoot, image, spawnImpl = spawn, timeoutMs = 120_000, maxOutputBytes = MAX_OUTPUT_BYTES }) {
  if (typeof workspaceRoot !== "string" || !workspaceRoot) throw new TypeError("A dedicated workspace root is required.");
  if (typeof image !== "string" || !IMAGE_DIGEST.test(image)) throw new TypeError("A digest-pinned sandbox image is required.");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 15 * 60_000) throw new TypeError("Sandbox timeout must be between 1 second and 15 minutes.");
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1024 || maxOutputBytes > MAX_OUTPUT_BYTES) throw new TypeError("Sandbox output limit must be between 1 KiB and 1 MiB.");
  if (typeof spawnImpl !== "function") throw new TypeError("A process spawn adapter is required.");

  return Object.freeze({
    async run({ workspace, command }) {
      validateCommand(command);
      const root = await realpath(workspaceRoot);
      const candidate = resolve(root, workspace);
      if (!inside(root, candidate)) throw new Error("Workspace must be a child of the dedicated sandbox root.");
      const actualWorkspace = await realpath(candidate);
      if (!inside(root, actualWorkspace)) throw new Error("Workspace must resolve inside the dedicated sandbox root.");
      const containerName = "aitcc-" + randomUUID();
      const args = buildSandboxArgs({ image, workspace: actualWorkspace, command, containerName });
      return new Promise((resolveResult, reject) => {
        const child = spawnImpl("docker", args, { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = Buffer.alloc(0), stderr = Buffer.alloc(0), settled = false, exceeded = false;
        const append = (current, chunk) => {
          const remaining = maxOutputBytes - current.length;
          if (chunk.length > remaining) { exceeded = true; cleanupContainer(); child.kill("SIGKILL"); return current; }
          return Buffer.concat([current, chunk]);
        };
        const cleanupContainer = () => {
          try {
            const cleanup = spawnImpl("docker", ["rm", "-f", containerName], { shell: false, windowsHide: true, stdio: "ignore" });
            cleanup.once("error", () => {});
          } catch {}
        };
        const timer = setTimeout(() => { cleanupContainer(); child.kill("SIGKILL"); finish(new Error("Sandbox execution timed out.")); }, timeoutMs);
        const finish = (error, result) => {
          if (settled) return;
          settled = true; clearTimeout(timer);
          if (error) reject(error); else resolveResult(result);
        };
        child.stdout?.on("data", chunk => { stdout = append(stdout, chunk); });
        child.stderr?.on("data", chunk => { stderr = append(stderr, chunk); });
        child.once("error", () => finish(new Error("Unable to start the isolated sandbox runtime.")));
        child.once("close", (code, signal) => {
          if (exceeded) return finish(new Error("Sandbox output exceeded the configured limit."));
          if (code !== 0) return finish(new Error("Sandbox process failed (exit " + String(code) + ", signal " + String(signal) + ")."));
          finish(null, Object.freeze({ exitCode: code, stdout: stdout.toString("utf8"), stderr: stderr.toString("utf8") }));
        });
      });
    }
  });
}
