import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

const generatedProductGraph = {
  title: "产品设计学习地图",
  description: "产品设计基础学习路径",
  provider: "DeepSeek",
  modelId: "deepseek-flash",
  nodes: [
    { id: "product", title: "产品设计", parentId: null, description: "产品设计的中心主题。", keyPoints: ["理解用户价值"] },
    { id: "research", title: "用户研究", parentId: "product", description: "通过研究理解用户需求。", keyPoints: ["访谈", "观察"] },
  ],
};

const createGeneratedLibrary = async (page: import("@playwright/test").Page, topic: string) => {
  const manager = page.getByLabel("知识图谱管理页面");
  const create = manager.getByRole("button", { name: /新建.*知识图谱/ }).first();
  await create.click();
  await manager.getByLabel("知识图谱主题").fill(topic);
  await manager.getByRole("button", { name: "生成并进入知识图谱" }).click();
  await expect(manager).toBeHidden();
};

test("knowledge libraries create isolated graph and conversation spaces", async ({ page }) => {
  await page.route("**/api/knowledge-graph/generate", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(generatedProductGraph) }));
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "切换知识库" }).click();
  const manager = page.getByLabel("知识图谱管理页面");
  await expect(manager.locator(".library-card")).toHaveCount(2);
  await expect(manager).toContainText("当前：AI Infra 学习地图");
  await expect(manager).toContainText("多模态大模型技术架构演化学习地图");

  await createGeneratedLibrary(page, "产品设计");
  await page.getByRole("complementary", { name: "知识树" }).getByRole("tab", { name: "列表" }).click();
  await expect(page.locator(".knowledge-row")).toHaveCount(2);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await expect(page.locator(".conversation-item").filter({ hasText: "未命名学习会话" })).toHaveCount(1);

  await page.getByRole("button", { name: "切换知识库" }).click();
  await expect(manager.locator(".library-card")).toHaveCount(3);
  const productCard = manager.locator(".library-card").filter({ hasText: "产品设计 学习地图" });
  await productCard.getByRole("button", { name: "编辑知识库信息" }).click();
  await productCard.getByRole("textbox", { name: "编辑 产品设计 学习地图 的名称" }).fill("产品设计知识库");
  await productCard.getByRole("button", { name: "保存" }).click();
  await manager.locator(".library-card").filter({ hasText: "AI Infra 学习地图" }).getByRole("button", { name: /进入工作台/ }).click();
  await expect(page.locator(".knowledge-row")).toHaveCount(13);
  await expect(page.locator(".conversation-item").filter({ hasText: "未命名学习会话" })).toHaveCount(0);

  await page.getByRole("button", { name: "切换知识库" }).click();
  const productLibrary = manager.locator(".library-card").filter({ hasText: "产品设计知识库" });
  await productLibrary.getByRole("button", { name: /删除/ }).click();
  await productLibrary.getByRole("button", { name: "删除", exact: true }).click();
  await expect(manager.locator(".library-card")).toHaveCount(2);
});

test("deleting the last knowledge library returns to the empty onboarding", async ({ page }) => {
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "切换知识库" }).click();
  const manager = page.getByLabel("知识图谱管理页面");
  while (await manager.locator(".library-card").count()) {
    const card = manager.locator(".library-card").first();
    await card.getByRole("button", { name: /删除/ }).click();
    await card.getByRole("button", { name: "删除", exact: true }).click();
  }
  await expect(manager.locator(".library-card")).toHaveCount(0);
  await expect(manager.getByRole("heading", { name: "创建第一个知识图谱" })).toBeVisible();
  await expect(manager.getByRole("button", { name: "载入预制示例" })).toBeVisible();
});

test("a generated library can grow a persisted hierarchy", async ({ page }) => {
  const graph = {
    ...generatedProductGraph,
    title: "向量数据库学习地图",
    description: "向量检索学习路径",
    nodes: [
      { id: "vector", title: "向量数据库", parentId: null, description: "向量检索系统。", keyPoints: ["理解检索流程"] },
      { id: "index", title: "向量索引", parentId: "vector", description: "组织向量以加速近邻检索。", keyPoints: ["比较索引结构"] },
    ],
  };
  await page.route("**/api/knowledge-graph/generate", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(graph) }));
  await page.goto("/");
  await createGeneratedLibrary(page, "向量数据库");

  const tree = page.getByRole("complementary", { name: "知识树" });
  await tree.getByRole("tab", { name: "列表" }).click();
  await tree.getByRole("button", { name: "在 向量索引 下新增知识点" }).click();
  await tree.getByRole("textbox", { name: "在 向量索引 下新增知识点" }).fill("HNSW");
  await tree.getByRole("button", { name: "保存新知识点" }).click();
  await expect(page.locator(".knowledge-row")).toHaveCount(3);

  await page.reload();
  await page.getByLabel("知识图谱管理页面").getByRole("button", { name: /进入工作台/ }).click();
  await page.getByRole("complementary", { name: "知识树" }).getByRole("tab", { name: "列表" }).click();
  await expect(page.locator(".knowledge-row")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "HNSW", exact: true })).toBeVisible();
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("knowledge-workbench-data-v1") || "null")?.data);
  expect(persisted.knowledgeNodes.map((node: { title: string; depth: number }) => [node.title, node.depth])).toEqual([
    ["向量数据库", 0], ["向量索引", 1], ["HNSW", 2],
  ]);
});
