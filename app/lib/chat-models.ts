export type ChatProviderId = "deepseek" | "bailian" | "openai" | "openrouter" | "ollama";

export type ChatModelDefinition = {
  id: string;
  name: string;
  description: string;
  digestContextWindowTokens?: number;
  inputModalities?: ("text" | "image")[];
  vision?: { maximumImageBytes: number; detailLevels: ("low" | "high" | "auto")[] };
};

export type ChatProviderDefinition = {
  id: ChatProviderId;
  name: string;
  description: string;
  models: ChatModelDefinition[];
};

export type ChatProviderAvailability = ChatProviderDefinition & {
  configured: boolean;
  catalogReadable?: boolean;
  status: "ready" | "unconfigured" | "unreachable";
  statusText: string;
  sharedTest?: {
    enabled: boolean;
    available: boolean;
    modelId: string;
    stopOnQuota: boolean;
    dailyRequestLimit: number | null;
    perClientDailyLimit: number;
    remainingToday: number | null;
  };
};

export const DEFAULT_CHAT_PROVIDER: ChatProviderId = "deepseek";
export const DEFAULT_CHAT_MODEL = "deepseek-flash";

export const CHAT_PROVIDERS: ChatProviderDefinition[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    description: "适合中文问答、学习解释与复杂推理",
    models: [
      { id: "deepseek-flash", name: "DeepSeek V4.1 Flash", description: "快速回答，支持图片理解", digestContextWindowTokens: 65_536, inputModalities: ["text", "image"], vision: { maximumImageBytes: 8 * 1024 * 1024, detailLevels: ["low", "high", "auto"] } },
      { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", description: "适合复杂问题与系统分析", digestContextWindowTokens: 65_536 },
    ],
  },
  {
    id: "bailian",
    name: "阿里云百炼",
    description: "通过百炼调用千问及其他文本生成模型",
    models: [
      { id: "qwen3.8-max", name: "Qwen 3.8 Max", description: "共享测试模型，适合复杂学习与推理", digestContextWindowTokens: 16_384 },
      { id: "qwen-plus", name: "Qwen Plus", description: "适合通用学习、总结与结构化表达", digestContextWindowTokens: 16_384 },
      { id: "qwen3.8-flash", name: "Qwen 3.8 Flash", description: "响应更快，适合高频对话", digestContextWindowTokens: 16_384 },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    description: "适合通用推理、写作和复杂任务",
    models: [
      { id: "gpt-5.6-terra", name: "GPT-5.6 Terra", description: "能力、速度与成本平衡", digestContextWindowTokens: 16_384 },
      { id: "gpt-5.6-luna", name: "GPT-5.6 Luna", description: "响应更快，适合高频轻量任务", digestContextWindowTokens: 16_384 },
    ],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    description: "通过一个兼容接口接入多个模型供应商",
    models: [],
  },
  {
    id: "ollama",
    name: "Ollama",
    description: "在本机或内网运行开源模型",
    models: [],
  },
];

export function findChatProvider(providerId?: string) {
  return CHAT_PROVIDERS.find((provider) => provider.id === providerId) ?? CHAT_PROVIDERS[0];
}

export function findChatModel(providerId?: string, modelId?: string) {
  const provider = findChatProvider(providerId);
  return provider.models.find((model) => model.id === modelId) ?? provider.models[0];
}

const CONSERVATIVE_DIGEST_CONTEXT_FALLBACK: Record<ChatProviderId, number> = {
  deepseek: 8_192,
  bailian: 8_192,
  openai: 8_192,
  openrouter: 8_192,
  ollama: 8_192,
};

export function resolveDigestContextWindowTokens(providerId?: string, modelId?: string, requestedTokens?: number) {
  const provider = CHAT_PROVIDERS.find((item) => item.id === providerId);
  const knownModel = provider?.models.find((item) => item.id === modelId);
  const advertisedUpperHint = knownModel?.digestContextWindowTokens
    ?? (provider ? CONSERVATIVE_DIGEST_CONTEXT_FALLBACK[provider.id] : 8_192);
  // Model catalogs cannot predict the effective request capacity after gateways,
  // schemas and hidden provider overhead. Start conservatively and learn from
  // real success/failure instead of packing up to the advertised window.
  const conservativeEnvelope = Math.min(8_192, advertisedUpperHint);
  if (typeof requestedTokens !== "number" || !Number.isFinite(requestedTokens)) return conservativeEnvelope;
  return Math.max(4_096, Math.min(conservativeEnvelope, Math.floor(requestedTokens)));
}
