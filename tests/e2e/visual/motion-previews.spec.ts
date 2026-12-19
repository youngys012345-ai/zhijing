import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

test("primary and rail buttons use the theme sweep without losing their actions", async ({ page }, testInfo) => {
  await openPresetWorkspace(page);
  const button = page.getByRole("button", { name: "新建", exact: true });
  await expect(button).toHaveClass(/motion-sweep-primary/);
  await expect(button.locator(":scope > span")).toContainText("新建");
  const before = await button.evaluate((element) => getComputedStyle(element, "::before").transform);
  await button.hover();
  await expect.poll(() => button.evaluate((element) => getComputedStyle(element, "::before").transform)).not.toBe(before);
  await button.screenshot({ path: testInfo.outputPath("sweep-button-hover.png") });
  await button.click();
  await expect(page.locator(".prompt-suggestions")).toBeVisible();

  const graphRailButton = page.getByRole("button", { name: "知识图谱", exact: true });
  const railBefore = await graphRailButton.evaluate((element) => getComputedStyle(element, "::after").transform);
  await graphRailButton.hover();
  await expect.poll(() => graphRailButton.evaluate((element) => getComputedStyle(element, "::after").transform)).not.toBe(railBefore);
});

test("knowledge list and graph switch with a shared moving indicator", async ({ page }, testInfo) => {
  await openPresetWorkspace(page);
  const listTab = page.getByRole("tab", { name: "列表" });
  const graphTab = page.getByRole("tab", { name: "图谱" });
  await expect(listTab).toHaveAttribute("aria-selected", "true");
  const firstIndicator = page.locator(".mode-switch-indicator");
  await expect(firstIndicator).toHaveCount(1);
  const listPosition = await firstIndicator.boundingBox();
  await graphTab.click();
  await expect(graphTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".knowledge-view-graph")).toBeVisible();
  await expect(page.locator(".mode-switch-indicator")).toHaveCount(1);
  expect(listPosition).toBeTruthy();
  await expect.poll(async () => (await page.locator(".mode-switch-indicator").boundingBox())?.x ?? 0).toBeGreaterThan(listPosition!.x + 20);
  await page.locator(".knowledge-sidebar").screenshot({ path: testInfo.outputPath("knowledge-graph-switch.png"), animations: "disabled" });
  await listTab.click();
  await expect(page.locator(".knowledge-view-list")).toBeVisible();
});

test("digest entry is a compact themed star button and still starts selection", async ({ page }, testInfo) => {
  await openPresetWorkspace(page, { conversations: true });
  const history = page.locator(".conversation-sidebar");
  const button = history.getByRole("button", { name: "消化历史对话", exact: true });
  await expect(button.locator("small")).toHaveCount(0);
  await expect(button.locator(".digest-entry-content > svg")).toHaveCount(1);
  await expect(button.locator(".digest-star-field")).toHaveCount(1);
  await expect(button.locator(".digest-glow > i")).toHaveCount(2);
  await expect(button).toHaveCSS("animation-name", "digest-gradient");
  const buttonBox = await button.boundingBox();
  const historyBox = await history.boundingBox();
  expect(buttonBox && historyBox).toBeTruthy();
  expect(buttonBox!.x).toBeGreaterThanOrEqual(historyBox!.x);
  expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(historyBox!.x + historyBox!.width);
  await button.screenshot({ path: testInfo.outputPath("digest-star-button.png"), animations: "disabled" });
  await button.click();
  await expect(history.getByText("选择待消化对话", { exact: true })).toBeVisible();
  await expect(button).toHaveCount(0);
});

test("the default light workspace theme matches the starry blue cover palette", async ({ page }, testInfo) => {
  await page.goto("/");
  const accent = await page.locator("html").evaluate((element) => getComputedStyle(element).getPropertyValue("--accent").trim());
  expect(accent).toBe("#2867ad");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const starryTheme = page.getByRole("radio", { name: /星夜蓝/ });
  await expect(starryTheme).toHaveAttribute("aria-checked", "true");
  await expect(starryTheme).toContainText("深海蓝 · 星光金");
  await page.locator(".settings-panel").screenshot({ path: testInfo.outputPath("starry-blue-light-theme.png"), animations: "disabled" });
});

test("login showcase uses a lightweight adaptive knowledge field", async ({ page }, testInfo) => {
  const runtimeErrors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") runtimeErrors.push(message.text()); });
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/login");
  const hero = page.locator(".showcase-hero");
  const headline = hero.getByRole("heading", { level: 1 });
  await expect(headline).toContainText("准备好让知识开始生长了吗？");
  await expect(page.getByText("Know it, then", { exact: false })).toHaveCount(0);
  await expect(page.locator(".showcase-hero-tools")).toHaveCount(0);
  await expect(page.locator(".auth-card")).toHaveCount(0);
  await expect(page.locator("video")).toHaveCount(0);
  const knowledgeField = page.locator(".showcase-knowledge-field");
  const cleanPlate = knowledgeField.locator("img");
  await expect(cleanPlate).toHaveAttribute("src", "/media/motionsites/hero-knowledge-path-v2.webp");
  await expect(knowledgeField.locator('source[type="image/avif"]')).toHaveAttribute("srcset", "/media/motionsites/hero-knowledge-path-v2.avif");
  await expect(knowledgeField.locator("canvas")).toHaveCount(1);
  await expect.poll(() => knowledgeField.getAttribute("data-motion-quality")).toMatch(/high|balanced/);
  const activeQuality = await knowledgeField.getAttribute("data-motion-quality");
  await expect(knowledgeField).toHaveAttribute("data-brain-particle-count", activeQuality === "high" ? "440" : "176");
  await expect(knowledgeField).toHaveAttribute("data-ambient-particle-count", activeQuality === "high" ? "225" : "90");
  const motionToggle = page.getByRole("button", { name: "暂停背景动效" });
  await expect(motionToggle).toBeVisible();
  await expect(page.getByRole("tab", { name: "主页" })).toBeVisible();
  await expect(page.getByRole("button", { name: "登录", exact: true })).toHaveCount(0);
  const sourceDimensions = await cleanPlate.evaluate((element: HTMLImageElement) => ({ width: element.naturalWidth, height: element.naturalHeight }));
  expect(sourceDimensions).toEqual({ width: 3200, height: 1800 });
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('48px "Zhijing Display"', "准备好让知识开始生长了吗？"))).toBe(true);
  expect(await page.evaluate(() => document.fonts.check('16px "Zhijing Sans"', "进入知径"))).toBe(true);
  const pageFont = await page.locator("body").evaluate((element) => getComputedStyle(element).fontFamily);
  expect(pageFont).toMatch(/Zhijing Sans|Noto Sans SC|Source Han Sans SC|PingFang SC|Microsoft YaHei/);
  const headlineFont = await headline.evaluate((element) => getComputedStyle(element).fontFamily);
  expect(headlineFont).toContain("Zhijing Display");
  const headlineBox = await headline.boundingBox();
  const enterBox = await page.locator(".showcase-hero-enter").boundingBox();
  expect(headlineBox).not.toBeNull();
  expect(enterBox).not.toBeNull();
  expect(headlineBox!.y).toBeGreaterThan(96);
  expect(enterBox!.y + enterBox!.height).toBeLessThan(800 * .67);
  await knowledgeField.evaluate((element) => { element.dataset.testIdentity = "stable-background"; });
  expect(await page.locator("body").evaluate((element) => element.scrollHeight <= window.innerHeight)).toBe(true);
  await page.waitForTimeout(420);
  await expect(knowledgeField).toHaveAttribute("data-motion-stage", "intro");
  await knowledgeField.screenshot({ path: testInfo.outputPath("showcase-knowledge-field-motion-early.png"), animations: "disabled" });
  await page.waitForTimeout(10100);
  await expect(knowledgeField).toHaveAttribute("data-motion-stage", "steady");
  await knowledgeField.screenshot({ path: testInfo.outputPath("showcase-knowledge-field-motion-late.png"), animations: "disabled" });
  const particleDistribution = await knowledgeField.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext("2d");
    if (!context) return { fanGold: 0, lateralGold: 0, cool: 0 };
    const { width, height } = canvas;
    const pixels = context.getImageData(0, 0, width, height).data;
    const bounds = canvas.getBoundingClientRect();
    const ratioX = width / bounds.width;
    const ratioY = height / bounds.height;
    const scale = Math.max(bounds.width / 3200, bounds.height / 1800);
    const originX = ((bounds.width - 3200 * scale) / 2 + .495 * 3200 * scale) * ratioX;
    const originY = (bounds.height - 1800 * scale + .684 * 1800 * scale) * ratioY;
    let fanGold = 0;
    let lateralGold = 0;
    let cool = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const index = (y * width + x) * 4;
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        const alpha = pixels[index + 3];
        if (alpha < 18) continue;
        const vertical = originY - y;
        const horizontal = Math.abs(x - originX);
        const warm = red > 145 && red > green * 1.08 && green > blue * 1.04;
        if (warm && vertical > 45 * ratioY && horizontal < vertical * 1.08 + 70 * ratioX) fanGold += 1;
        if (warm && vertical > 0 && vertical < 190 * ratioY && horizontal > vertical * 1.25 + 90 * ratioX) lateralGold += 1;
        if (!warm && alpha > 24 && blue > 105 && green > 105) cool += 1;
      }
    }
    return { fanGold, lateralGold, cool };
  });
  expect(particleDistribution.fanGold).toBeGreaterThan(80);
  expect(particleDistribution.fanGold).toBeGreaterThan(particleDistribution.lateralGold);
  expect(particleDistribution.cool).toBeGreaterThan(30);
  await page.waitForTimeout(3000);
  const steadyDensitySamples: number[] = [];
  for (let sample = 0; sample < 6; sample += 1) {
    steadyDensitySamples.push(await knowledgeField.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext("2d");
      if (!context) return 0;
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let visible = 0;
      for (let index = 3; index < pixels.length; index += 16) if (pixels[index] > 18) visible += 1;
      return visible;
    }));
    await page.waitForTimeout(140);
  }
  expect(Math.min(...steadyDensitySamples)).toBeGreaterThan(0);
  expect(Math.max(...steadyDensitySamples) / Math.min(...steadyDensitySamples)).toBeLessThan(1.32);
  await expect(knowledgeField).toHaveAttribute("data-motion-stage", "steady");
  await hero.screenshot({ path: testInfo.outputPath("showcase-hero-motion-desktop.png"), animations: "disabled" });
  await motionToggle.click();
  await expect(knowledgeField).toHaveAttribute("data-motion-mode", "off");
  await expect(knowledgeField).toHaveAttribute("data-motion-quality", "static");
  expect(await page.evaluate(() => localStorage.getItem("zhijing-hero-motion-v1"))).toBe("off");
  await hero.screenshot({ path: testInfo.outputPath("showcase-hero-desktop.png"), animations: "disabled" });
  await page.getByRole("tab", { name: "功能" }).click();
  const featuresTitle = page.getByRole("heading", { name: "从一次对话，到一张持续生长的知识图谱" });
  await expect(featuresTitle).toBeVisible();
  await expect(page.locator(".showcase-switch-panel-features .showcase-section-kicker svg")).toHaveCount(1);
  await expect(featuresTitle).toHaveCSS("font-family", /Zhijing Display/);
  await expect(featuresTitle).toHaveCSS("color", "rgba(0, 0, 0, 0)");
  await expect(featuresTitle).toHaveCSS("background-image", /linear-gradient/);
  await expect(knowledgeField).toHaveAttribute("data-test-identity", "stable-background");
  await hero.screenshot({ path: testInfo.outputPath("showcase-features-desktop.png"), animations: "disabled" });
  await page.getByRole("tab", { name: "理念" }).click();
  await expect(page.getByRole("heading", { name: /AI 负责整理.*你始终保留判断/ })).toBeVisible();
  await expect(page.locator(".showcase-switch-panel-philosophy .showcase-section-kicker svg")).toHaveCount(1);
  await hero.screenshot({ path: testInfo.outputPath("showcase-philosophy-desktop.png"), animations: "disabled" });
  await page.getByRole("tab", { name: "关于" }).click();
  await expect(page.getByRole("heading", { name: /让每一次学习.*都有迹可循/ })).toBeVisible();
  await expect(page.locator(".showcase-switch-panel-about .showcase-section-kicker svg")).toHaveCount(1);
  await hero.screenshot({ path: testInfo.outputPath("showcase-about-desktop.png"), animations: "disabled" });
  await expect(knowledgeField).toHaveCSS("background-image", "none");
  await page.getByRole("button", { name: "开启背景动效" }).click();
  await expect(knowledgeField).toHaveAttribute("data-motion-mode", "on");
  await expect.poll(() => knowledgeField.getAttribute("data-motion-quality")).toMatch(/high|balanced/);
  expect(await page.evaluate(() => localStorage.getItem("zhijing-hero-motion-v1"))).toBe("on");

  await page.getByRole("button", { name: "进入知径", exact: true }).first().click();
  await page.waitForTimeout(140);
  await page.locator(".auth-stage").screenshot({ path: testInfo.outputPath("auth-stage-gradient-transition.png") });
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".auth-stage-cosmos, .auth-stage-seam, .auth-stage-gateway-copy")).toHaveCount(0);
  await expect(page.locator(".auth-stage-transition-layer")).toHaveCount(1);
  await expect(page.locator(".auth-stage-backdrop")).toHaveCSS("background-image", /linear-gradient/);
  await expect(page.locator(".auth-card")).toHaveClass(/showcase-glass/);
  const authPanel = await page.locator(".auth-stage-shell").boundingBox();
  expect(authPanel).not.toBeNull();
  expect(authPanel!.width).toBeLessThanOrEqual(1280 * .54);
  expect(authPanel!.x).toBeGreaterThanOrEqual(1280 * .42);
  await expect(page.getByText("登录后继续管理你的知识图谱与学习对话。", { exact: true })).toBeVisible();
  await expect(page.getByLabel("邮箱")).toHaveValue("test@example.com");
  await expect(page.getByLabel("密码")).toHaveValue("12345678");
  const submit = page.getByRole("dialog").getByRole("button", { name: "登录", exact: true });
  await expect(submit).toHaveClass(/primary-sweep-action/);
  await expect(submit).toHaveClass(/motion-sweep-primary/);
  await page.locator(".auth-stage-shell").screenshot({ path: testInfo.outputPath("auth-stage-desktop.png"), animations: "disabled" });
  await page.getByRole("textbox", { name: "邮箱" }).fill("demo@example.com");
  await page.getByLabel("密码").fill("demo-only1");
  await page.getByRole("dialog").getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("邮箱或密码不正确");
  expect(runtimeErrors).toEqual([]);
});

test("a saved motion preference survives returning to the login showcase", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("zhijing-current-user-v1", JSON.stringify({
      id: "local-returning-user",
      email: "returning@example.com",
      name: "回访用户",
    }));
    localStorage.setItem("zhijing-hero-motion-v1", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "个人账户详情" }).click();
  await page.getByRole("button", { name: "登录 / 切换账户" }).click();
  await expect(page).toHaveURL(/\/login$/);

  const knowledgeField = page.locator(".showcase-knowledge-field");
  await expect(knowledgeField).toHaveAttribute("data-motion-mode", "off");
  await expect(knowledgeField).toHaveAttribute("data-motion-quality", "static");
  await expect(page.getByRole("button", { name: "开启背景动效" })).toBeVisible();
});

test("login motion respects reduced-motion and narrow screens", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await expect(page.locator(".showcase-knowledge-field")).toHaveAttribute("data-motion-quality", "static");
  await expect(page.getByRole("button", { name: "开启背景动效" })).toBeVisible();
  const pageWidth = await page.locator(".login-showcase-page").evaluate((element) => element.scrollWidth);
  expect(pageWidth).toBeLessThanOrEqual(390);
  await page.locator(".showcase-hero").screenshot({ path: testInfo.outputPath("showcase-product-mobile.png"), animations: "disabled" });
  await expect(page.getByRole("tab", { name: "功能" })).toBeVisible();
  await page.getByRole("tab", { name: "功能" }).click();
  await expect(page.getByText("消化历史对话", { exact: true })).toBeVisible();
  const pageHeight = await page.locator("body").evaluate((element) => element.scrollHeight);
  expect(pageHeight).toBeLessThanOrEqual(844);
  await page.locator(".showcase-hero").screenshot({ path: testInfo.outputPath("showcase-features-mobile.png"), animations: "disabled" });
  await page.getByRole("tab", { name: "主页" }).click();
  await page.locator(".showcase-hero-enter").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".login-submit")).toHaveClass(/motion-sweep/);
  await expect(page.locator(".login-submit")).toHaveCSS("transition-duration", "0s");
  const dialogWidth = await page.getByRole("dialog").evaluate((element) => element.scrollWidth);
  expect(dialogWidth).toBeLessThanOrEqual(390);
  await page.locator(".auth-stage-shell").screenshot({ path: testInfo.outputPath("auth-stage-mobile.png"), animations: "disabled" });
});
