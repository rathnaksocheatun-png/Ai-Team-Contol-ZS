const PROVIDERS = Object.freeze([
  Object.freeze({ id: "openai", name: "ChatGPT", vendor: "OpenAI", capability: "planning_and_code_review" }),
  Object.freeze({ id: "anthropic", name: "Claude", vendor: "Anthropic", capability: "analysis_and_code_review" }),
  Object.freeze({ id: "google", name: "Gemini", vendor: "Google", capability: "analysis_and_multimodal_design" }),
  Object.freeze({ id: "deepseek", name: "DeepSeek", vendor: "DeepSeek", capability: "reasoning_and_code_review" }),
  Object.freeze({ id: "xai", name: "Grok", vendor: "xAI", capability: "reasoning_and_code_review" })
]);
export function getProviderCatalog() {
  return PROVIDERS.map(({ id, name, vendor, capability }) => ({
    id, name, vendor, capability,
    status: "adapter_pending",
    connected: false,
    executionEnabled: false
  }));
}
