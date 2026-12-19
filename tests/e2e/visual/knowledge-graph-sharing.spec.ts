import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { openPresetWorkspace } from "../helpers/workspace";

test("knowledge graph share code can be previewed and imported as an isolated copy", async ({ page }, testInfo) => {
  const runtimeErrors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") runtimeErrors.push(message.text()); });
  page.on("pageerror", (error) => runtimeErrors.push(error.message));

  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "切换知识库" }).click();
  const manager = page.getByLabel("知识图谱管理页面");
  if (await manager.locator(".library-card").count() === 0) {
    await manager.getByRole("button", { name: "载入预制示例" }).click();
    await expect(manager).toBeHidden();
    await page.getByRole("button", { name: "切换知识库" }).click();
  }
  await expect(manager.locator(".library-card")).toHaveCount(2);
  const originalCard = manager.locator(".library-card").filter({ hasText: "AI Infra 学习地图" });
  const shareTrigger = originalCard.getByRole("button", { name: "分享 AI Infra 学习地图" });
  await shareTrigger.click();

  const shareDialog = page.getByRole("dialog").filter({ hasText: "分享“AI Infra 学习地图”" });
  await expect(shareDialog).toBeVisible();
  await expect(shareDialog).toContainText("不包含历史对话、原始资料、问答记录和消化审计");
  const shareCodeField = shareDialog.getByLabel("知识图谱分享码");
  await expect(shareCodeField).toHaveValue(/^ZJ1\./u, { timeout: 10_000 });
  const shareCode = await shareCodeField.inputValue();
  const shareScreenshot = testInfo.outputPath("knowledge-graph-share-dialog.png");
  await shareDialog.screenshot({ path: shareScreenshot, animations: "disabled" });
  await shareDialog.getByRole("button", { name: "关闭分享窗口" }).click();
  await expect(shareTrigger).toBeFocused();

  const importTrigger = manager.getByRole("button", { name: "导入分享码" });
  await importTrigger.click();
  const importDialog = page.getByRole("dialog").filter({ hasText: "通过分享码导入" });
  await importDialog.getByLabel("知识图谱分享码").fill(shareCode);
  await importDialog.getByRole("button", { name: "解析并预览" }).click();
  const preview = importDialog.getByLabel("待导入知识图谱预览");
  await expect(preview).toContainText("AI Infra 学习地图");
  await expect(preview).toContainText("13");
  await expect(preview).toContainText("知识卡片");
  const importScreenshot = testInfo.outputPath("knowledge-graph-import-preview.png");
  await importDialog.screenshot({ path: importScreenshot, animations: "disabled" });
  await importDialog.getByRole("button", { name: "导入为新知识图谱" }).click();

  await expect(manager).toBeHidden();
  const knowledgeTree = page.getByRole("complementary", { name: "知识树" });
  await knowledgeTree.getByRole("tab", { name: "列表" }).click();
  await expect(knowledgeTree.locator(".knowledge-row")).toHaveCount(13);
  await page.getByRole("button", { name: "切换知识库" }).click();
  await expect(manager.locator(".library-card")).toHaveCount(3);
  const importedCard = manager.locator(".library-card").filter({ hasText: "AI Infra 学习地图（分享副本）" });
  await expect(importedCard).toBeVisible();
  await expect(importedCard.locator(".library-card-stats")).toContainText("0对话");

  await importTrigger.click();
  await importDialog.getByLabel("知识图谱分享码").fill("ZJ1.invalid.incomplete");
  await importDialog.getByRole("button", { name: "解析并预览" }).click();
  await expect(importDialog.getByRole("alert")).toContainText(/不是有效|无效|校验失败/u);
  await importDialog.getByRole("button", { name: "取消" }).click();
  await expect(importTrigger).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await importedCard.getByRole("button", { name: "分享 AI Infra 学习地图（分享副本）" }).click();
  const mobileShareDialog = page.getByRole("dialog").filter({ hasText: "分享“AI Infra 学习地图（分享副本）”" });
  await expect(mobileShareDialog.getByLabel("知识图谱分享码")).toHaveValue(/^ZJ1\./u);
  const mobileBox = await mobileShareDialog.locator(".knowledge-share-dialog").boundingBox();
  expect(mobileBox).not.toBeNull();
  expect(mobileBox!.x).toBeGreaterThanOrEqual(0);
  expect(mobileBox!.x + mobileBox!.width).toBeLessThanOrEqual(390);
  const mobileScreenshot = testInfo.outputPath("knowledge-graph-share-mobile.png");
  await mobileShareDialog.screenshot({ path: mobileScreenshot, animations: "disabled" });
  await mobileShareDialog.getByRole("button", { name: "关闭分享窗口" }).click();

  const manifest = testInfo.outputPath("visual-check.json");
  await writeFile(manifest, JSON.stringify({
    images: [shareScreenshot, importScreenshot, mobileScreenshot],
    criteria: [
      "分享弹窗完整显示图谱摘要、隐私边界、分享码和主操作，控件不重叠",
      "导入弹窗完整显示名称、简介和三项统计预览，导入按钮清晰且内容不溢出",
      "390px 宽度下分享弹窗保持在视口内，标题、分享码和底部操作可用",
    ],
  }, null, 2));
  expect(runtimeErrors).toEqual([]);
  console.log(`VISUAL_CHECK_MANIFEST=${manifest}`);
});
