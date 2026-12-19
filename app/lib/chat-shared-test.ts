export type SharedTestPolicy = {
  enabled: boolean;
  modelId: string;
  stopOnQuota: boolean;
  dailyRequestLimit: number;
  perClientDailyLimit: number;
  concurrencyLimit: number;
};

type SharedTestState = {
  day: string;
  total: number;
  active: number;
  perClient: Map<string, number>;
  quotaStopped: boolean;
};

const sharedState: SharedTestState = {
  day: "",
  total: 0,
  active: 0,
  perClient: new Map(),
  quotaStopped: false,
};

const boundedInteger = (value: string | undefined, fallback: number, maximum: number) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
};

const optionalDailyLimit = (value: string | undefined) => {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "0" || normalized === "unlimited" || normalized === "none") return 0;
  return boundedInteger(value, 100, 10_000);
};

export function sharedTestPolicy(): SharedTestPolicy {
  return {
    enabled: process.env.BAILIAN_SHARED_TEST_MODE?.trim().toLowerCase() === "true",
    modelId: process.env.BAILIAN_SHARED_MODEL?.trim() || "qwen3.8-max",
    stopOnQuota: process.env.BAILIAN_STOP_ON_QUOTA?.trim().toLowerCase() !== "false",
    dailyRequestLimit: optionalDailyLimit(process.env.BAILIAN_TEST_DAILY_REQUEST_LIMIT),
    perClientDailyLimit: boundedInteger(process.env.BAILIAN_TEST_PER_CLIENT_DAILY_LIMIT, 100, 1_000),
    concurrencyLimit: boundedInteger(process.env.BAILIAN_TEST_CONCURRENCY_LIMIT, 2, 20),
  };
}

function refreshSharedState() {
  const day = new Date().toISOString().slice(0, 10);
  if (sharedState.day === day) return;
  sharedState.day = day;
  sharedState.total = 0;
  sharedState.active = 0;
  sharedState.perClient.clear();
  sharedState.quotaStopped = false;
}

function normalizedClientId(value: string | null) {
  const candidate = value?.trim();
  return candidate && /^[a-zA-Z0-9_-]{8,96}$/.test(candidate) ? candidate : "anonymous-client";
}

export type SharedTestReservation =
  | { allowed: true; release: () => void }
  | { allowed: false; code: "SHARED_TEST_DISABLED" | "SHARED_QUOTA_EXHAUSTED" | "SHARED_DAILY_LIMIT" | "SHARED_CLIENT_LIMIT" | "SHARED_CONCURRENCY_LIMIT"; status: number; message: string; retryable: boolean };

export function reserveSharedTestRequest(clientHeader: string | null): SharedTestReservation {
  refreshSharedState();
  const policy = sharedTestPolicy();
  if (!policy.enabled) return { allowed: false, code: "SHARED_TEST_DISABLED", status: 503, message: "共享测试模型当前未开放，请改用个人 API Key。", retryable: false };
  if (sharedState.quotaStopped) return { allowed: false, code: "SHARED_QUOTA_EXHAUSTED", status: 402, message: "共享测试额度已用完，已按“用完即停”规则暂停。你仍可在设置中配置个人 API Key。", retryable: false };
  if (policy.dailyRequestLimit > 0 && sharedState.total >= policy.dailyRequestLimit) return { allowed: false, code: "SHARED_DAILY_LIMIT", status: 429, message: "共享测试模型今日请求额度已用完，请明日再试或配置个人 API Key。", retryable: false };
  if (sharedState.active >= policy.concurrencyLimit) return { allowed: false, code: "SHARED_CONCURRENCY_LIMIT", status: 429, message: "共享测试模型正在被使用，请稍后重试。", retryable: true };

  const clientId = normalizedClientId(clientHeader);
  const clientTotal = sharedState.perClient.get(clientId) ?? 0;
  if (clientTotal >= policy.perClientDailyLimit) return { allowed: false, code: "SHARED_CLIENT_LIMIT", status: 429, message: "你今天的共享测试次数已用完，可配置个人 API Key 后继续。", retryable: false };

  sharedState.total += 1;
  sharedState.active += 1;
  sharedState.perClient.set(clientId, clientTotal + 1);
  let released = false;
  return {
    allowed: true,
    release: () => {
      if (released) return;
      released = true;
      sharedState.active = Math.max(0, sharedState.active - 1);
    },
  };
}

export function stopSharedTestOnQuota() {
  refreshSharedState();
  if (sharedTestPolicy().stopOnQuota) sharedState.quotaStopped = true;
}

export function sharedTestStatus() {
  refreshSharedState();
  const policy = sharedTestPolicy();
  return {
    enabled: policy.enabled,
    modelId: policy.modelId,
    stopOnQuota: policy.stopOnQuota,
    dailyRequestLimit: policy.dailyRequestLimit > 0 ? policy.dailyRequestLimit : null,
    perClientDailyLimit: policy.perClientDailyLimit,
    remainingToday: policy.dailyRequestLimit > 0 ? Math.max(0, policy.dailyRequestLimit - sharedState.total) : null,
    available: policy.enabled && !sharedState.quotaStopped && (policy.dailyRequestLimit === 0 || sharedState.total < policy.dailyRequestLimit),
  };
}
