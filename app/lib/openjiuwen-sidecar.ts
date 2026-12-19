export type OpenJiuwenDigestMode = "disabled" | "optional" | "required";

export type OpenJiuwenTrace = {
  framework: "openjiuwen";
  frameworkVersion: string;
  workflowId: string;
  durationMs: number;
  events: string[];
};

type ExtractionInput = {
  requestId: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
  timeoutMs: number;
};

type SidecarPayload = {
  requestId?: unknown;
  content?: unknown;
  trace?: Partial<OpenJiuwenTrace>;
  error?: unknown;
  code?: unknown;
};

export function openJiuwenDigestMode(): OpenJiuwenDigestMode {
  const value = process.env.OPENJIUWEN_DIGEST_MODE?.trim().toLowerCase();
  return value === "required" || value === "optional" ? value : "disabled";
}

function configuredSidecarUrl() {
  const raw = process.env.OPENJIUWEN_SIDECAR_URL?.trim();
  if (!raw) throw Object.assign(new Error("openJiuwen sidecar URL is not configured"), { status: 503, code: "OPENJIUWEN_NOT_CONFIGURED" });
  const url = new URL("/v1/extractions", raw);
  if (url.username || url.password) throw Object.assign(new Error("openJiuwen sidecar URL must not contain credentials"), { status: 503, code: "OPENJIUWEN_URL_INVALID" });
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const allowPrivateHttp = process.env.OPENJIUWEN_ALLOW_INSECURE_HTTP?.trim().toLowerCase() === "true";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && (loopback || allowPrivateHttp))) {
    throw Object.assign(new Error("openJiuwen sidecar requires HTTPS outside loopback"), { status: 503, code: "OPENJIUWEN_URL_INVALID" });
  }
  return url;
}

function validTrace(value: SidecarPayload["trace"]): value is OpenJiuwenTrace {
  return value?.framework === "openjiuwen"
    && typeof value.frameworkVersion === "string"
    && typeof value.workflowId === "string"
    && typeof value.durationMs === "number"
    && Array.isArray(value.events)
    && value.events.every((event) => typeof event === "string");
}

export async function requestOpenJiuwenExtraction(
  input: ExtractionInput,
  fetcher: typeof fetch = fetch,
): Promise<{ content: string; trace: OpenJiuwenTrace }> {
  const token = process.env.OPENJIUWEN_SERVICE_TOKEN?.trim();
  if (!token || token.length < 24) throw Object.assign(new Error("openJiuwen service token is not configured"), { status: 503, code: "OPENJIUWEN_NOT_CONFIGURED" });
  const response = await fetcher(configuredSidecarUrl(), {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      requestId: input.requestId,
      model: input.model,
      systemPrompt: input.systemPrompt,
      userPrompt: input.userPrompt,
    }),
    signal: input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(input.timeoutMs)]) : AbortSignal.timeout(input.timeoutMs),
  });
  const payload = await response.json().catch(() => ({})) as SidecarPayload;
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : `openJiuwen sidecar returned HTTP ${response.status}`;
    const code = typeof payload.code === "string" ? payload.code : "OPENJIUWEN_UPSTREAM_ERROR";
    throw Object.assign(new Error(message), { status: response.status, code });
  }
  if (typeof payload.content !== "string" || !payload.content.trim() || !validTrace(payload.trace)) {
    throw Object.assign(new Error("openJiuwen sidecar returned an invalid response"), { status: 502, code: "OPENJIUWEN_RESPONSE_INVALID" });
  }
  return { content: payload.content, trace: payload.trace };
}

