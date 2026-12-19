import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { CHAT_PROVIDERS } from "../../../app/lib/chat-models";

test("personal provider configuration and assistant answer card remain clear and compact", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const providers = CHAT_PROVIDERS.map((provider) => ({
    ...provider,
    configured: provider.id === "deepseek" || provider.id === "bailian",
    catalogReadable: provider.id === "deepseek",
    status: provider.id === "deepseek" ? "ready" : "unconfigured",
    statusText: provider.id === "deepseek" ? "服务端已配置" : provider.id === "bailian" ? "共享测试可用 · 用完即停" : "需要服务端密钥",
    ...(provider.id === "bailian" ? { sharedTest: { enabled: true, available: true, modelId: "qwen3.8-max", stopOnQuota: true, dailyRequestLimit: null, perClientDailyLimit: 100, remainingToday: null } } : {}),
  }));
  await page.route("**/api/chat/models*", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ providerId: "openrouter", source: "user-key", total: 3, models: [{ id: "anthropic/claude-test", name: "Claude Test" }, { id: "openai/gpt-test", name: "GPT Test" }, { id: "google/gemini-test", name: "Gemini Test" }] }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ providers }) });
  });
  await page.route("**/api/chat", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: [
        JSON.stringify({ type: "reasoning", text: "先定位概念边界，再给出一个可操作的解释。" }),
        JSON.stringify({ type: "content", text: "分页式 KV Cache 会把连续显存需求拆成固定大小的块，从而减少外部碎片，并让多个请求更灵活地共享缓存空间。" }),
      ].join("\n") + "\n",
    });
  });

  await page.goto("/");
  const manager = page.getByLabel("知识图谱管理页面");
  if (await manager.isVisible()) {
    await manager.getByRole("button", { name: "载入预制示例" }).click();
    await page.getByRole("button", { name: "新建", exact: true }).click();
  }
  expect(await page.locator("body").evaluate((element) => getComputedStyle(element).fontSize)).toBe("15px");
  await expect(page.getByText("深度思考", { exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: "消息输入框" }).fill("解释一下分页式 KV Cache");
  await page.getByRole("button", { name: "发送消息" }).click();
  const answer = page.locator(".message-row.ai").last();
  await expect(answer.locator(".assistant-response-card")).toBeVisible();
  await expect(answer.locator(".message-reasoning summary")).toContainText("已完成推理");
  const answerBox = await answer.boundingBox();
  expect(answerBox).not.toBeNull();
  expect(answerBox!.width).toBeLessThan(760);
  const answerImage = testInfo.outputPath("assistant-answer-card.png");
  await answer.screenshot({ path: answerImage, animations: "disabled" });

  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "模型与供应商" }).click();
  await page.getByRole("tab", { name: /个人 API Key/ }).click();
  await page.getByRole("tab", { name: /OpenRouter/ }).click();
  const providerPanel = page.getByLabel("OpenRouter 配置");
  await providerPanel.getByPlaceholder("输入 OpenRouter API Key").fill("test-key-not-secret");
  await providerPanel.getByRole("button", { name: "读取模型列表" }).click();
  await providerPanel.getByRole("checkbox", { name: /Claude Test/ }).check();
  await providerPanel.getByRole("checkbox", { name: /GPT Test/ }).check();
  await expect(providerPanel.getByRole("button", { name: "确认并启用个人配置" })).toBeEnabled();
  const settings = page.locator(".settings-panel");
  const settingsBox = await settings.boundingBox();
  expect(settingsBox).not.toBeNull();
  expect(settingsBox!.x).toBeGreaterThanOrEqual(0);
  expect(settingsBox!.x + settingsBox!.width).toBeLessThanOrEqual(1440);
  expect(settingsBox!.y + settingsBox!.height).toBeLessThanOrEqual(900);
  await expect(settings.locator("input[type=password]")).toHaveValue("test-key-not-secret");
  const settingsImage = testInfo.outputPath("byok-provider-settings.png");
  await settings.screenshot({ path: settingsImage, animations: "disabled" });
  const saveButton = providerPanel.getByRole("button", { name: "确认并启用个人配置" });
  await saveButton.scrollIntoViewIfNeeded();
  await expect(saveButton).toBeVisible();
  await expect(providerPanel.getByRole("button", { name: "测试个人配置" })).toBeVisible();

  await page.getByRole("tab", { name: /阿里云百炼/ }).click();
  const bailianPanel = page.getByLabel("阿里云百炼 配置");
  await expect(bailianPanel.locator(":scope > header")).toContainText("共享测试可用");
  await expect(bailianPanel.locator(".shared-test-access")).toHaveCount(0);
  const sharedImage = testInfo.outputPath("shared-qwen-test-access.png");
  await bailianPanel.screenshot({ path: sharedImage, animations: "disabled" });

  await page.getByRole("tab", { name: /OpenAI/ }).click();
  const unconfiguredPanel = page.getByLabel("OpenAI 配置");
  const requiredNotice = unconfiguredPanel.getByRole("alert");
  await expect(requiredNotice).toContainText("该供应商需要个人 API Key");
  await expect(requiredNotice).toContainText("读取模型 → 勾选模型 → 确认并启用");
  await expect(unconfiguredPanel.getByText("个人配置", { exact: true })).toBeVisible();
  await expect(unconfiguredPanel.locator(".personal-config-divider.required small")).toHaveText("该供应商必填");
  await unconfiguredPanel.getByPlaceholder("输入 OpenAI API Key").click();
  await expect(unconfiguredPanel.getByPlaceholder("输入 OpenAI API Key")).toBeFocused();
  const requiredImage = testInfo.outputPath("provider-personal-key-required.png");
  await unconfiguredPanel.screenshot({ path: requiredImage, animations: "disabled" });

  const manifestPath = testInfo.outputPath("visual-check.json");
  await writeFile(manifestPath, JSON.stringify({
    images: [answerImage, settingsImage, sharedImage, requiredImage],
    criteria: [
      "回答卡片的推理摘要、正文、模型信息和操作区层级清楚，无遮挡或溢出",
      "设置页能看清供应商、API Key、保存方式、在线模型勾选和底部动作",
      "全局正文为 15px，整体信息密度提高但仍保持可读",
      "页面不出现统一深度思考按钮，对话区只保留模型切换",
      "共享 Qwen 测试入口明确区分于个人 API Key 配置，限额与用完即停状态清晰",
      "没有管理员配置时，界面明确说明个人 API Key 为必填，并给出可执行的下一步",
    ],
  }, null, 2));
  console.log(`VISUAL_CHECK_MANIFEST=${manifestPath}`);
});
