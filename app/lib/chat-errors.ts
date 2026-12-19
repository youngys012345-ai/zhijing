export type PublicChatError = {
  status: number;
  code: string;
  message: string;
  retryable: boolean;
  quotaExhausted?: boolean;
};

type ProviderErrorDetails = { code?: string; message?: string };

export async function readProviderErrorDetails(response: Response): Promise<ProviderErrorDetails> {
  try {
    const raw = (await response.text()).slice(0, 8_000);
    if (!raw) return {};
    const payload = JSON.parse(raw) as { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } | string };
    const nested = payload.error && typeof payload.error === "object" ? payload.error : undefined;
    return {
      code: [nested?.code, payload.code].find((value): value is string => typeof value === "string")?.slice(0, 120),
      message: [nested?.message, payload.message, typeof payload.error === "string" ? payload.error : undefined].find((value): value is string => typeof value === "string")?.slice(0, 500),
    };
  } catch {
    return {};
  }
}

export function classifyProviderError(status: number, details: ProviderErrorDetails = {}): PublicChatError {
  const signature = `${details.code ?? ""} ${details.message ?? ""}`.toLowerCase();
  const includes = (...terms: string[]) => terms.some((term) => signature.includes(term));

  if (status === 401 || status === 403 || includes("invalid_api_key", "authentication", "unauthorized", "apikey invalid")) {
    return { status: 401, code: "AUTH_ERROR", message: "API Key 无效、已过期或没有该模型的访问权限，请到设置中检查。", retryable: false };
  }
  if (status === 402 || includes("insufficient_quota", "quota exhausted", "quota_exceeded", "free quota", "余额不足", "额度已用完")) {
    return { status: 402, code: "QUOTA_EXHAUSTED", message: "模型账户额度已用完或余额不足。共享测试模式已停止，请配置个人 API Key 后继续。", retryable: false, quotaExhausted: true };
  }
  if (status === 404 || includes("model_not_found", "model not found", "invalid model")) {
    return { status: 400, code: "MODEL_NOT_AVAILABLE", message: "所选模型不存在、已下线或当前账户没有访问权限，请重新选择模型。", retryable: false };
  }
  if (includes("context_length", "maximum context", "too many tokens", "context window", "上下文长度")) {
    return { status: 413, code: "CONTEXT_TOO_LONG", message: "当前对话超过模型上下文限制，请新建会话或缩短问题后重试。", retryable: false };
  }
  if (includes("content_filter", "content policy", "safety", "inappropriate content", "内容审核")) {
    return { status: 400, code: "CONTENT_FILTERED", message: "请求或回答触发了模型供应商的内容安全策略，请调整表述后重试。", retryable: false };
  }
  if (status === 429) {
    return { status: 429, code: "RATE_LIMIT", message: "请求过于频繁，请稍后再试；如果持续出现，请检查账户限流与并发额度。", retryable: true };
  }
  if (status === 408 || status === 504) {
    return { status: 504, code: "PROVIDER_TIMEOUT", message: "模型在规定时间内没有完成响应，请稍后重试。", retryable: true };
  }
  if (status === 400 || status === 413 || status === 422) {
    return { status: 400, code: "UPSTREAM_BAD_REQUEST", message: "模型拒绝了当前请求，可能是参数、消息格式或输入长度不受支持。", retryable: false };
  }
  if (status >= 500) {
    return { status: 502, code: "PROVIDER_UNAVAILABLE", message: "模型供应商暂时不可用，请稍后重试。", retryable: true };
  }
  return { status: 502, code: "PROVIDER_UNAVAILABLE", message: `模型供应商暂时不可用（${status}）。`, retryable: true };
}

export function clientErrorMessage(code: string | undefined, fallback: string) {
  const messages: Record<string, string> = {
    AUTH_ERROR: "模型凭据无效或无权访问所选模型，请到“设置 → 模型与供应商”检查。",
    QUOTA_EXHAUSTED: "模型额度已用完；共享测试已停止，你可以配置个人 API Key 后继续。",
    RATE_LIMIT: "请求过于频繁，请稍等片刻再试。",
    PROVIDER_TIMEOUT: "模型响应超时，请稍后重试；你的问题仍保留在当前对话中。",
    PROVIDER_CONNECT_TIMEOUT: "连接模型超时，请检查网络后重试；你的问题仍保留在当前对话中。",
    PROVIDER_FIRST_TOKEN_TIMEOUT: "模型长时间没有开始输出，请稍后重试或切换模型。",
    PROVIDER_TOTAL_TIMEOUT: "模型生成时间超过安全上限；当前内容已保留，可以从中断处继续。",
    PROVIDER_UNAVAILABLE: "模型供应商暂时不可用，请稍后重试或切换模型。",
    NETWORK_ERROR: "服务器无法连接模型供应商，请检查网络后重试。",
    CLIENT_NETWORK_ERROR: "浏览器与知径服务连接中断，请确认网站仍在运行后重试。",
    CLIENT_NETWORK_INTERRUPTED: "网络连接已中断；当前已生成内容已保留。联网后可以从中断处继续。",
    UPSTREAM_STREAM_ERROR: "模型输出在传输途中断开，请重新生成。",
    UPSTREAM_STREAM_INCOMPLETE: "模型连接在回答完成前中断；当前内容已保留，可以从中断处继续。",
    PROVIDER_STREAM_ERROR: "模型返回了流式错误，请重新生成。",
    OUTPUT_TRUNCATED: "模型回答达到输出上限；已生成的内容已保留，你可以继续追问或重新生成。",
    MODEL_NOT_AVAILABLE: "所选模型当前不可用，请重新选择模型。",
    CONTEXT_TOO_LONG: "当前对话太长，请新建会话或缩短问题后重试。",
    CONTENT_FILTERED: "内容触发供应商安全策略，请调整表述后重试。",
    MODEL_OUTPUT_REPAIR_FAILED: "模型返回的知识结构两次未通过校验，系统已缩小对话范围重试；请稍后再试或切换模型。",
    MODEL_OUTPUT_INVALID: "模型没有返回可解析的知识结构，请重新提炼或切换模型。",
    EVIDENCE_VALIDATION_FAILED: "模型给出的原文引用无法对应所选对话，系统没有写入任何内容；请重新提炼。",
    NO_VERIFIED_EXTRACTION: "模型没有生成可验证的知识结果，系统已自动重试；请稍后再试或切换模型。",
    INVALID_PREVIEW_RESPONSE: "消化服务返回了异常响应，请确认本地服务正常后重试。",
    SHARED_QUOTA_EXHAUSTED: "共享测试额度已用完，已自动停止，请配置个人 API Key。",
    SHARED_DAILY_LIMIT: "共享测试模型今日额度已用完，请明日再试或配置个人 API Key。",
    SHARED_CLIENT_LIMIT: "你今天的共享测试次数已用完，请配置个人 API Key 后继续。",
    SHARED_CONCURRENCY_LIMIT: "共享测试模型正在被使用，请稍后重试。",
  };
  return messages[code ?? ""] ?? fallback;
}
