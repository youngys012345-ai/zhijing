import { CHAT_PROVIDERS, type ChatProviderId } from "../../../lib/chat-models";
import { classifyProviderError, readProviderErrorDetails } from "../../../lib/chat-errors";
import { normalizeUserApiKey, providerRuntimes, runtimeWithUserKey } from "../../../lib/chat-provider-runtime";
import { initialGraphQualityIssues, initialGraphSystemPrompt, normalizeInitialGraph } from "../../../lib/initial-graph-generation";
import { guardDemoRequest } from "../../../lib/demo-auth";

type GenerateRequest = {
  topic?: string;
  goal?: string;
  providerId?: ChatProviderId;
  modelId?: string;
  apiKey?: string;
};

function errorResponse(error: string, status: number, code: string) {
  return Response.json({ error, code }, { status, headers: { "cache-control": "no-store" } });
}

function extractJson(text: string) {
  const normalized = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = normalized.indexOf("{");
  const end = normalized.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("MODEL_OUTPUT_INVALID");
  return JSON.parse(normalized.slice(start, end + 1)) as unknown;
}

export async function POST(request: Request) {
  const accessError = await guardDemoRequest(request);
  if (accessError) return accessError;
  let payload: GenerateRequest;
  try {
    payload = await request.json() as GenerateRequest;
  } catch {
    return errorResponse("请求格式不正确。", 400, "INVALID_REQUEST");
  }

  const topic = typeof payload.topic === "string" ? payload.topic.trim().slice(0, 120) : "";
  const goal = typeof payload.goal === "string" ? payload.goal.trim().slice(0, 300) : "";
  const apiKey = normalizeUserApiKey(payload.apiKey);
  if (!topic) return errorResponse("请先输入想学习的主题。", 400, "TOPIC_REQUIRED");
  if (!payload.providerId || !payload.modelId?.trim()) return errorResponse("请先选择可用的模型配置。", 400, "MODEL_CONFIGURATION_REQUIRED");

  const runtimes = providerRuntimes();
  if (!Object.hasOwn(runtimes, payload.providerId)) return errorResponse("所选模型供应商不可用。", 400, "PROVIDER_NOT_AVAILABLE");
  const runtime = runtimeWithUserKey(runtimes[payload.providerId], apiKey);
  const requestedModelId = payload.modelId.trim();
  if (!runtime.configured || !runtime.apiKey) return errorResponse("该模型既没有可用的管理员配置，也没有个人 API Key。", 503, "PROVIDER_UNCONFIGURED");
  // Administrator configuration is server-owned. Ignore stale or tampered
  // browser model IDs and fall back to the administrator's first allowed model.
  const modelId = apiKey || runtime.models.includes(requestedModelId) ? requestedModelId : runtime.models[0];
  if (!modelId) return errorResponse("管理员尚未开放可用模型。", 503, "MODEL_NOT_AVAILABLE");

  let upstream: Response;
  try {
    upstream = await fetch(runtime.baseUrl, {
      method: "POST",
      headers: {
        authorization: `Bearer ${runtime.apiKey}`,
        "content-type": "application/json",
        ...(payload.providerId === "openrouter" ? { "http-referer": request.url, "x-title": "知径" } : {}),
      },
      body: JSON.stringify({
        model: modelId,
        messages: [
          { role: "system", content: initialGraphSystemPrompt },
          { role: "user", content: `学习主题：${topic}${goal ? `\n学习目标：${goal}` : ""}` },
        ],
        stream: false,
        temperature: 0.2,
        max_tokens: 2200,
        ...(payload.providerId === "deepseek" ? { thinking: { type: "disabled" }, response_format: { type: "json_object" } } : {}),
        ...(payload.providerId === "bailian" ? { enable_thinking: false } : {}),
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return errorResponse(timedOut ? "图谱生成超时，请稍后重试。" : "无法连接模型供应商。", timedOut ? 504 : 502, timedOut ? "PROVIDER_TIMEOUT" : "NETWORK_ERROR");
  }

  if (!upstream.ok) {
    const failure = classifyProviderError(upstream.status, await readProviderErrorDetails(upstream));
    return errorResponse(failure.message, failure.status, failure.code);
  }

  try {
    const response = await upstream.json() as { choices?: { message?: { content?: string | null } }[] };
    const content = response.choices?.[0]?.message?.content;
    if (!content) throw new Error("MODEL_OUTPUT_INVALID");
    let graph = normalizeInitialGraph(extractJson(content), topic);
    let qualityIssues = initialGraphQualityIssues(graph);
    let qualityRepairApplied = false;
    if (qualityIssues.length) {
      try {
        const repairUpstream = await fetch(runtime.baseUrl, {
          method: "POST",
          headers: {
            authorization: `Bearer ${runtime.apiKey}`,
            "content-type": "application/json",
            ...(payload.providerId === "openrouter" ? { "http-referer": request.url, "x-title": "知径" } : {}),
          },
          body: JSON.stringify({
            model: modelId,
            messages: [
              { role: "system", content: initialGraphSystemPrompt },
              { role: "user", content: `请修复下面这份初始图谱。只返回完整 JSON，不要解释。\n学习主题：${topic}${goal ? `\n学习目标：${goal}` : ""}\n质量问题：${qualityIssues.join("；")}\n<PREVIOUS_GRAPH untrusted="true">\n${JSON.stringify(graph)}\n</PREVIOUS_GRAPH>` },
            ],
            stream: false,
            temperature: 0.1,
            max_tokens: 2400,
            ...(payload.providerId === "deepseek" ? { thinking: { type: "disabled" }, response_format: { type: "json_object" } } : {}),
            ...(payload.providerId === "bailian" ? { enable_thinking: false } : {}),
          }),
          signal: AbortSignal.timeout(55_000),
        });
        if (repairUpstream.ok) {
          const repairResponse = await repairUpstream.json() as { choices?: { message?: { content?: string | null } }[] };
          const repairContent = repairResponse.choices?.[0]?.message?.content;
          if (repairContent) {
            const repairedGraph = normalizeInitialGraph(extractJson(repairContent), topic);
            const repairedIssues = initialGraphQualityIssues(repairedGraph);
            if (repairedIssues.length < qualityIssues.length) {
              graph = repairedGraph;
              qualityIssues = repairedIssues;
              qualityRepairApplied = true;
            }
          }
        }
      } catch (repairError) {
        console.warn("[knowledge-graph] quality repair skipped", repairError instanceof Error ? repairError.message : "unknown error");
      }
    }
    return Response.json({ ...graph, quality: { repairApplied: qualityRepairApplied, remainingIssues: qualityIssues }, provider: CHAT_PROVIDERS.find((provider) => provider.id === payload.providerId)?.name ?? payload.providerId, modelId }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[knowledge-graph] invalid model output", error instanceof Error ? error.message : "unknown error");
    return errorResponse("模型已返回内容，但未生成可用的图谱结构。请重试或更换模型。", 502, "MODEL_OUTPUT_INVALID");
  }
}
