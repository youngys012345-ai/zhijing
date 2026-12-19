import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { openPresetWorkspace } from "../helpers/workspace";

test("capture current product screens for the competition PPT", async ({ page }, testInfo) => {
  const runtimeErrors: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));

  await page.goto("/login");
  const cover = page.locator(".login-showcase-page");
  await expect(cover).toBeVisible();
  await expect(cover.getByRole("heading", { name: /准备好让知识/ })).toBeVisible();
  await cover.screenshot({ path: testInfo.outputPath("competition-product-cover.png"), animations: "disabled" });

  await openPresetWorkspace(page, { conversations: true });
  const manager = page.getByLabel("知识图谱管理页面");
  if (await manager.isVisible()) {
    await manager.getByRole("button", { name: "进入工作台", exact: true }).first().click();
  }
  const workspace = page.locator(".workspace-shell");
  await expect(workspace).toBeVisible();
  await expect(page.getByRole("heading", { name: "vLLM 推理优化" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "知识树" })).toContainText("KV Cache 优化");
  await workspace.screenshot({ path: testInfo.outputPath("competition-workbench-overview.png"), animations: "disabled" });

  const rail = page.getByRole("complementary", { name: "全局导航" });
  await rail.getByRole("button", { name: "知识图谱", exact: true }).click();
  const graphView = page.locator(".knowledge-view-graph");
  await expect(graphView).toBeVisible();
  await expect(graphView.locator(".flow-node-label")).toHaveCount(13);
  await expect(graphView.locator(".react-flow__edge.related-edge")).toHaveCount(2);
  await workspace.screenshot({ path: testInfo.outputPath("competition-graph-workspace.png"), animations: "disabled" });
  await graphView.screenshot({ path: testInfo.outputPath("competition-knowledge-map.png"), animations: "disabled" });

  await page.getByRole("button", { name: "进入全屏编辑知识图谱" }).click();
  const expandedGraph = page.locator(".knowledge-graph.expanded");
  await expect(expandedGraph).toBeVisible();
  await expect(expandedGraph.locator(".flow-node-label")).toHaveCount(13);
  await expect(expandedGraph.getByText("AI Infra", { exact: true })).toBeVisible();
  await expect(expandedGraph.getByText("KV Cache 优化", { exact: true })).toBeVisible();
  await expandedGraph.screenshot({ path: testInfo.outputPath("competition-knowledge-map-fullscreen.png"), animations: "disabled" });
  await expandedGraph.locator(".react-flow").first().screenshot({ path: testInfo.outputPath("competition-knowledge-map-canvas.png"), animations: "disabled" });

  expect(runtimeErrors).toEqual([]);
  await writeFile(testInfo.outputPath("competition-ppt-assets-checklist.json"), JSON.stringify({
    domAssertions: 12,
    semanticScreenshots: 6,
    screens: ["产品封面", "工作台总览", "知识图谱工作台", "完整知识地图", "全屏知识地图", "知识地图画布"],
    result: "passed",
  }, null, 2));
});
