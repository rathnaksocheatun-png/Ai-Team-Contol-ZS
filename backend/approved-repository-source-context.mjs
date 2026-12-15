import { createHash } from "node:crypto";

export const SOURCE_CONTEXT_LIMITS = Object.freeze({
  maxFiles: 12,
  maxFileBytes: 32 * 1024,
  maxTotalBytes: 128 * 1024,
  maxPathLength: 240,
  maxRefLength: 128
});

const ALLOWED_EXTENSIONS = new Set([
  ".md", ".mdx", ".txt", ".json", ".js", ".mjs", ".cjs", ".ts", ".tsx",
  ".jsx", ".css", ".scss", ".html", ".htm", ".xml", ".yml", ".yaml",
  ".toml", ".sql", ".py", ".go", ".rs", ".java", ".kt", ".swift",
  ".php", ".rb", ".vue", ".svelte", ".graphql", ".gql"
]);
const SECRET_PATH = /(^|\/)(?:\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|\.dockerconfigjson|credentials?(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|id_rsa(?:\.[^/]*)?|id_ed25519(?:\.[^/]*)?|authorized_keys|known_hosts|kubeconfig|\.git-credentials|terraform\.tfstate(?:\.backup)?|[^/]+\.(?:pem|key|p12|pfx|keystore|jks|secret))$/i;
const SECRET_DIRECTORY = /^(?:\.git|\.ssh|\.aws|\.azure|\.config|\.terraform|secrets?|credentials?|private|certs?|certificates)$/i;
const SHA = /^[a-f0-9]{40,64}$/i;
const SECRET_CONTENT_PATTERNS = Object.freeze([
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/i,
  /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/i,
  /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|secret)\s*[:=]\s*["'][^"'\r\n]{8,}["']/i
]);
const sha256 = value => createHash("sha256").update(value).digest("hex");

function invalid(message) { throw Object.assign(new TypeError(message), { code: "invalid_source_selection" }); }
function safePath(value) {
  if (typeof value !== "string" || !value || value.length > SOURCE_CONTEXT_LIMITS.maxPathLength ||
      value.startsWith("/") || value.startsWith("\\") || value.includes("\\") ||
      value.split("/").some(part => !part || part === "." || part === ".." || SECRET_DIRECTORY.test(part)) ||
      /^[A-Za-z]:/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) invalid("A selected source path is invalid.");
  if (SECRET_PATH.test(value)) invalid("Secret and credential files cannot be included in source context.");
  const dot = value.lastIndexOf(".");
  const extension = dot >= 0 ? value.slice(dot).toLowerCase() : "";
  if (!ALLOWED_EXTENSIONS.has(extension)) invalid("The selected file type is not allowed for source context.");
  return value;
}

export function validateRepositorySourceSelection(selectedPaths) {
  if (!Array.isArray(selectedPaths) || selectedPaths.length < 1 || selectedPaths.length > SOURCE_CONTEXT_LIMITS.maxFiles) invalid("Select between 1 and 12 source files.");
  const paths = selectedPaths.map(safePath);
  if (new Set(paths).size !== paths.length) invalid("Duplicate source paths are not allowed.");
  return Object.freeze(paths);
}

function textBytes(content) {
  if (typeof content === "string") {
    if (content.includes("\u0000")) invalid("Binary files cannot be included in source context.");
    const bytes = Buffer.from(content, "utf8");
    if (bytes.toString("utf8") !== content) invalid("Source file is not valid UTF-8 text.");
    return bytes;
  }
  if (content instanceof Uint8Array || Buffer.isBuffer(content)) {
    const bytes = Buffer.from(content);
    const decoded = bytes.toString("utf8");
    if (decoded.includes("\u0000") || !Buffer.from(decoded, "utf8").equals(bytes)) invalid("Binary or non-UTF-8 files cannot be included in source context.");
    return bytes;
  }
  invalid("Source file content must be UTF-8 text.");
}

/**
 * Builds a bounded, immutable snapshot from files fetched by a trusted,
 * read-only GitHub installation adapter. This helper performs no network or
 * provider calls and does not persist or log source contents.
 */
export function buildApprovedRepositorySourceContext({
  userId, githubAccountId, repositoryId, repositoryFullName, ref,
  selectedPaths, files, acknowledgedSourceSharing
} = {}) {
  for (const [value, label, max] of [
    [userId, "userId", 128], [githubAccountId, "githubAccountId", 128],
    [repositoryId, "repositoryId", 128], [repositoryFullName, "repositoryFullName", 255]
  ]) if (typeof value !== "string" || !value.trim() || value.length > max) invalid(label + " is invalid.");
  if (typeof ref !== "string" || !SHA.test(ref) || ref.length > SOURCE_CONTEXT_LIMITS.maxRefLength) invalid("Source context must use an immutable commit SHA.");
  if (acknowledgedSourceSharing !== true) invalid("Explicit source-sharing acknowledgement is required.");
  const paths = validateRepositorySourceSelection(selectedPaths);
  if (!Array.isArray(files) || files.length !== paths.length) invalid("Fetched files do not match the selected file list.");
  const byPath = new Map();
  for (const file of files) {
    if (!file || typeof file.path !== "string" || byPath.has(file.path)) invalid("GitHub returned a duplicate or invalid source path.");
    byPath.set(file.path, file);
  }

  let totalBytes = 0;
  const normalized = paths.map(path => {
    const file = byPath.get(path);
    if (!file) invalid("A selected source file is missing.");
    if (file.type !== "file" || file.isSymlink === true || file.isSubmodule === true) invalid("Symlinks, submodules, and non-file Git objects are not allowed.");
    const bytes = textBytes(file.content);
    if (bytes.length < 1 || bytes.length > SOURCE_CONTEXT_LIMITS.maxFileBytes) invalid("A source file exceeds the 32 KiB per-file limit or is empty.");
    totalBytes += bytes.length;
    if (totalBytes > SOURCE_CONTEXT_LIMITS.maxTotalBytes) invalid("Selected source files exceed the 128 KiB total limit.");
    const content = bytes.toString("utf8");
    if (SECRET_CONTENT_PATTERNS.some(pattern => pattern.test(content))) invalid("Potential credentials or secret material cannot be included in source context.");
    return Object.freeze({ path, byteLength: bytes.length, sha256: sha256(bytes), content });
  });

  const digestInput = JSON.stringify({
    userId, githubAccountId, repositoryId, repositoryFullName, ref,
    files: normalized.map(({ path, sha256: fileDigest, byteLength }) => ({ path, sha256: fileDigest, byteLength }))
  });
  const contextDigest = sha256(digestInput);
  return Object.freeze({
    userId, githubAccountId, repositoryId, repositoryFullName, ref,
    contextDigest, totalBytes, files: Object.freeze(normalized)
  });
}
