import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { openPresetWorkspace } from "../helpers/workspace";

test("knowledge library manager is a full workspace page with graph thumbnails", async ({ page }, testInfo) => {
  const runtimeErrors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") runtimeErrors.push(message.text()); });
  page.on("pageerror", (error) => runtimeErrors.push(error.message));

  await openPresetWorkspace(page);
  const newConversationButton = page.getByRole("button", { name: "新建", exact: true });
  const newConversationMotion = await newConversationButton.evaluate((element) => ({
    borderRadius: getComputedStyle(element).borderRadius,
    minHeight: getComputedStyle(element).minHeight,
    transitionTimingFunction: getComputedStyle(element, "::before").transitionTimingFunction,
    transitionDuration: getComputedStyle(element, "::before").transitionDuration,
  }));

  const rail = page.getByRole("complementary", { name: "全局导航" });
  await expect(rail.getByRole("button", { name: "切换知识库" })).toBeVisible();
  await expect(rail.locator("button:not(.rail-account) > svg")).toHaveCount(6);
  await rail.getByRole("button", { name: "切换知识库" }).click();

  const panel = page.getByLabel("知识图谱管理页面");
  await expect(panel).toBeVisible();
  for (const selector of [".knowledge-sidebar", ".conversation-sidebar", ".chat-workspace"]) {
    await expect(page.locator(selector)).toBeHidden();
  }
  await expect(panel.getByRole("heading", { name: "知识库" })).toBeVisible();
  await expect(panel.getByRole("img", { name: "知径" })).toBeVisible();
  await expect(panel.locator(".library-card")).toHaveCount(2);
  const aiInfraCard = panel.locator(".library-card").filter({ hasText: "AI Infra 学习地图" });
  const multimodalCard = panel.locator(".library-card").filter({ hasText: "多模态大模型技术架构演化学习地图" });
  await expect(aiInfraCard).toBeVisible();
  await expect(multimodalCard).toBeVisible();
  const libraryDescription = aiInfraCard.locator(".library-card-copy small");
  await expect(libraryDescription).toContainText("从推理、训练与系统基础设施建立 AI Infra 的完整学习框架");
  await expect(libraryDescription).toHaveCSS("white-space", "normal");
  await expect(libraryDescription).toHaveCSS("text-overflow", "clip");
  expect(await libraryDescription.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  await expect(panel.getByRole("img", { name: /知识节点的图谱缩略图/ })).toHaveCount(2);
  await expect(panel.locator(".library-thumbnail-primary-edges path")).not.toHaveCount(0);
  await expect(panel.locator(".library-thumbnail-related-edges path")).not.toHaveCount(0);
  await expect(panel.getByRole("textbox", { name: "新知识库名称" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "新建知识图谱" })).toBeVisible();
  await expect(aiInfraCard.getByRole("button", { name: "进入工作台", exact: true })).toHaveClass(/motion-sweep/);

  const revisedDescription = "覆盖推理服务、训练基础设施、系统调度，以及分页注意力与连续批处理等关键机制。";
  await aiInfraCard.getByRole("button", { name: "编辑知识库信息" }).click();
  await expect(panel.getByRole("textbox", { name: "编辑 AI Infra 学习地图 的简介" })).toBeVisible();
  const editScreenshot = testInfo.outputPath("knowledge-library-edit-form.png");
  await aiInfraCard.screenshot({ path: editScreenshot, animations: "disabled" });
  await panel.getByRole("textbox", { name: "编辑 AI Infra 学习地图 的简介" }).fill(revisedDescription);
  await panel.getByRole("button", { name: "保存" }).click();
  await expect(aiInfraCard.locator(".library-card-copy small")).toHaveText(revisedDescription);

  const enterMotion = await aiInfraCard.getByRole("button", { name: "进入工作台", exact: true }).evaluate((element) => ({
    borderRadius: getComputedStyle(element).borderRadius,
    minHeight: getComputedStyle(element).minHeight,
    transitionTimingFunction: getComputedStyle(element, "::before").transitionTimingFunction,
    transitionDuration: getComputedStyle(element, "::before").transitionDuration,
  }));
  expect(enterMotion).toEqual(newConversationMotion);

  for (const width of [900, 640]) {
    await page.setViewportSize({ width, height: 820 });
    await expect(panel).toBeVisible();
    for (const selector of [".knowledge-sidebar", ".conversation-sidebar", ".chat-workspace"]) {
      await expect(page.locator(selector)).toHaveCSS("display", "none");
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const screenshot = testInfo.outputPath("knowledge-library-manager.png");
  await panel.screenshot({ path: screenshot, animations: "disabled" });

  await aiInfraCard.getByRole("button", { name: /放大查看 .* 知识图谱/ }).click();
  const preview = page.getByRole("dialog").filter({ hasText: /知识图谱/ });
  await expect(preview.locator(".library-graph-thumbnail")).toBeVisible();
  await preview.getByRole("button", { name: "关闭图谱预览" }).click();

  const manifest = testInfo.outputPath("visual-check.json");
  await writeFile(manifest, JSON.stringify({ images: [screenshot, editScreenshot], criteria: ["知识库管理页为独立页面，图谱缩略图、主操作和响应式布局完整，无旧版内联创建表单", "知识库名称与简介编辑表单完整可见，简介支持多行输入，按钮不遮挡"] }, null, 2));
  expect(runtimeErrors).toEqual([]);
  console.log(`VISUAL_CHECK_MANIFEST=${manifest}`);
});
