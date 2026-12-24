const MAX_RESPONSE_BYTES = 1024 * 1024;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 120_000;

const CONFIG = Object.freeze({
  openai: { endpoint: "https://api.openai.com/v1/responses", format: "responses" },
  anthropic: { endpoint: "https://api.anthropic.com/v1/messages", format: "anthropic" },
  google: { endpoint: "https://generativelanguage.googleapis.com/v1beta/models/", format: "gemini" },
  deepseek: { endpoint: "https://api.deepseek.com/chat/completions", format: "chat" },
  xai: { endpoint: "https://api.x.ai/v1/chat/completions", format: "chat" }
});

function validateInput({ providerId, apiKey, model, prompt }) {
  if (!CONFIG[providerId]) throw new TypeError("Unsupported AI provider.");
  if (typeof apiKey !== "string" || apiKey.trim().length < 8 || apiKey.length > 4096 || /[\s\u0000-\u001f\u007f]/.test(apiKey)) {
    throw new TypeError("A valid provider API key is required.");
  }
  if (typeof model !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(model)) {
    throw new TypeError("Enter a valid model identifier.");
  }
  if (typeof prompt !== "string" || !prompt.trim() || Buffer.byteLength(prompt, "utf8") > 16 * 1024) {
    throw new TypeError("Prompt must contain 1 to 16384 UTF-8 bytes.");
  }
}

async function readBoundedJson(response) {
  const declaredLength = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    if (response.body) await response.body.cancel().catch(() => {});
    throw new Error("The AI provider response exceeded the allowed size.");
  }
  if (!response.body?.getReader) {
    const data = await response.json();
    if (Buffer.byteLength(JSON.stringify(data), "utf8") > MAX_RESPONSE_BYTES) {
      throw new Error("The AI provider response exceeded the allowed size.");
    }
    return data;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      total += item.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("The AI provider response exceeded the allowed size.");
      }
      chunks.push(item.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Error("The AI provider returned an invalid JSON response.");
  }
}

function extractUsage(providerId, data) {
  const raw = providerId === "openai" ? data.usage :
    providerId === "anthropic" ? data.usage :
    providerId === "google" ? data.usageMetadata : data.usage;
  if (!raw || typeof raw !== "object") return null;
  const inputTokens = providerId === "google" ? raw.promptTokenCount : providerId === "openai" ? raw.input_tokens : raw.input_tokens ?? raw.prompt_tokens;
  const outputTokens = providerId === "google" ? raw.candidatesTokenCount : providerId === "openai" ? raw.output_tokens : raw.output_tokens ?? raw.completion_tokens;
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0 ||
      !Number.isSafeInteger(outputTokens) || outputTokens < 0 ||
      !Number.isSafeInteger(inputTokens + outputTokens)) return null;
  // Fail closed to conservative max-cost settlement when provider reports unattributed tokens (e.g., Gemini thinking tokens).
  if (providerId === "google" && raw.totalTokenCount !== undefined) {
    if (!Number.isSafeInteger(raw.totalTokenCount) || raw.totalTokenCount < 0) return null;
    if (raw.totalTokenCount > inputTokens + outputTokens) return null;
  }
  return Object.freeze({ inputTokens, outputTokens, totalTokens: inputTokens + outputTokens });
}

function extractText(providerId, data) {
  if (providerId === "openai") {
    if (typeof data.output_text === "string") return data.output_text;
    return (data.output ?? []).flatMap(item => item.content ?? [])
      .filter(item => item.type === "output_text" && typeof item.text === "string")
      .map(item => item.text).join("\n");
  }
  if (providerId === "anthropic") {
    return (data.content ?? []).filter(item => item.type === "text" && typeof item.text === "string")
      .map(item => item.text).join("\n");
  }
  if (providerId === "google") {
    return (data.candidates?.[0]?.content?.parts ?? [])
      .filter(item => typeof item.text === "string").map(item => item.text).join("\n");
  }
  const content = data.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : "";
}

export async function callAIProvider({ providerId, apiKey, model, prompt, fetchImpl = fetch, timeoutMs = 30_000 }) {
  validateInput({ providerId, apiKey, model, prompt });
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError("Provider timeout must be between 1000 and 120000 milliseconds.");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required.");
  const config = CONFIG[providerId];
  let url = config.endpoint;
  let headers = { accept: "application/json", "content-type": "application/json" };
  let body;

  if (config.format === "responses") {
    headers.authorization = "Bearer " + apiKey;
    body = { model, input: prompt, max_output_tokens: 4096 };
  } else if (config.format === "anthropic") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
    body = { model, max_tokens: 4096, messages: [{ role: "user", content: prompt }] };
  } else if (config.format === "gemini") {
    url += encodeURIComponent(model) + ":generateContent";
    headers["x-goog-api-key"] = apiKey;
    body = { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 4096 } };
  } else {
    headers.authorization = "Bearer " + apiKey;
    body = { model, max_tokens: 4096, messages: [{ role: "user", content: prompt }] };
  }

  const response = await fetchImpl(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    if (response.body) await response.body.cancel().catch(() => {});
    const error = new Error("The selected AI provider request failed. Check the key, model and provider quota.");
    error.statusCode = response.status === 429 ? 429 : 502;
    throw error;
  }
  const data = await readBoundedJson(response);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("The AI provider returned an invalid response.");
  }
  const text = extractText(providerId, data);
  if (!text.trim()) throw new Error("The AI provider returned no text response.");
  return Object.freeze({ providerId, model, text, usage: extractUsage(providerId, data) });
}
