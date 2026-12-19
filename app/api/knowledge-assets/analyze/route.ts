import { classifyProviderError, readProviderErrorDetails } from "../../../lib/chat-errors.ts";
import { findChatModel, type ChatProviderId } from "../../../lib/chat-models.ts";
import { normalizeUserApiKey, providerRuntimes, runtimeWithUserKey } from "../../../lib/chat-provider-runtime.ts";
import { guardDemoRequest } from "../../../lib/demo-auth.ts";
import { applyVisualRelationVerification, riskyVisualRelationIndices, visualRelationVerificationPrompt } from "../../../lib/visual-relation-verification.ts";
import { parseVisualKnowledgeModelOutput, repairMissingVisualNodeSuggestion, visualKnowledgeSystemPrompt, visualKnowledgeUserPrompt, visualRelationSystemPrompt, type VisualAnalysisStage, type VisualKnowledgeCandidateNode } from "../../../lib/visual-knowledge-analysis.ts";

type RequestPayload = {
  consent?: boolean;
  stage?: VisualAnalysisStage;
  providerId?: ChatProviderId;
  modelId?: string;
  apiKey?: string;
  image?: { name?: string; dataUrl?: string };
  candidateNodes?: VisualKnowledgeCandidateNode[];
};

const errorResponse = (error: string, status: number, code: string, retryable = false) => Response.json({ error, code, retryable }, { status, headers: { "cache-control": "no-store" } });
const imageDataPattern = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/u;

export async function POST(request: Request) {
  const accessError = await guardDemoRequest(request);
  if (accessError) return accessError;
  let payload: RequestPayload;
  try { payload = await request.json() as RequestPayload; }
  catch { return errorResponse("图片分析请求格式不正确。", 400, "INVALID_REQUEST"); }
  if (payload.consent !== true) return errorResponse("请先确认图片会发送给当前模型供应商。", 400, "IMAGE_TRANSFER_CONSENT_REQUIRED");
  const stage: VisualAnalysisStage = payload.stage === "analyze" ? "analyze" : payload.stage === "relate" ? "relate" : "screen";
  const providerId = payload.providerId ?? "deepseek";
  const modelId = payload.modelId?.trim() || "deepseek-flash";
  const imageName = payload.image?.name?.trim().slice(0, 180) || "未命名图片";
  const dataUrl = payload.image?.dataUrl?.trim() || "";
  const match = dataUrl.match(imageDataPattern);
  if (!match) return errorResponse("仅支持 JPEG、PNG 或 WebP 图片。", 400, "IMAGE_FORMAT_UNSUPPORTED");
  const approximateBytes = Math.floor(match[2].length * .75);
  if (approximateBytes <= 0 || approximateBytes > 8 * 1024 * 1024) return errorResponse("图片超过视觉分析的 8 MB 限制。", 413, "IMAGE_TOO_LARGE");

  const candidates = (Array.isArray(payload.candidateNodes) ? payload.candidateNodes : []).flatMap((candidate) => candidate
    && typeof candidate.id === "string" && typeof candidate.title === "string"
    ? [{ id: candidate.id.slice(0, 120), title: candidate.title.slice(0, 120), summary: typeof candidate.summary === "string" ? candidate.summary.slice(0, 600) : undefined }]
    : []).slice(0, 12);
  if (!candidates.length) return errorResponse("没有可用于匹配的知识节点。", 400, "KNOWLEDGE_CANDIDATES_REQUIRED");

  const model = findChatModel(providerId, modelId);
  if (model.id !== modelId || !model.inputModalities?.includes("image")) return errorResponse("所选模型未声明图片理解能力，请切换到支持图片的模型。", 400, "MODEL_VISION_UNAVAILABLE");
  const runtime = runtimeWithUserKey(providerRuntimes()[providerId], payload.apiKey);
  const usesUserKey = Boolean(normalizeUserApiKey(payload.apiKey)) && providerId !== "ollama";
  if (!runtime?.configured || !runtime.apiKey) return errorResponse("当前没有可用的模型配置。", 503, "PROVIDER_UNCONFIGURED");
  if (!usesUserKey && !runtime.models.includes(modelId)) return errorResponse("管理员配置未开放这个视觉模型。", 400, "MODEL_NOT_AVAILABLE");

  const detail = stage === "screen" ? "low" : "high";
  let upstream: Response;
  try {
    upstream = await fetch(runtime.baseUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${runtime.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: modelId,
        messages: [
          { role: "system", content: stage === "relate" ? visualRelationSystemPrompt : visualKnowledgeSystemPrompt },
          { role: "user", content: [{ type: "text", text: visualKnowledgeUserPrompt(stage, imageName, candidates) }, { type: "image_url", image_url: { url: dataUrl, detail } }] },
        ],
        stream: false,
        temperature: 0,
        max_tokens: stage === "screen" ? 700 : stage === "relate" ? 900 : 2_400,
        response_format: { type: "json_object" },
        ...(providerId === "deepseek" ? { thinking: { type: "disabled" } } : {}),
      }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(stage === "screen" ? 45_000 : 90_000)]),
    });
  } catch {
    return errorResponse("无法连接图片理解模型，请稍后重试。", 502, "VISION_NETWORK_ERROR", true);
  }
  if (!upstream.ok) {
    const failure = classifyProviderError(upstream.status, await readProviderErrorDetails(upstream));
    return errorResponse(failure.message, failure.status, failure.code, failure.retryable);
  }
  const response = await upstream.json().catch(() => null) as { choices?: { message?: { content?: unknown } }[] } | null;
  const content = response?.choices?.[0]?.message?.content;
  if (typeof content !== "string") return errorResponse("模型没有返回可读取的图片分析结果。", 502, "VISION_OUTPUT_EMPTY", true);
  try {
    const parsed = parseVisualKnowledgeModelOutput(content, stage, new Set(candidates.map((candidate) => candidate.id)));
    const analysis = stage === "relate" ? parsed : repairMissingVisualNodeSuggestion(parsed, candidates);
    // Keep the experimental reviewer off until both precision and recall pass calibration.
    const risky = stage === "relate" && process.env.VISUAL_RELATION_DIRECTION_REVIEW === "true" ? riskyVisualRelationIndices(analysis.relations) : [];
    if (risky.length) {
      let verdicts: unknown = null;
      try {
        const verification = await fetch(runtime.baseUrl, {
          method: "POST",
          headers: { authorization: `Bearer ${runtime.apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: modelId,
            messages: [
              { role: "system", content: visualRelationVerificationPrompt },
              { role: "user", content: [
                { type: "text", text: JSON.stringify(risky.map((index) => ({ id: index, ...analysis.relations[index] }))) },
                { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
              ] },
            ],
            stream: false, temperature: 0, max_tokens: 900, response_format: { type: "json_object" },
            ...(providerId === "deepseek" ? { thinking: { type: "disabled" } } : {}),
          }),
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]),
        });
        if (verification.ok) {
          const body = await verification.json() as { choices?: { message?: { content?: string } }[] };
          verdicts = JSON.parse(body.choices?.[0]?.message?.content ?? "null");
        }
      } catch { /* Unverified risky relations stay excluded; other image content remains usable. */ }
      analysis.relations = applyVisualRelationVerification(analysis.relations, risky, verdicts);
      analysis.warnings.push(verdicts ? `已复核 ${risky.length} 条可能含回流或环路的关系方向。` : "部分关系方向未能完成复核，已暂不提供这些关系建议。");
    }
    return Response.json({ analysis, providerId, modelId }, { headers: { "cache-control": "no-store" } });
  } catch {
    return errorResponse("图片分析结果格式不完整，请重试。", 502, "VISION_OUTPUT_INVALID", true);
  }
}
