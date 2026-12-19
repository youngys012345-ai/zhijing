import { DEFAULT_CHAT_MODEL, type ChatProviderId } from "./chat-models.ts";
import { sharedTestPolicy } from "./chat-shared-test.ts";

export type ProviderRuntime = { id: ChatProviderId; apiKey?: string; baseUrl: string; configured: boolean; models: string[] };

export function normalizeUserApiKey(value: unknown) {
  if (typeof value !== "string") return undefined;
  const key = value.trim();
  if (!key || key.length > 1024 || /[\r\n\0]/.test(key)) return undefined;
  return key;
}

export function runtimeWithUserKey(runtime: ProviderRuntime, apiKey: unknown) {
  const userKey = normalizeUserApiKey(apiKey);
  if (!userKey || runtime.id === "ollama") return runtime;
  return { ...runtime, apiKey: userKey, configured: true };
}

const splitModels = (value: string | undefined, fallback: string[]) => {
  const models = value?.split(",").map((item) => item.trim()).filter(Boolean);
  return models?.length ? models : fallback;
};

export function providerRuntimes(): Record<ChatProviderId, ProviderRuntime> {
  const deepSeekDefault = process.env.DEEPSEEK_MODEL?.trim() || DEFAULT_CHAT_MODEL;
  const sharedTest = sharedTestPolicy();
  const bailianDefault = process.env.BAILIAN_MODEL?.trim() || (sharedTest.enabled ? sharedTest.modelId : "qwen-plus");
  // Shared administrator access is intentionally locked to the single model
  // declared by its policy. Personal keys still discover their own catalog via
  // readOnlineModels(), so filtering here cannot restrict a user's BYOK setup.
  const bailianAdministratorModels = sharedTest.enabled
    ? [sharedTest.modelId]
    : splitModels(process.env.BAILIAN_MODELS, [bailianDefault]);
  return {
    deepseek: { id: "deepseek", apiKey: process.env.DEEPSEEK_API_KEY?.trim(), baseUrl: process.env.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com/chat/completions", configured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()), models: splitModels(process.env.DEEPSEEK_MODELS, Array.from(new Set([deepSeekDefault, "deepseek-flash", "deepseek-v4-pro"]))) },
    bailian: { id: "bailian", apiKey: process.env.DASHSCOPE_API_KEY?.trim(), baseUrl: process.env.BAILIAN_BASE_URL?.trim() || "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions", configured: Boolean(process.env.DASHSCOPE_API_KEY?.trim()), models: bailianAdministratorModels },
    openai: { id: "openai", apiKey: process.env.OPENAI_API_KEY?.trim(), baseUrl: process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1/chat/completions", configured: Boolean(process.env.OPENAI_API_KEY?.trim()), models: splitModels(process.env.OPENAI_MODELS, ["gpt-5.6-terra", "gpt-5.6-luna"]) },
    openrouter: { id: "openrouter", apiKey: process.env.OPENROUTER_API_KEY?.trim(), baseUrl: process.env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1/chat/completions", configured: Boolean(process.env.OPENROUTER_API_KEY?.trim() && process.env.OPENROUTER_MODELS?.trim()), models: splitModels(process.env.OPENROUTER_MODELS, []) },
    ollama: { id: "ollama", apiKey: process.env.OLLAMA_API_KEY?.trim(), baseUrl: process.env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434/v1/chat/completions", configured: process.env.OLLAMA_ENABLED?.trim().toLowerCase() === "true" && Boolean(process.env.OLLAMA_MODELS?.trim()), models: splitModels(process.env.OLLAMA_MODELS, []) },
  };
}

export function modelListUrl(runtime: ProviderRuntime) {
  const endpoint = new URL(runtime.baseUrl);
  endpoint.search = "";
  endpoint.hash = "";
  if (runtime.id === "bailian") {
    endpoint.pathname = "/api/v1/models";
    endpoint.searchParams.set("providers", "qwen");
    endpoint.searchParams.set("capabilities", "TG");
    endpoint.searchParams.set("page_no", "1");
    endpoint.searchParams.set("page_size", "5");
    endpoint.searchParams.set("language", "zh-CN");
  }
  else if (runtime.id === "ollama") endpoint.pathname = "/api/tags";
  else endpoint.pathname = endpoint.pathname.replace(/\/chat\/completions\/?$/, "/models");
  if (endpoint.pathname === new URL(runtime.baseUrl).pathname && runtime.id !== "ollama") throw new Error("MODEL_URL_INVALID");
  return endpoint.toString();
}

export function canReadOnlineModels(runtime: ProviderRuntime) {
  return runtime.id === "ollama" ? process.env.OLLAMA_ENABLED?.trim().toLowerCase() === "true" : Boolean(runtime.apiKey);
}

export type OnlineModel = { id: string; name: string };

export async function readOnlineModels(runtime: ProviderRuntime): Promise<{ models: OnlineModel[]; total: number }> {
  const response = await fetch(modelListUrl(runtime), {
    headers: runtime.apiKey ? { authorization: `Bearer ${runtime.apiKey}` } : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error("AUTH_ERROR");
    if (response.status === 408 || response.status === 504) throw new Error("PROVIDER_TIMEOUT");
    if (response.status === 429) throw new Error("RATE_LIMIT");
    throw new Error(`UPSTREAM_${response.status}`);
  }
  const payload = await response.json() as unknown;
  if (!payload || typeof payload !== "object") throw new Error("MODEL_LIST_INVALID");
  const bailianOutput = runtime.id === "bailian" ? (payload as { output?: { models?: unknown; total?: unknown } }).output : undefined;
  const rows = runtime.id === "ollama" ? (payload as { models?: unknown }).models : runtime.id === "bailian" ? bailianOutput?.models : (payload as { data?: unknown }).data;
  if (!Array.isArray(rows)) throw new Error("MODEL_LIST_INVALID");
  const models = rows.flatMap((row): OnlineModel[] => {
    if (!row || typeof row !== "object") return [];
    const entry = row as { id?: unknown; model?: unknown; name?: unknown; provider?: unknown; capabilities?: unknown };
    if (runtime.id === "bailian" && typeof entry.provider === "string" && entry.provider !== "qwen") return [];
    if (runtime.id === "bailian" && Array.isArray(entry.capabilities) && !entry.capabilities.includes("TG")) return [];
    const id = runtime.id === "ollama" || runtime.id === "bailian" ? entry.model ?? entry.name : entry.id;
    if (typeof id !== "string" || !id.trim() || id.length > 180) return [];
    return [{ id, name: typeof entry.name === "string" && entry.name.trim() ? entry.name : id }];
  });
  const visibleModels = models.slice(0, runtime.id === "bailian" ? 5 : 100);
  return { models: visibleModels, total: visibleModels.length };
}
