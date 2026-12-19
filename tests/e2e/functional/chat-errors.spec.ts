import { expect, test } from "@playwright/test";
import { classifyProviderError } from "../../../app/lib/chat-errors";
import { reserveSharedTestRequest, sharedTestPolicy } from "../../../app/lib/chat-shared-test";

async function openSeededChatWorkspace(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const snapshot = { conversations: [], knowledgeNodes: [], importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments: {}, knowledgeQaMessages: [] };
    localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data: {
      ...snapshot,
      panelWidths: { knowledge: 440, history: 330 },
      knowledgeLibraries: [{ id: "error-test-library", name: "错误测试知识库", description: "自动化测试", createdAt: "2026/9/24", updatedAt: "刚刚", snapshot }],
      activeKnowledgeLibraryId: "error-test-library",
    } }));
  });
  await page.goto("/");
  await page.getByRole("button", { name: /进入工作台/ }).first().click();
}

test("provider failures map to safe and actionable public errors", () => {
  expect(classifyProviderError(401, { message: "invalid key" })).toMatchObject({ code: "AUTH_ERROR", retryable: false });
  expect(classifyProviderError(402, { message: "insufficient_quota" })).toMatchObject({ code: "QUOTA_EXHAUSTED", retryable: false, quotaExhausted: true });
  expect(classifyProviderError(429, { message: "rate limit" })).toMatchObject({ code: "RATE_LIMIT", retryable: true });
  expect(classifyProviderError(400, { message: "maximum context length exceeded" })).toMatchObject({ code: "CONTEXT_TOO_LONG", retryable: false });
  expect(classifyProviderError(400, { message: "content_filter" })).toMatchObject({ code: "CONTENT_FILTERED", retryable: false });
  expect(classifyProviderError(404, { message: "model not found" })).toMatchObject({ code: "MODEL_NOT_AVAILABLE", retryable: false });
  expect(classifyProviderError(503)).toMatchObject({ code: "PROVIDER_UNAVAILABLE", retryable: true });
});

test("shared Bailian test access exposes policy but never credentials", async ({ request }) => {
  const response = await request.get("/api/chat/models");
  expect(response.status()).toBe(200);
  const raw = await response.text();
  expect(raw).not.toMatch(/apiKey|authorization|sk-[a-z0-9]/i);
  const payload = JSON.parse(raw) as { providers: { id: string; models: { id: string }[]; sharedTest?: { enabled: boolean; modelId: string; stopOnQuota: boolean; dailyRequestLimit: number | null; remainingToday: number | null; perClientDailyLimit: number } }[] };
  const bailian = payload.providers.find((provider) => provider.id === "bailian");
  expect(bailian?.models.some((model) => model.id === "qwen3.8-max")).toBe(true);
  if (bailian?.sharedTest?.enabled) {
    expect(bailian.sharedTest).toMatchObject({ modelId: "qwen3.8-max", stopOnQuota: true, dailyRequestLimit: null, remainingToday: null, perClientDailyLimit: 100 });
    expect(bailian.models.map((model) => model.id)).toEqual([bailian.sharedTest.modelId]);
  }
});

test("unlimited global policy still enforces 100 daily requests per device", () => {
  const previous = {
    enabled: process.env.BAILIAN_SHARED_TEST_MODE,
    daily: process.env.BAILIAN_TEST_DAILY_REQUEST_LIMIT,
    client: process.env.BAILIAN_TEST_PER_CLIENT_DAILY_LIMIT,
    concurrency: process.env.BAILIAN_TEST_CONCURRENCY_LIMIT,
  };
  process.env.BAILIAN_SHARED_TEST_MODE = "true";
  process.env.BAILIAN_TEST_DAILY_REQUEST_LIMIT = "unlimited";
  process.env.BAILIAN_TEST_PER_CLIENT_DAILY_LIMIT = "100";
  process.env.BAILIAN_TEST_CONCURRENCY_LIMIT = "2";
  try {
    expect(sharedTestPolicy()).toMatchObject({ dailyRequestLimit: 0, perClientDailyLimit: 100 });
    for (let index = 0; index < 110; index += 1) {
      const reservation = reserveSharedTestRequest(`unlimited-client-${index}`);
      expect(reservation.allowed).toBe(true);
      if (reservation.allowed) reservation.release();
    }
    for (let index = 0; index < 100; index += 1) {
      const reservation = reserveSharedTestRequest("fixed-client-100");
      expect(reservation.allowed).toBe(true);
      if (reservation.allowed) reservation.release();
    }
    const blocked = reserveSharedTestRequest("fixed-client-100");
    expect(blocked).toMatchObject({ allowed: false, code: "SHARED_CLIENT_LIMIT" });
  } finally {
    if (previous.enabled === undefined) delete process.env.BAILIAN_SHARED_TEST_MODE; else process.env.BAILIAN_SHARED_TEST_MODE = previous.enabled;
    if (previous.daily === undefined) delete process.env.BAILIAN_TEST_DAILY_REQUEST_LIMIT; else process.env.BAILIAN_TEST_DAILY_REQUEST_LIMIT = previous.daily;
    if (previous.client === undefined) delete process.env.BAILIAN_TEST_PER_CLIENT_DAILY_LIMIT; else process.env.BAILIAN_TEST_PER_CLIENT_DAILY_LIMIT = previous.client;
    if (previous.concurrency === undefined) delete process.env.BAILIAN_TEST_CONCURRENCY_LIMIT; else process.env.BAILIAN_TEST_CONCURRENCY_LIMIT = previous.concurrency;
  }
});

test("shared Qwen access is clearly presented in model settings", async ({ page, request }) => {
  const catalog = await (await request.get("/api/chat/models")).json() as { providers: { id: string; sharedTest?: { enabled: boolean } }[] };
  test.skip(!catalog.providers.find((provider) => provider.id === "bailian")?.sharedTest?.enabled, "本机未启用共享百炼测试模式");
  await page.goto("/");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "模型与供应商" }).click();
  await page.getByRole("tab", { name: /管理员配置/ }).click();
  const panel = page.getByRole("article", { name: "阿里云百炼 管理员配置" });
  await expect(panel).toContainText("Qwen 3.8 Max");
  await expect(panel).toContainText(/共享管理员服务可用|已设为当前模型/);
  await expect(panel.getByRole("button", { name: /使用管理员配置|正在使用/ })).toBeEnabled();
});

test("quota failures explain the next action and do not offer a futile retry", async ({ page }) => {
  await page.route("**/api/chat", (route) => route.fulfill({
    status: 402,
    contentType: "application/json",
    body: JSON.stringify({ code: "QUOTA_EXHAUSTED", error: "provider-private-message-must-not-render", retryable: false, requestId: "quota-safe-id" }),
  }));
  await openSeededChatWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("测试额度错误");
  await page.getByRole("button", { name: "发送消息" }).click();
  const alert = page.getByRole("alert");
  await expect(alert.getByText("模型额度已用完", { exact: true })).toBeVisible();
  await expect(alert).toContainText("配置个人 API Key");
  await expect(alert).not.toContainText("provider-private-message");
  await expect(alert.getByRole("button", { name: "检查设置" })).toBeVisible();
  await expect(alert.getByRole("button", { name: "重试" })).toHaveCount(0);
});

test("temporary provider failures preserve a clear retry path", async ({ page }) => {
  await page.route("**/api/chat", (route) => route.fulfill({
    status: 504,
    contentType: "application/json",
    body: JSON.stringify({ code: "PROVIDER_TIMEOUT", error: "internal timeout detail", retryable: true, requestId: "timeout-safe-id" }),
  }));
  await openSeededChatWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("测试超时错误");
  await page.getByRole("button", { name: "发送消息" }).click();
  const alert = page.getByRole("alert");
  await expect(alert.getByText("模型响应超时", { exact: true })).toBeVisible();
  await expect(alert).toContainText("问题仍保留");
  await expect(alert).not.toContainText("internal timeout detail");
  await expect(alert.getByRole("button", { name: "重试" })).toBeVisible();
  await expect(alert.getByRole("button", { name: "检查设置" })).toHaveCount(0);
});

test("an interrupted streamed answer is preserved and can continue without repeating its boundary", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/chat", async (route) => {
    calls += 1;
    const request = route.request().postDataJSON() as { messages?: { role?: string; content?: string }[] };
    if (calls === 1) {
      await route.fulfill({
        status: 200,
        contentType: "application/x-ndjson",
        body: [
          JSON.stringify({ type: "content", text: "这是已生成的前半部分，需要保留的边界句" }),
          JSON.stringify({ type: "error", code: "UPSTREAM_STREAM_INCOMPLETE", text: "模型连接在回答完成前中断，已保留当前内容。", retryable: true }),
        ].join("\n") + "\n",
      });
      return;
    }
    expect(request.messages?.at(-2)).toMatchObject({ role: "assistant", content: "这是已生成的前半部分，需要保留的边界句" });
    expect(request.messages?.at(-1)?.content).toContain("从停止的位置直接继续");
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "content", text: "需要保留的边界句，然后完成后半部分。" }) + "\n",
    });
  });

  await openSeededChatWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("测试生成中断");
  await page.getByRole("button", { name: "发送消息" }).click();

  const assistantCard = page.locator(".assistant-response-card").last();
  await expect(assistantCard).toContainText("这是已生成的前半部分，需要保留的边界句");
  await expect(assistantCard).toContainText("网络或模型连接中断 · 已保留当前内容");
  const continueButton = assistantCard.getByRole("button", { name: "从中断处继续生成" });
  await expect(continueButton).toBeVisible();
  await continueButton.click();

  await expect(assistantCard).toContainText("这是已生成的前半部分，需要保留的边界句，然后完成后半部分。");
  await expect(assistantCard.getByText("需要保留的边界句", { exact: true })).toHaveCount(0);
  await expect(assistantCard.locator(".message-status.error")).toHaveCount(0);
  expect(calls).toBe(2);
});
