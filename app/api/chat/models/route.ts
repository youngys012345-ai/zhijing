import { CHAT_PROVIDERS, DEFAULT_CHAT_PROVIDER, type ChatProviderId } from "../../../lib/chat-models";
import { canReadOnlineModels, providerRuntimes, readOnlineModels, runtimeWithUserKey } from "../../../lib/chat-provider-runtime";
import { sharedTestStatus } from "../../../lib/chat-shared-test";
import { guardDemoRequest } from "../../../lib/demo-auth";

async function onlineCatalog(providerId: unknown, apiKey?: unknown) {
  const runtimes = providerRuntimes();
  if (typeof providerId !== "string" || !Object.hasOwn(runtimes, providerId)) return Response.json({ error: "未知模型供应商。", code: "PROVIDER_NOT_AVAILABLE" }, { status: 400 });
  const runtime = runtimeWithUserKey(runtimes[providerId as ChatProviderId], apiKey);
  if (!canReadOnlineModels(runtime)) return Response.json({ error: "请先填写该供应商的 API Key，或启用本地服务。", code: "PROVIDER_UNCONFIGURED" }, { status: 503 });
  try {
    const catalog = await readOnlineModels(runtime);
    return Response.json({ providerId, source: apiKey ? "user-key" : "server", checkedAt: new Date().toISOString(), ...catalog }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const rawCode = error instanceof Error ? error.message : "MODEL_LIST_UNAVAILABLE";
    const code = error instanceof Error && error.name === "TimeoutError" ? "PROVIDER_TIMEOUT" : rawCode;
    const response = code === "AUTH_ERROR"
      ? { status: 401, code, error: "供应商拒绝了 API Key，请检查密钥与权限。" }
      : code === "RATE_LIMIT"
        ? { status: 429, code, error: "模型目录请求过于频繁，请稍后再试。" }
        : code === "PROVIDER_TIMEOUT"
          ? { status: 504, code, error: "读取模型列表超时，请稍后重试。" }
          : code === "MODEL_LIST_INVALID"
            ? { status: 502, code, error: "供应商返回的模型列表格式不正确。" }
            : { status: 502, code: "MODEL_LIST_UNAVAILABLE", error: "暂时无法读取在线模型列表，请检查网络或接口配置。" };
    return Response.json({ error: response.error, code: response.code }, { status: response.status, headers: { "cache-control": "no-store" } });
  }
}

export async function GET(request: Request) {
  const accessError = await guardDemoRequest(request);
  if (accessError) return accessError;
  const runtimes = providerRuntimes();
  const search = new URL(request.url).searchParams;
  if (search.get("refresh") === "1") {
    return onlineCatalog(search.get("providerId"));
  }

  const providers = CHAT_PROVIDERS.map((provider) => {
    const runtime = runtimes[provider.id];
    const modelDefinitions = runtime.models.map((modelId) => provider.models.find((model) => model.id === modelId) ?? { id: modelId, name: modelId, description: "由管理员配置的模型" });
    const catalogReadable = canReadOnlineModels(runtime);
    const sharedTest = provider.id === "bailian" ? sharedTestStatus() : undefined;
    const statusText = sharedTest?.enabled
      ? sharedTest.available ? "共享测试可用 · 用完即停" : "共享测试已暂停"
      : runtime.configured ? "服务端已配置"
      : provider.id === "openrouter" ? catalogReadable ? "密钥已配置，待设置模型白名单" : "需要密钥与模型白名单"
      : provider.id === "ollama" ? catalogReadable ? "本地服务已启用，待设置模型白名单" : "需要启用并配置本地模型"
      : "需要服务端密钥";
    return { ...provider, models: modelDefinitions, configured: runtime.configured, catalogReadable, status: runtime.configured ? "ready" : "unconfigured", statusText, ...(sharedTest ? { sharedTest } : {}) };
  });

  return Response.json({ defaultProviderId: DEFAULT_CHAT_PROVIDER, defaultModelId: runtimes.deepseek.models[0], providers }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const accessError = await guardDemoRequest(request);
  if (accessError) return accessError;
  let payload: { providerId?: unknown; apiKey?: unknown };
  try {
    payload = await request.json() as { providerId?: unknown; apiKey?: unknown };
  } catch {
    return Response.json({ error: "配置格式不正确。", code: "INVALID_REQUEST" }, { status: 400 });
  }
  return onlineCatalog(payload.providerId, payload.apiKey);
}
