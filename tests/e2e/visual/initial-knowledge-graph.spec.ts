import { expect, test, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";

const providerCatalog = {
  defaultProviderId: "deepseek",
  defaultModelId: "deepseek-flash",
  providers: [
    {
      id: "deepseek",
      name: "DeepSeek",
      description: "适合中文问答、学习解释与复杂推理",
      models: [{ id: "deepseek-flash", name: "DeepSeek V4.1 Flash", description: "快速回答，适合日常学习" }],
      configured: true,
      catalogReadable: true,
      status: "ready",
      statusText: "服务端已配置",
    },
    {
      id: "bailian",
      name: "阿里云百炼",
      description: "通过百炼调用千问及其他文本生成模型",
      models: [{ id: "qwen3.8-max", name: "Qwen 3.8 Max", description: "适合复杂学习与推理" }],
      configured: true,
      catalogReadable: true,
      status: "ready",
      statusText: "服务端已配置",
    },
    ...["openai", "openrouter", "ollama"].map((id) => ({
      id,
      name: id === "openai" ? "OpenAI" : id === "openrouter" ? "OpenRouter" : "Ollama",
      description: "未配置的备用供应商",
      models: [],
      configured: false,
      catalogReadable: false,
      status: "unconfigured",
      statusText: "需要配置",
    })),
  ],
};

const generatedGraph = {
  title: "覆盖训练推理资源调度与工程实践的超长人工智能基础设施知识图谱",
  description: "从推理、训练与系统基础设施建立 AI Infra 的完整学习框架。",
  provider: "DeepSeek",
  modelId: "deepseek-flash",
  nodes: [
    { id: "ai", title: "AI Infra", parentId: null, description: "支撑 AI 模型训练、部署与稳定运行的基础设施体系。", keyPoints: ["理解端到端技术栈", "建立性能与成本视角"] },
    { id: "inference", title: "推理服务", parentId: "ai", description: "将模型能力转化为低延迟、高吞吐的在线服务。", keyPoints: ["区分延迟与吞吐", "理解批处理策略"] },
    { id: "training", title: "训练基础设施", parentId: "ai", description: "支撑大规模模型训练的数据、计算与容错系统。", keyPoints: ["理解并行策略", "识别训练瓶颈"] },
    { id: "system", title: "系统与调度", parentId: "ai", description: "管理 GPU、网络与集群资源的系统能力。", keyPoints: ["理解资源隔离", "掌握调度目标"] },
    { id: "framework", title: "推理框架", parentId: "inference", description: "组织模型执行、算子调度与请求批处理。", keyPoints: ["比较主流框架", "定位运行时开销"] },
    { id: "kv", title: "KV Cache 优化", parentId: "inference", description: "通过缓存复用和分页管理降低生成式推理成本。", keyPoints: ["理解 PagedAttention", "分析显存碎片"] },
    { id: "scheduling", title: "服务化调度", parentId: "inference", relatedIds: ["system"], description: "协调连续批处理、优先级与抢占以满足服务目标。", keyPoints: ["设计调度策略", "平衡公平与吞吐"] },
    { id: "communication", title: "集合通信", parentId: "training", relatedIds: ["system"], description: "用 AllReduce 等通信原语同步分布式训练状态。", keyPoints: ["理解 NCCL 拓扑", "分析通信计算重叠"] },
    { id: "data-pipeline", title: "训练数据管线", parentId: "training", description: "稳定地完成数据读取、预处理、混洗与供给。", keyPoints: ["避免数据饥饿", "设计可恢复管线"] },
    { id: "gpu-virtualization", title: "GPU 资源隔离", parentId: "system", description: "通过切分、配额与调度提升 GPU 集群利用率。", keyPoints: ["理解隔离边界", "评估共享开销"] },
  ],
};

async function openFreshFirstRun(page: Page) {
  await page.route("**/api/chat/models*", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) });
  });
  await page.goto("/");
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.reload();
  await expect(page.getByLabel("知识图谱管理页面")).toBeVisible();
}

test("empty graph and QA navigation share one creation flow with clear running feedback", async ({ page }, testInfo) => {
  let finishGeneration!: () => void;
  const generationGate = new Promise<void>((resolve) => { finishGeneration = resolve; });
  await page.route("**/api/knowledge-graph/generate", async (route) => {
    await generationGate;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(generatedGraph) });
  });
  await openFreshFirstRun(page);

  const manager = page.getByLabel("知识图谱管理页面");
  const rail = page.getByRole("complementary", { name: "全局导航" });
  await expect(manager.getByRole("button", { name: "新建第一个知识图谱" })).toBeVisible();
  await rail.getByRole("button", { name: "知识图谱", exact: true }).click();
  await expect(manager).toBeHidden();
  await expect(page.getByRole("heading", { name: "还没有可显示的知识图谱" })).toBeVisible();

  await rail.getByRole("button", { name: "知识库问答" }).click();
  await expect(manager).toBeHidden();
  await expect(page.getByRole("heading", { name: "创建知识图谱后开始知识问答" })).toBeVisible();
  await page.getByRole("button", { name: "新建第一个知识图谱" }).click();
  await expect(manager).toBeVisible();
  await expect(manager.getByRole("button", { name: "载入预制示例" })).toHaveCount(0);
  await expect(manager.getByLabel("预制知识图谱示例")).toHaveCount(0);
  await expect(page.locator(".knowledge-initializer")).toHaveCount(0);
  await expect(page.getByLabel("知识图谱主题")).toHaveCount(1);
  await expect(page.getByLabel("知识图谱学习目标")).toHaveCount(1);

  await manager.getByLabel("知识图谱主题").fill("AI Infra");
  await manager.getByLabel("知识图谱学习目标").fill("建立训练与推理系统的完整认知");
  await manager.getByRole("button", { name: "生成并进入知识图谱" }).click();

  const progress = manager.getByLabel("知识图谱生成进度");
  await expect(progress).toBeVisible();
  await expect(progress).toHaveAttribute("aria-busy", "true");
  await expect(progress.getByText("正在生成“AI Infra”知识图谱", { exact: true })).toBeVisible();
  await expect(manager.locator(".graph-generation-status")).toContainText("正在连接 AI 服务");
  await expect(manager.locator(".graph-generation-status")).toContainText("完成后会自动进入知识图谱");
  await expect(manager.getByLabel("知识图谱主题")).toBeDisabled();
  await expect(manager.getByLabel("知识图谱学习目标")).toBeDisabled();
  await expect(manager.getByRole("button", { name: "AI 正在构建图谱…" })).toBeDisabled();
  await expect(manager.locator(".generation-stage-list li")).toHaveCount(4);
  await expect(manager.locator(".generation-stage-list")).toContainText("正在提取知识节点");
  await expect(manager.locator(".generation-stage-list")).toContainText("正在校验节点关系");
  await expect(manager.locator(".generation-stage-list")).not.toContainText("拆分知识分支");

  await rail.getByRole("button", { name: "知识图谱", exact: true }).click();
  await expect(manager).toBeVisible();
  await expect(page.locator(".toast[role='status']")).toContainText("知识图谱仍在生成");
  await expect(manager.getByText("先创建知识库，再查看知识图谱", { exact: true })).toBeHidden();

  await manager.screenshot({ path: testInfo.outputPath("first-run-single-entry-generating.png"), animations: "disabled" });
  finishGeneration();
  await expect(manager).toBeHidden();
  await expect(page.locator(".knowledge-view-graph .flow-node-label")).toHaveCount(generatedGraph.nodes.length);
});

test("first-run topic uses administrator model, generates a graph, and survives reload", async ({ page }, testInfo) => {
  const runtimeErrors: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));

  let generationRequest: Record<string, unknown> | undefined;
  await page.route("**/api/knowledge-graph/generate", async (route) => {
    generationRequest = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(generatedGraph) });
  });
  await openFreshFirstRun(page);

  const manager = page.getByLabel("知识图谱管理页面");
  await manager.getByRole("button", { name: "新建第一个知识图谱" }).click();
  await expect(manager.getByRole("heading", { name: "新建知识图谱" })).toBeVisible();
  await expect(manager.locator(".library-card")).toHaveCount(0);
  await expect(manager.getByText("DeepSeek · DeepSeek V4.1 Flash · 管理员配置", { exact: true })).toBeVisible();
  await expect(manager.getByRole("button", { name: "生成并进入知识图谱" })).toBeDisabled();

  await manager.getByLabel("知识图谱主题").fill("AI Infra");
  await manager.getByLabel("知识图谱学习目标").fill("理解训练、推理与资源调度的核心取舍");
  await expect(manager.getByRole("heading", { name: "正在为“AI Infra”准备地图" })).toBeVisible();
  await expect(manager.getByRole("button", { name: "生成并进入知识图谱" })).toBeEnabled();
  await manager.getByRole("button", { name: "生成并进入知识图谱" }).click();

  await expect(manager).toBeHidden();
  expect(generationRequest).toEqual({
    topic: "AI Infra",
    goal: "理解训练、推理与资源调度的核心取舍",
    providerId: "deepseek",
    modelId: "deepseek-flash",
  });

  const graphPanel = page.locator(".knowledge-view-graph");
  await expect(graphPanel).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "搜索知识图谱节点" })).toBeVisible();
  await expect(graphPanel.locator(".flow-node-label")).toHaveCount(generatedGraph.nodes.length);
  await expect(graphPanel.getByText("AI Infra", { exact: true })).toBeVisible();
  await expect(graphPanel.getByText("推理服务", { exact: true })).toBeVisible();
  await expect(graphPanel.getByText("系统与调度", { exact: true })).toBeVisible();
  const relatedEdges = graphPanel.locator(".react-flow__edge.related-edge");
  await expect(relatedEdges).toHaveCount(2);
  const relatedEdgeStyle = await relatedEdges.first().locator(".react-flow__edge-path").evaluate((element) => {
    const style = window.getComputedStyle(element);
    return { stroke: style.stroke, dash: style.strokeDasharray };
  });
  expect(relatedEdgeStyle.stroke).toBe("rgb(189, 104, 27)");
  expect(relatedEdgeStyle.dash).not.toBe("none");
  await expect(page.locator(".toast[role='status']")).toContainText("已创建知识图谱“AI Infra 学习地图”");
  await expect.poll(async () => {
    const canvasBox = await graphPanel.locator(".flow-canvas").boundingBox();
    const nodeBoxes = await graphPanel.locator(".react-flow__node").evaluateAll((elements) => elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    }));
    if (!canvasBox || nodeBoxes.length !== generatedGraph.nodes.length) return false;
    return nodeBoxes.every((box) => box.left >= canvasBox.x - 1
      && box.right <= canvasBox.x + canvasBox.width + 1
      && box.top >= canvasBox.y - 1
      && box.bottom <= canvasBox.y + canvasBox.height + 1);
  }, { message: "初始镜头应完整显示所有生成节点" }).toBe(true);

  const screenshot = testInfo.outputPath("initial-knowledge-graph.png");
  await page.locator(".workspace-shell").screenshot({ path: screenshot, animations: "disabled" });

  await page.reload();
  const persistedManager = page.getByLabel("知识图谱管理页面");
  await expect(persistedManager).toBeVisible();
  const persistedCard = persistedManager.locator(".library-card").filter({ hasText: "AI Infra 学习地图" });
  await expect(persistedCard).toHaveCount(1);
  await expect(persistedCard.locator(".library-card-stats")).toContainText("10知识点");
  await expect(persistedCard.locator(".library-card-stats")).toContainText("11关系");
  await expect(persistedCard.locator(".library-card-stats")).toContainText("0对话");
  await persistedCard.getByRole("button", { name: "进入工作台" }).click();
  await expect(page.locator(".knowledge-view-graph .flow-node-label")).toHaveCount(generatedGraph.nodes.length);
  await expect(page.locator(".save-state")).toContainText(/已保存到本机|保存中/);
  expect(runtimeErrors).toEqual([]);

  await writeFile(testInfo.outputPath("initial-knowledge-graph-checklist.json"), JSON.stringify({
    domAssertions: 25,
    apiContractAssertions: 5,
    semanticScreenshots: 1,
    realModelRequests: 0,
    result: "passed",
  }, null, 2));
});

test("generated map name follows the topic and long titles wrap without ellipsis", async ({ page }) => {
  const topic = "面向多租户大模型在线服务的训练推理资源调度性能优化与可观测性工程实践";
  const expectedTitle = `${topic} 学习地图`;
  await page.route("**/api/knowledge-graph/generate", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(generatedGraph) });
  });
  await openFreshFirstRun(page);

  const manager = page.getByLabel("知识图谱管理页面");
  await manager.getByRole("button", { name: "新建第一个知识图谱" }).click();
  await manager.getByLabel("知识图谱主题").fill(topic);
  await manager.getByRole("button", { name: "生成并进入知识图谱" }).click();
  await expect(manager).toBeHidden();
  await expect(page.locator(".toast[role='status']")).toContainText(`已创建知识图谱“${expectedTitle}”`);

  await page.getByRole("button", { name: "切换知识库" }).click();
  const cardTitle = manager.locator(".library-card-copy strong").filter({ hasText: expectedTitle });
  await expect(cardTitle).toHaveText(expectedTitle);
  const metrics = await cardTitle.evaluate((element) => {
    const style = window.getComputedStyle(element);
    return {
      textOverflow: style.textOverflow,
      whiteSpace: style.whiteSpace,
      overflowWrap: style.overflowWrap,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      lineHeight: Number.parseFloat(style.lineHeight),
    };
  });
  expect(metrics.textOverflow).not.toBe("ellipsis");
  expect(metrics.whiteSpace).toBe("normal");
  expect(metrics.overflowWrap).toBe("anywhere");
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.clientHeight).toBeGreaterThan(metrics.lineHeight * 1.5);
});

test("first-run AI service step offers a focused administrator path and always returns to generation", async ({ page }, testInfo) => {
  await openFreshFirstRun(page);
  const manager = page.getByLabel("知识图谱管理页面");
  await manager.getByRole("button", { name: "新建第一个知识图谱" }).click();
  await manager.getByLabel("知识图谱主题").fill("AI Infra");
  await expect(manager.getByText("AI 服务已就绪")).toBeVisible();
  await expect(manager.getByText(/DeepSeek V4\.1 Flash · 管理员配置，无需 API Key/)).toBeVisible();
  await manager.getByRole("button", { name: "更换" }).click();

  const settings = page.locator(".library-setup-settings");
  await expect(settings).toBeVisible();
  await expect(settings.getByRole("heading", { name: "管理员配置", exact: true })).toBeVisible();
  await expect(settings.getByLabel("DeepSeek 管理员配置")).toContainText("DeepSeek V4.1 Flash · 已设为当前模型");
  await expect(settings.getByLabel("DeepSeek 配置")).toHaveCount(0);
  const continueButton = settings.getByRole("button", { name: "确认并继续" });
  await expect(continueButton).toBeEnabled();
  await settings.screenshot({ path: testInfo.outputPath("focused-admin-provider-settings.png"), animations: "disabled" });
  await continueButton.click();

  await expect(settings).toBeHidden();
  await expect(manager.getByText("AI 服务已就绪")).toBeVisible();
  await expect(manager.getByRole("button", { name: "生成并进入知识图谱" })).toBeEnabled();
  await manager.locator(".graph-create-panel").screenshot({ path: testInfo.outputPath("focused-admin-provider-flow.png"), animations: "disabled" });
});

test("the verified AI Infra graph is available as an opt-in preset", async ({ page }, testInfo) => {
  let generationRequests = 0;
  await page.route("**/api/knowledge-graph/generate", async (route) => {
    generationRequests += 1;
    await route.abort();
  });
  await openFreshFirstRun(page);

  const manager = page.getByLabel("知识图谱管理页面");
  await expect(manager.getByText("经过开发验证的完整示例")).toBeVisible();
  await expect(manager.getByRole("button", { name: "载入预制示例" })).toHaveCount(1);
  await manager.getByRole("button", { name: "载入预制示例" }).click();
  await expect(manager).toBeHidden();
  await expect(page.locator(".knowledge-view-graph .flow-node-label")).toHaveCount(13);
  await expect(page.locator(".knowledge-view-graph .react-flow__edge.related-edge")).toHaveCount(2);
  const compactHandles = page.locator(".knowledge-view-graph .react-flow__handle");
  await expect(compactHandles).toHaveCount(52);
  await expect(page.getByTitle("从下方拉出连线")).toHaveCount(0);
  await expect(page.locator(".knowledge-view-graph .react-flow__handle > span")).toHaveCount(0);
  expect(await compactHandles.evaluateAll((elements) => elements.every((element) => {
    const style = window.getComputedStyle(element);
    const hitArea = window.getComputedStyle(element, "::before");
    return style.pointerEvents === "none" && style.opacity === "0" && style.cursor === "default" && hitArea.pointerEvents === "none" && hitArea.content === "none";
  }))).toBe(true);
  await expect(page.locator(".knowledge-view-graph").getByText("浏览模式 · 全屏后可编辑", { exact: true })).toBeVisible();
  const compactKvNode = page.locator(".knowledge-view-graph .react-flow__node").filter({ hasText: "KV Cache 优化" }).first();
  await compactKvNode.hover();
  const compactPreview = page.getByRole("region", { name: "KV Cache 优化 知识卡预览" });
  await expect(compactPreview).toBeVisible();
  await expect(compactPreview.getByRole("button", { name: "查看知识文档" })).toBeVisible();
  await page.mouse.move(4, 4);
  await expect(compactPreview).toBeHidden();
  expect(generationRequests).toBe(0);

  const compactRootNode = page.locator(".knowledge-view-graph .react-flow__node").filter({ hasText: "AI Infra" }).first();
  const compactLongNode = page.locator(".knowledge-view-graph .react-flow__node").filter({ hasText: "KV Cache 优化" }).first();
  const [rootNodeBox, longNodeBox, longNodeContentFits] = await Promise.all([
    compactRootNode.boundingBox(),
    compactLongNode.boundingBox(),
    compactLongNode.evaluate((element) => {
      const card = element.querySelector<HTMLElement>(".mindmap-node-card");
      const label = element.querySelector<HTMLElement>(".flow-node-label strong");
      if (!card || !label) return false;
      const cardBox = card.getBoundingClientRect();
      const labelBox = label.getBoundingClientRect();
      return labelBox.left >= cardBox.left && labelBox.right <= cardBox.right && label.scrollWidth <= label.clientWidth;
    }),
  ]);
  expect(rootNodeBox).not.toBeNull();
  expect(longNodeBox).not.toBeNull();
  expect(longNodeContentFits).toBe(true);

  const presetGraph = page.locator(".knowledge-view-graph");
  await expect.poll(async () => {
    const canvasBox = await presetGraph.locator(".flow-canvas").boundingBox();
    const nodeBoxes = await presetGraph.locator(".react-flow__node").evaluateAll((elements) => elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    }));
    if (!canvasBox || nodeBoxes.length !== 13) return false;
    return nodeBoxes.every((box) => box.left >= canvasBox.x - 1
      && box.right <= canvasBox.x + canvasBox.width + 1
      && box.top >= canvasBox.y - 1
      && box.bottom <= canvasBox.y + canvasBox.height + 1);
  }, { message: "预制图谱的初始镜头应完整显示所有节点" }).toBe(true);

  const graphCenterOffset = async () => {
    const canvasBox = await presetGraph.locator(".flow-canvas").boundingBox();
    const nodeBoxes = await presetGraph.locator(".react-flow__node").evaluateAll((elements) => elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    }));
    if (!canvasBox || !nodeBoxes.length) return Number.POSITIVE_INFINITY;
    const graphCenterX = (Math.min(...nodeBoxes.map((box) => box.left)) + Math.max(...nodeBoxes.map((box) => box.right))) / 2;
    const graphCenterY = (Math.min(...nodeBoxes.map((box) => box.top)) + Math.max(...nodeBoxes.map((box) => box.bottom))) / 2;
    return Math.hypot(graphCenterX - (canvasBox.x + canvasBox.width / 2), graphCenterY - (canvasBox.y + canvasBox.height / 2));
  };
  const paneBox = await presetGraph.locator(".react-flow__pane").boundingBox();
  expect(paneBox).not.toBeNull();
  await page.mouse.move(paneBox!.x + paneBox!.width / 2, paneBox!.y + paneBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(paneBox!.x + paneBox!.width / 2 + 180, paneBox!.y + paneBox!.height / 2 + 120, { steps: 5 });
  await page.mouse.up();
  await expect.poll(graphCenterOffset).toBeGreaterThan(80);
  const globalRail = page.getByRole("complementary", { name: "全局导航" });
  await globalRail.getByRole("button", { name: "切换知识库" }).click();
  await globalRail.getByRole("button", { name: "知识图谱", exact: true }).click();
  await expect(presetGraph).toBeVisible();
  await expect.poll(graphCenterOffset, { message: "重新进入知识图谱时应自动居中显示完整图谱" }).toBeLessThanOrEqual(18);

  await presetGraph.screenshot({ path: testInfo.outputPath("ai-infra-preset.png"), animations: "disabled" });
  await page.getByRole("button", { name: "进入全屏编辑知识图谱" }).click();
  await expect(page.locator(".expanded .react-flow__handle")).toHaveCount(52);
  await expect(page.getByTitle("从下方拉出连线")).toHaveCount(13);
  const inferenceNode = page.locator(".expanded .react-flow__node").filter({ hasText: "推理服务" }).first();
  await inferenceNode.click({ button: "right" });
  const nodeMenu = page.getByRole("menu", { name: "推理服务 节点操作" });
  await nodeMenu.getByRole("button", { name: "编辑名称" }).click();
  const adaptiveTitle = "面向超大规模异构计算集群的分布式训练资源动态调度弹性伸缩容错恢复与性能隔离机制";
  await nodeMenu.getByLabel("编辑节点名称").fill(adaptiveTitle);
  await nodeMenu.getByRole("button", { name: "确认" }).click();
  await page.getByRole("button", { name: "一键整理" }).click();

  const renamedLevelOne = page.locator(".expanded .react-flow__node").filter({ hasText: adaptiveTitle }).first();
  const middleChild = page.locator(".expanded .react-flow__node").filter({ hasText: "KV Cache 优化" }).first();
  await expect.poll(async () => {
    const [parentBox, childBox] = await Promise.all([renamedLevelOne.boundingBox(), middleChild.boundingBox()]);
    if (!parentBox || !childBox) return Number.POSITIVE_INFINITY;
    return Math.abs(parentBox.x + parentBox.width / 2 - (childBox.x + childBox.width / 2));
  }).toBeLessThanOrEqual(1);
  const adaptiveTitleMetrics = await renamedLevelOne.evaluate((element) => {
    const title = element.querySelector<HTMLElement>(".flow-node-label strong");
    if (!title) return null;
    const style = window.getComputedStyle(title);
    const nodeStyle = window.getComputedStyle(element);
    const nodeBox = element.getBoundingClientRect();
    return {
      nodeWidth: nodeBox.width,
      logicalNodeWidth: Number.parseFloat(nodeStyle.width),
      text: title.textContent,
      textOverflow: style.textOverflow,
      scrollWidth: title.scrollWidth,
      clientWidth: title.clientWidth,
    };
  });
  expect(adaptiveTitleMetrics).not.toBeNull();
  expect(adaptiveTitleMetrics!.logicalNodeWidth).toBeGreaterThan(520);
  expect(adaptiveTitleMetrics!.nodeWidth).toBeGreaterThan(360);
  expect(adaptiveTitleMetrics!.text).toBe(adaptiveTitle);
  expect(adaptiveTitleMetrics!.textOverflow).not.toBe("ellipsis");
  expect(adaptiveTitleMetrics!.scrollWidth).toBeLessThanOrEqual(adaptiveTitleMetrics!.clientWidth);
  await page.locator(".knowledge-graph.expanded").screenshot({ path: testInfo.outputPath("adaptive-node-layout.png"), animations: "disabled" });
  await page.getByRole("button", { name: "退出知识图谱全屏" }).click();
  await page.getByRole("button", { name: "切换知识库" }).click();
  const presetCard = manager.locator(".library-card").filter({ hasText: "AI Infra 学习地图" });
  await expect(presetCard).toContainText("开发验证通过的预制示例");
  await expect(presetCard.locator(".library-thumbnail-node text").filter({ hasText: adaptiveTitle })).toHaveText(adaptiveTitle);
  await expect(presetCard.locator(".library-thumbnail-node text").filter({ hasText: "…" })).toHaveCount(0);
  await expect(presetCard.locator(".library-card-stats")).toContainText("13知识点");
  await expect(presetCard.locator(".library-card-stats")).toContainText("14关系");
});

test("generation failure keeps the topic and offers a usable blank-graph fallback", async ({ page }) => {
  await page.route("**/api/knowledge-graph/generate", async (route) => {
    await route.fulfill({
      status: 502,
      contentType: "application/json",
      body: JSON.stringify({ error: "上游模型暂时不可用", code: "PROVIDER_UNAVAILABLE" }),
    });
  });
  await openFreshFirstRun(page);

  const manager = page.getByLabel("知识图谱管理页面");
  await manager.getByRole("button", { name: "新建第一个知识图谱" }).click();
  await manager.getByLabel("知识图谱主题").fill("系统思维");
  await manager.getByLabel("知识图谱学习目标").fill("用系统模型分析复杂问题");
  await manager.getByRole("button", { name: "生成并进入知识图谱" }).click();

  await expect(manager.getByRole("alert")).toContainText("模型供应商暂时不可用");
  await expect(manager.getByLabel("知识图谱主题")).toHaveValue("系统思维");
  const fallback = manager.getByRole("button", { name: "暂不重试，先创建空白图谱" });
  await expect(fallback).toBeVisible();
  await fallback.click();

  await expect(manager).toBeHidden();
  await expect(page.locator(".knowledge-view-graph .flow-node-label")).toHaveCount(1);
  await expect(page.locator(".knowledge-view-graph").getByText("系统思维", { exact: true })).toBeVisible();
});

test("switching knowledge graphs isolates live history, archive, trash, nodes, and knowledge Q&A", async ({ page }) => {
  await page.route("**/api/chat/models*", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) });
  });
  await page.addInitScript(() => {
    const message = (id: number, text: string) => ({ id, role: "user", text, time: "10:00" });
    const conversation = (id: string, title: string, state: "live" | "archive" | "trash") => ({
      id,
      title,
      updatedAt: "刚刚",
      tags: [],
      messages: [message(Number(id.replace(/\D/g, "")) || 1, `${title} content`)],
      ...(state === "archive" ? { archived: true } : {}),
      ...(state === "trash" ? { trashedAt: "2026-09-23T00:00:00.000Z" } : {}),
    });
    const snapshot = (prefix: "A" | "B") => ({
      conversations: [
        conversation(`${prefix}-1`, `${prefix}-live`, "live"),
        conversation(`${prefix}-2`, `${prefix}-archived`, "archive"),
        conversation(`${prefix}-3`, `${prefix}-trash`, "trash"),
      ],
      knowledgeNodes: [{ id: `${prefix}-node`, title: `${prefix}-node`, additionalParentIds: [], depth: 0, position: { x: 0, y: 0 } }],
      importantNodeIds: [],
      collapsedNodeIds: [],
      knowledgeDocuments: {},
      knowledgeQaMessages: [
        { id: 1, role: "ai", text: "知识库问答已就绪" },
        { id: 2, role: "ai", text: `${prefix}-QA-private` },
      ],
    });
    const a = snapshot("A");
    const b = snapshot("B");
    const libraries = [
      { id: "library-a", name: "图谱 A", description: "A 空间", createdAt: "2026/9/23", updatedAt: "刚刚", snapshot: a },
      { id: "library-b", name: "图谱 B", description: "B 空间", createdAt: "2026/9/23", updatedAt: "刚刚", snapshot: b },
    ];
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({
      version: 2,
      updatedAt: new Date().toISOString(),
      data: { ...a, panelWidths: { knowledge: 440, history: 330 }, chatDefaults: { providerId: "deepseek", modelId: "deepseek-flash" }, knowledgeLibraries: libraries, activeKnowledgeLibraryId: "library-a" },
    }));
  });
  await page.goto("/");

  const manager = page.getByLabel("知识图谱管理页面");
  await manager.locator(".library-card").filter({ hasText: "图谱 A" }).getByRole("button", { name: "进入工作台" }).click();
  await expect(page.getByLabel("对话列表")).toContainText("A-live");
  await expect(page.getByLabel("对话列表")).not.toContainText("B-live");
  await expect(page.getByLabel("知识树")).toContainText("A-node");
  await expect(page.getByLabel("知识树")).not.toContainText("B-node");

  await page.getByRole("button", { name: "归档空间" }).click();
  await expect(page.locator(".conversation-manager")).toContainText("A-archived");
  await expect(page.locator(".conversation-manager")).not.toContainText("B-archived");
  await page.getByRole("button", { name: "关闭对话管理" }).click();
  await page.getByRole("button", { name: "回收站" }).click();
  await expect(page.locator(".conversation-manager")).toContainText("A-trash");
  await expect(page.locator(".conversation-manager")).not.toContainText("B-trash");
  await page.getByRole("button", { name: "关闭对话管理" }).click();
  await page.getByRole("button", { name: "知识库问答" }).click();
  await expect(page.getByLabel("知识库问答区")).toContainText("A-QA-private");
  await expect(page.getByLabel("知识库问答区")).not.toContainText("B-QA-private");

  await page.getByRole("button", { name: "切换知识库" }).click();
  await manager.locator(".library-card").filter({ hasText: "图谱 B" }).getByRole("button", { name: "进入工作台" }).click();
  await expect(page.getByLabel("对话列表")).toContainText("B-live");
  await expect(page.getByLabel("对话列表")).not.toContainText("A-live");
  await expect(page.getByLabel("知识树")).toContainText("B-node");
  await expect(page.getByLabel("知识树")).not.toContainText("A-node");
  await page.getByRole("button", { name: "归档空间" }).click();
  await expect(page.locator(".conversation-manager")).toContainText("B-archived");
  await expect(page.locator(".conversation-manager")).not.toContainText("A-archived");
  await page.getByRole("tab", { name: /回收站/ }).click();
  await expect(page.locator(".conversation-manager")).toContainText("B-trash");
  await expect(page.locator(".conversation-manager")).not.toContainText("A-trash");
  await page.getByRole("button", { name: "关闭对话管理" }).click();
  await page.getByRole("button", { name: "知识库问答" }).click();
  await expect(page.getByLabel("知识库问答区")).toContainText("B-QA-private");
  await expect(page.getByLabel("知识库问答区")).not.toContainText("A-QA-private");
});
