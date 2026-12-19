import { expect, test } from "@playwright/test";

const conversationStorageKey = "knowledge-workbench-data-v1";
const activeStorageKey = "knowledge-workbench-active-conversation-v1";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ storageKey }) => {
    if (localStorage.getItem(storageKey)) return;
    const snapshot = { conversations: [], knowledgeNodes: [], importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments: {}, knowledgeQaMessages: [] };
    localStorage.setItem(storageKey, JSON.stringify({
      version: 2,
      updatedAt: new Date().toISOString(),
      data: {
        ...snapshot,
        panelWidths: { knowledge: 440, history: 330 },
        chatDefaults: { providerId: "deepseek", modelId: "deepseek-flash" },
        knowledgeLibraries: [{ id: "chat-test-library", name: "对话测试知识库", description: "自动化测试", createdAt: "2026/9/24", updatedAt: "刚刚", snapshot }],
        activeKnowledgeLibraryId: "chat-test-library",
      },
    }));
  }, { storageKey: conversationStorageKey });
});

async function openChatWorkspace(page: import("@playwright/test").Page) {
  await page.goto("/");
  await enterCurrentWorkspace(page);
}

async function enterCurrentWorkspace(page: import("@playwright/test").Page) {
  const enter = page.getByRole("button", { name: /进入工作台/ }).first();
  await expect(enter).toBeVisible();
  await enter.click();
}

test("model catalog is server sourced and does not expose provider secrets", async ({ request }) => {
  const response = await request.get("/api/chat/models");
  expect(response.status()).toBe(200);
  const payload = await response.json() as { providers: { id: string; configured: boolean; models: { id: string }[] }[] };
  expect(payload.providers.map((provider) => provider.id)).toEqual(["deepseek", "bailian", "openai", "openrouter", "ollama"]);
  expect(payload.providers.find((provider) => provider.id === "deepseek")?.configured).toBe(true);
  expect(payload.providers.find((provider) => provider.id === "deepseek")?.models.length).toBeGreaterThan(0);
  expect(JSON.stringify(payload)).not.toMatch(/apiKey|sk-[a-z0-9]/i);
});

test("chat API rejects invalid provider, model and message shapes", async ({ request }) => {
  const invalidProvider = await request.post("/api/chat", { data: { providerId: "unknown", modelId: "deepseek-flash", messages: [{ role: "user", content: "你好" }] } });
  expect(invalidProvider.status()).toBe(400);
  expect((await invalidProvider.json()).code).toBe("PROVIDER_NOT_AVAILABLE");

  const invalidModel = await request.post("/api/chat", { data: { providerId: "deepseek", modelId: "not-a-real-model", messages: [{ role: "user", content: "你好" }] } });
  expect(invalidModel.status()).toBe(400);
  expect((await invalidModel.json()).code).toBe("MODEL_NOT_AVAILABLE");

  const emptyProvider = await request.post("/api/chat", { data: { providerId: "", messages: [{ role: "user", content: "你好" }] } });
  expect(emptyProvider.status()).toBe(400);
  expect((await emptyProvider.json()).code).toBe("PROVIDER_NOT_AVAILABLE");

  const invalidMessages = await request.post("/api/chat", { data: { providerId: "deepseek", messages: { role: "user", content: "你好" } } });
  expect(invalidMessages.status()).toBe(400);
  expect((await invalidMessages.json()).code).toBe("INVALID_REQUEST");

  const unavailable = await request.post("/api/chat", { data: { providerId: "openrouter", messages: [{ role: "user", content: "你好" }] } });
  expect(unavailable.status()).toBe(503);
  expect((await unavailable.json()).code).toBe("PROVIDER_UNCONFIGURED");
});

test("multi-turn chat sends prior context and saves the completed answer", async ({ page }) => {
  const requests: { role: string; content: string }[][] = [];
  await page.route("**/api/chat", async (route) => {
    const data = route.request().postDataJSON() as { messages: { role: string; content: string }[] };
    requests.push(data.messages);
    const answer = requests.length === 1 ? "第一轮回答" : "第二轮回答";
    await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify({ type: "content", text: answer }) + "\n" });
  });
  await openChatWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const input = page.getByRole("textbox", { name: "消息输入框" });
  await input.fill("第一轮问题");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "第一轮回答" })).toBeVisible();
  await input.fill("第二轮问题");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "第二轮回答" })).toBeVisible();
  expect(requests[0]).toEqual([{ role: "user", content: "第一轮问题" }]);
  expect(requests[1]).toEqual([
    { role: "user", content: "第一轮问题" },
    { role: "assistant", content: "第一轮回答" },
    { role: "user", content: "第二轮问题" },
  ]);
  await expect(page.locator(".message-row.user")).toHaveCount(2);
  await expect(page.locator(".message-row.ai")).toHaveCount(2);
  await expect(page.locator(".save-state.saved").first()).toBeVisible();
  const activeId = await page.evaluate((key) => localStorage.getItem(key), activeStorageKey);
  const saved = await page.evaluate(({ key, id }) => {
    const envelope = JSON.parse(localStorage.getItem(key) || "null") as { data?: { conversations?: { id: string; messages: { text: string }[] }[] } } | null;
    return envelope?.data?.conversations?.find((conversation) => conversation.id === id)?.messages.map((message) => message.text);
  }, { key: conversationStorageKey, id: activeId });
  expect(saved).toEqual(["第一轮问题", "第一轮回答", "第二轮问题", "第二轮回答"]);
  await page.reload();
  await enterCurrentWorkspace(page);
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "第二轮回答" })).toBeVisible();
});

test("drafts are separate per conversation and survive immediate reload", async ({ page }) => {
  await openChatWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const firstId = await page.evaluate((key) => localStorage.getItem(key), activeStorageKey);
  const input = page.getByRole("textbox", { name: "消息输入框" });
  await input.fill("第一段未发送草稿");
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const secondId = await page.evaluate((key) => localStorage.getItem(key), activeStorageKey);
  expect(secondId).not.toBe(firstId);
  await input.fill("第二段未发送草稿");
  await page.reload();
  await enterCurrentWorkspace(page);
  await expect(input).toHaveValue("第二段未发送草稿");
  await page.evaluate((id) => { if (id !== null) localStorage.setItem("knowledge-workbench-active-conversation-v1", id); }, firstId);
  await page.reload();
  await enterCurrentWorkspace(page);
  await expect(input).toHaveValue("第一段未发送草稿");
});

test("model selection is sent without a synthetic thinking flag and remains per conversation", async ({ page }) => {
  const selections: { providerId: string; modelId: string; thinking?: unknown }[] = [];
  await page.route("**/api/chat", async (route) => {
    const data = route.request().postDataJSON() as { providerId: string; modelId: string; thinking?: unknown };
    selections.push({ providerId: data.providerId, modelId: data.modelId, ...(data.thinking === undefined ? {} : { thinking: data.thinking }) });
    await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify({ type: "content", text: "收到" }) + "\n" });
  });
  await openChatWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const firstId = await page.evaluate((key) => localStorage.getItem(key), activeStorageKey);
  await page.getByRole("button", { name: "切换模型" }).click();
  await page.locator(".composer-model-popover").getByRole("button", { name: /DeepSeek V4 Pro/ }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("第一模型请求");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "收到" })).toBeVisible();

  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("button", { name: "切换模型" }).click();
  await page.locator(".composer-model-popover").getByRole("button", { name: /DeepSeek V4\.1 Flash/ }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("第二模型请求");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "收到" })).toBeVisible();
  expect(selections).toEqual([
    { providerId: "deepseek", modelId: "deepseek-v4-pro" },
    { providerId: "deepseek", modelId: "deepseek-flash" },
  ]);
  await page.evaluate((id) => { if (id !== null) localStorage.setItem("knowledge-workbench-active-conversation-v1", id); }, firstId);
  await page.reload();
  await enterCurrentWorkspace(page);
  await expect(page.getByRole("button", { name: "切换模型" })).toContainText("DeepSeek V4 Pro");
});

test("switching conversation cancels old generation without blocking the next send", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/chat", async (route) => {
    requests += 1;
    if (requests === 1) {
      await new Promise((resolve) => setTimeout(resolve, 1300));
      try { await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify({ type: "content", text: "旧回答不应出现" }) + "\n" }); } catch { /* The old request was cancelled. */ }
    } else {
      await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify({ type: "content", text: "新会话正常回答" }) + "\n" });
    }
  });
  await openChatWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("旧会话问题");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.getByRole("button", { name: "停止生成" })).toBeVisible();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("新会话问题");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "新会话正常回答" })).toBeVisible();
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "旧回答不应出现" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible();
});

test("archive, trash, restore and history search follow persisted state", async ({ page }) => {
  await openChatWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const createdId = await page.evaluate((key) => localStorage.getItem(key), activeStorageKey);
  await page.getByRole("button", { name: /未命名学习会话/ }).first().click({ button: "right" });
  await page.getByRole("menu").getByRole("button", { name: "归档对话" }).click();
  await page.getByRole("button", { name: "归档空间" }).click();
  await expect(page.locator(".archive-conversation-card").filter({ hasText: "未命名学习会话" })).toBeVisible();
  await expect(page.locator(".archive-conversation-card.trashed")).toHaveCount(0);
  await page.locator(".archive-conversation-card").filter({ hasText: "未命名学习会话" }).getByRole("button", { name: "移至回收站" }).click();
  await page.getByRole("tab", { name: /回收站/ }).click();
  await expect(page.locator(".archive-conversation-card.trashed")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "回收站", exact: true }).click();
  await expect(page.locator(".archive-conversation-card.trashed")).toBeVisible();
  const savedState = await page.evaluate(({ key, id }) => {
    const envelope = JSON.parse(localStorage.getItem(key) || "null") as { data: { conversations: { id: string; archived?: boolean; archivedBeforeTrash?: boolean; trashedAt?: string }[] } };
    return envelope.data.conversations.find((conversation) => conversation.id === id);
  }, { key: conversationStorageKey, id: createdId });
  expect(savedState?.archived).toBe(false);
  expect(savedState?.archivedBeforeTrash).toBe(true);
  expect(savedState?.trashedAt).toBeTruthy();
  await page.locator(".archive-conversation-card.trashed").getByRole("button", { name: "恢复" }).click();
  await page.getByRole("tab", { name: /归档/ }).click();
  await expect(page.locator(".archive-conversation-card").filter({ hasText: "未命名学习会话" })).toBeVisible();
  await page.locator(".archive-conversation-card").filter({ hasText: "未命名学习会话" }).getByRole("button", { name: "恢复" }).click();
  await page.getByRole("button", { name: "关闭对话管理" }).click();
  await expect(page.getByRole("button", { name: /未命名学习会话/ }).first()).toBeVisible();
  await page.getByPlaceholder("搜索标题或消息内容").fill("未命名学习会话");
  await expect(page.getByRole("button", { name: /未命名学习会话/ }).first()).toBeVisible();
});
