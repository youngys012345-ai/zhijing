import { expect, test, type Page, type TestInfo } from "@playwright/test";

const liveEnabled = process.env.RUN_LIVE_AI_TESTS === "1";

async function sendAndWaitForRealAnswer(page: Page, prompt?: string) {
  const input = page.getByRole("textbox", { name: "消息输入框" });
  if (prompt) await input.fill(prompt);
  const assistantRows = page.locator(".message-row.ai");
  const before = await assistantRows.count();
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.getByRole("button", { name: "停止生成" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 120_000 });

  const alert = page.getByRole("alert");
  if (await alert.isVisible().catch(() => false)) {
    const retry = alert.getByRole("button", { name: "重试" });
    if (await retry.isVisible().catch(() => false)) {
      await retry.click();
      await expect(page.getByRole("button", { name: "停止生成" })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 120_000 });
    }
  }

  await expect(assistantRows).toHaveCount(before + 1);
  const answer = (await assistantRows.last().locator(".message-bubble").innerText()).trim();
  expect(answer, "真实模型回答不应为空或停留在错误占位").not.toContain("本次回答未能完成");
  expect(answer.length, "真实模型回答应包含可用于学习的有效正文").toBeGreaterThan(80);
  return answer;
}

async function addChild(page: Page, parent: string, child: string) {
  await page.getByRole("button", { name: `在 ${parent} 下新增知识点` }).click();
  await page.getByRole("textbox", { name: `在 ${parent} 下新增知识点` }).fill(child);
  await page.getByRole("button", { name: "保存新知识点" }).click();
  await expect(page.getByRole("button", { name: child, exact: true })).toBeVisible();
}

test.describe("live chatbot to knowledge graph", () => {
  test.skip(!liveEnabled, "Set RUN_LIVE_AI_TESTS=1 to call configured providers with real prompts.");

  test("builds a new library from real conversations and real graph nodes", async ({ page }, testInfo: TestInfo) => {
    test.setTimeout(360_000);
    await page.goto("/");

    await page.getByRole("button", { name: "切换知识库" }).click();
    const manager = page.locator(".library-manager-panel");
    await manager.getByRole("textbox", { name: "新知识库名称" }).fill("向量数据库真实测试");
    await manager.getByRole("button", { name: "新建并进入" }).click();
    await expect(page.locator(".knowledge-row")).toHaveCount(0);

    await page.getByRole("textbox", { name: "知识图谱学习主题" }).fill("向量数据库");
    await page.getByRole("textbox", { name: "知识图谱学习目标" }).fill("能够完成技术选型，并理解索引结构与检索质量之间的取舍");
    await page.getByRole("button", { name: "创建中心主题并生成首问" }).click();
    const firstPrompt = await page.getByRole("textbox", { name: "消息输入框" }).inputValue();
    await page.getByRole("button", { name: "切换模型" }).click();
    const initialQwen = page.locator(".composer-model-popover").getByRole("button", { name: /Qwen 3\.8 Max/ });
    await expect(initialQwen, "共享测试 Qwen 3.8 Max 应出现在已启用模型列表").toBeVisible();
    await initialQwen.click();
    await expect(page.getByRole("button", { name: "切换模型" })).toContainText("Qwen 3.8 Max");
    const frameworkAnswer = await sendAndWaitForRealAnswer(page);
    const indexAnswer = await sendAndWaitForRealAnswer(page, "现在只展开“向量索引”：比较 HNSW 与 IVF 的核心机制、查询复杂度、内存开销和适用场景，并给出一个实际选型建议。");

    await addChild(page, "向量数据库", "向量索引");
    await addChild(page, "向量数据库", "向量表示");
    await addChild(page, "向量数据库", "相似度度量");
    await addChild(page, "向量索引", "HNSW");
    await addChild(page, "向量索引", "IVF");
    await page.getByRole("button", { name: "关联 向量索引" }).click();
    await expect(page.locator(".tag-chip").filter({ hasText: "向量索引" })).toBeVisible();

    await page.getByRole("button", { name: "新建", exact: true }).click();
    await expect(page.getByRole("button", { name: "切换模型" })).toContainText("Qwen 3.8 Max");
    const qwenAnswer = await sendAndWaitForRealAnswer(page, "用 120 字以内解释：为什么向量数据库需要近似最近邻索引，而不能总是使用精确暴力检索？");

    const primaryConversation = page.locator(".conversation-item").filter({ hasText: "我想系统学习" });
    await primaryConversation.click({ button: "right" });
    await page.getByRole("menu").getByRole("button", { name: "归档对话" }).click();
    await page.locator(".knowledge-name").filter({ hasText: "向量数据库" }).click();
    const documentPanel = page.locator(".knowledge-document-panel");
    await expect(documentPanel).toBeVisible();
    await expect(documentPanel.locator(".archived-source-list details")).toHaveCount(1);
    await expect(documentPanel.locator(".archived-source-list")).toContainText("我想系统学习");
    await page.getByRole("button", { name: "关闭知识文档" }).click();

    await page.getByRole("tab", { name: "图谱" }).click();
    await expect(page.locator(".react-flow__node")).toHaveCount(6);
    await page.locator(".knowledge-sidebar").screenshot({ path: testInfo.outputPath("real-vector-knowledge-graph.png"), animations: "disabled" });

    await page.reload();
    await expect(page.locator(".knowledge-row")).toHaveCount(6);
    const persisted = await page.evaluate(() => {
      const envelope = JSON.parse(localStorage.getItem("knowledge-workbench-data-v1") || "null") as { data?: { knowledgeNodes?: { title: string; depth: number }[]; conversations?: { title: string; archived?: boolean; providerId?: string; modelId?: string; messages: { role: string; text: string }[] }[] } } | null;
      return envelope?.data;
    });
    const report = {
      firstPrompt,
      answers: {
        qwenFramework: frameworkAnswer,
        qwenIndexComparison: indexAnswer,
        bailianQwen: qwenAnswer,
      },
      nodes: persisted?.knowledgeNodes,
      conversations: persisted?.conversations?.map((conversation) => ({
        title: conversation.title,
        archived: Boolean(conversation.archived),
        providerId: conversation.providerId,
        modelId: conversation.modelId,
        messageCount: conversation.messages.length,
      })),
    };
    await testInfo.attach("real-chatbot-graph-report.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });

    expect(persisted?.knowledgeNodes?.map((node) => node.title).sort()).toEqual(["HNSW", "IVF", "向量数据库", "向量索引", "向量表示", "相似度度量"].sort());
    expect(persisted?.conversations?.some((conversation) => conversation.archived && conversation.messages.length === 4)).toBe(true);
    expect(persisted?.conversations?.some((conversation) => conversation.providerId === "bailian" && conversation.modelId === "qwen3.8-max" && conversation.messages.length === 2)).toBe(true);
  });

  test("cancelling a real DeepSeek stream keeps the server alive for the next request", async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    await page.getByRole("button", { name: "新建", exact: true }).click();
    await page.getByRole("textbox", { name: "消息输入框" }).fill("请分十个章节详细解释分布式系统设计，每章至少五百字。");
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.getByRole("button", { name: "停止生成" })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "停止生成" }).click();
    await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible();
    await expect.poll(async () => (await request.get("/api/chat/models")).status(), { timeout: 10_000 }).toBe(200);

    await page.getByRole("textbox", { name: "消息输入框" }).fill("只回答四个字：服务正常");
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".message-row.ai .message-bubble").last()).toContainText("服务正常");
  });
});
