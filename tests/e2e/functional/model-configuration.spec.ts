import { expect, test } from "@playwright/test";
import { CHAT_PROVIDERS } from "../../../app/lib/chat-models";

const sessionCredentialKey = "knowledge-workbench-provider-credentials-session-v1";
const deviceCredentialKey = "knowledge-workbench-provider-credentials-device-v1";
const fakeApiKey = "test-openrouter-key-not-secret";

test("personal provider setup reads models, tests connectivity, saves selection and drives chat", async ({ page, request }) => {
  const invalid = await request.get("/api/chat/models?providerId=unknown&refresh=1");
  expect(invalid.status()).toBe(400);

  const providers = CHAT_PROVIDERS.map((provider) => ({
    ...provider,
    configured: provider.id === "deepseek",
    catalogReadable: provider.id === "deepseek",
    status: provider.id === "deepseek" ? "ready" : "unconfigured",
    statusText: provider.id === "deepseek" ? "服务端已配置" : "需要服务端密钥",
  }));
  const modelListRequests: { providerId: string; apiKey: string }[] = [];
  await page.route("**/api/chat/models*", async (route) => {
    if (route.request().method() === "POST") {
      const data = route.request().postDataJSON() as { providerId: string; apiKey: string };
      modelListRequests.push(data);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ providerId: "openrouter", source: "user-key", total: 3, models: [{ id: "anthropic/claude-test", name: "Claude Test" }, { id: "openai/gpt-test", name: "GPT Test" }, { id: "google/gemini-test", name: "Gemini Test" }] }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ providers }) });
  });

  const chatRequests: { providerId: string; modelId: string; apiKey?: string; thinking?: unknown }[] = [];
  await page.route("**/api/chat", async (route) => {
    const data = route.request().postDataJSON() as { providerId: string; modelId: string; apiKey?: string; thinking?: unknown };
    chatRequests.push(data);
    await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify({ type: "content", text: "连接正常" }) + "\n" });
  });

  await page.goto("/");
  const knowledgeManager = page.getByLabel("知识图谱管理页面");
  if (await knowledgeManager.isVisible()) await knowledgeManager.getByRole("button", { name: "载入预制示例" }).click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "模型与供应商" }).click();
  await page.getByRole("tab", { name: /个人 API Key/ }).click();
  await page.getByRole("tab", { name: /OpenRouter/ }).click();
  const panel = page.getByRole("region", { name: "OpenRouter 配置" });
  await panel.getByPlaceholder("输入 OpenRouter API Key").fill(fakeApiKey);
  await panel.getByRole("button", { name: "读取模型列表" }).click();
  await expect(panel.getByRole("group", { name: "OpenRouter 个人配置可用模型" })).toContainText("Claude Test");
  await panel.getByRole("checkbox", { name: /Claude Test/ }).check();
  await panel.getByRole("checkbox", { name: /GPT Test/ }).check();
  await panel.getByRole("button", { name: "测试个人配置" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "连通测试通过" })).toBeVisible();
  await expect(page.getByRole("button", { name: "切换模型" })).not.toContainText("Claude Test");
  await panel.getByRole("button", { name: "确认并启用个人配置" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "已保存 OpenRouter" })).toContainText("启用 2 个模型");
  expect(modelListRequests).toEqual([{ providerId: "openrouter", apiKey: fakeApiKey }]);
  expect(chatRequests[0]).toMatchObject({ providerId: "openrouter", modelId: "anthropic/claude-test", apiKey: fakeApiKey });
  expect(chatRequests[0]).not.toHaveProperty("thinking");

  const saved = await page.evaluate((key) => sessionStorage.getItem(key), sessionCredentialKey);
  expect(saved).toContain(fakeApiKey);
  expect(await page.evaluate((key) => localStorage.getItem(key), deviceCredentialKey)).not.toContain(fakeApiKey);
  const workbenchBackup = await page.evaluate(() => localStorage.getItem("knowledge-workbench-data-v1"));
  expect(workbenchBackup).not.toContain(fakeApiKey);

  await page.getByRole("button", { name: "关闭设置" }).click();
  await expect(page.getByRole("button", { name: "切换模型" })).toContainText("Claude Test");
  await page.getByRole("button", { name: "切换模型" }).click();
  const modelMenu = page.locator(".composer-model-popover");
  await expect(modelMenu.getByRole("region", { name: "DeepSeek 模型" })).toBeVisible();
  await expect(modelMenu.getByRole("region", { name: "OpenRouter 模型" })).toBeVisible();
  await modelMenu.getByRole("button", { name: /GPT Test/ }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("个人模型对话测试");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble").last()).toContainText("连接正常");
  expect(chatRequests.at(-1)).toMatchObject({ providerId: "openrouter", modelId: "openai/gpt-test", apiKey: fakeApiKey });
  expect(chatRequests.at(-1)).not.toHaveProperty("thinking");

  await page.reload();
  await page.getByRole("button", { name: /进入工作台/ }).first().click();
  await expect(page.getByRole("button", { name: "切换模型" })).toContainText("GPT Test");
});

test("Bailian administrator catalog stays server-side while personal setup requires its own key", async ({ page, request }) => {
  const configuration = await request.get("/api/chat/models");
  const catalog = await configuration.json() as { providers: { id: string; configured: boolean }[] };
  test.skip(!catalog.providers.find((provider) => provider.id === "bailian")?.configured, "需要本地百炼测试密钥");

  const administratorCatalogResponse = await request.get("/api/chat/models?providerId=bailian&refresh=1");
  expect(administratorCatalogResponse.ok()).toBe(true);
  const administratorCatalog = await administratorCatalogResponse.json() as { models: { id: string }[] };
  expect(administratorCatalog.models.length).toBeGreaterThan(0);
  expect(administratorCatalog.models.length).toBeLessThanOrEqual(5);
  expect(administratorCatalog.models.every((model) => model.id.toLowerCase().startsWith("qwen"))).toBe(true);

  await page.goto("/");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "模型与供应商" }).click();
  await page.getByRole("tab", { name: /个人 API Key/ }).click();
  await page.getByRole("tab", { name: /阿里云百炼/ }).click();
  const panel = page.getByRole("region", { name: "阿里云百炼 配置" });
  await expect(panel.getByPlaceholder("输入 阿里云百炼 API Key")).toBeVisible();
  await expect(panel.getByRole("button", { name: "读取模型列表" })).toBeDisabled();
  await expect(panel).toContainText("仅在填写自己的 API Key 后生效");
});
