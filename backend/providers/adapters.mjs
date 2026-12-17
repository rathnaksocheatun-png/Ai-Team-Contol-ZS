const CONFIG = Object.freeze({
  openai: { endpoint: "https://api.openai.com/v1/responses", format: "responses" },
  anthropic: { endpoint: "https://api.anthropic.com/v1/messages", format: "anthropic" },
  google: { endpoint: "https://generativelanguage.googleapis.com/v1beta/models/", format: "gemini" },
  deepseek: { endpoint: "https://api.deepseek.com/chat/completions", format: "chat" },
  xai: { endpoint: "https://api.x.ai/v1/chat/completions", format: "chat" }
});

function validateInput({ providerId, apiKey, model, prompt }) {
  if (!CONFIG[providerId]) throw new TypeError("Unsupported AI provider.");
  if (typeof apiKey !== "string" || apiKey.trim().length < 8 || apiKey.length > 4096) {
    throw new TypeError("A valid provider API key is required.");
  }
  if (typeof model !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(model)) {
    throw new TypeError("Enter a valid model identifier.");
  }
  if (typeof prompt !== "string" || !prompt.trim() || Buffer.byteLength(prompt, "utf8") > 16 * 1024) {
    throw new TypeError("Prompt must contain 1 to 16384 UTF-8 bytes.");
  }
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
    signal: AbortSignal.timeout(timeoutMs)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("The selected AI provider request failed. Check the key, model and provider quota.");
    error.statusCode = response.status === 429 ? 429 : 502;
    throw error;
  }
  const text = extractText(providerId, data);
  if (!text.trim()) throw new Error("The AI provider returned no text response.");
  return Object.freeze({ providerId, model, text });
}
