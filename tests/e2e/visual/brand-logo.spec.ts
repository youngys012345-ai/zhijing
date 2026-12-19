import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";

test("官方知径标志覆盖产品品牌触点并保持清晰", async ({ page }, testInfo) => {
  await page.route("**/api/chat", (route) => route.fulfill({
    status: 200,
    contentType: "application/x-ndjson",
    body: `${JSON.stringify({ type: "content", text: "沿着知识路径继续学习。" })}\n`,
  }));

  await page.goto("/");
  await expect(page.locator('link[rel="icon"][href="/brand/zhijing-app-icon-64.png"]')).toHaveCount(1);
  await expect(page.locator('link[rel="shortcut icon"]')).toHaveAttribute("href", "/brand/zhijing-mark-editable.svg?v=20260921-2");
  await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute("href", "/brand/zhijing-mark-editable.svg?v=20260921-2");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/zhijing-logo-180.png");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /zhijing-social-card\.png$/);
  for (const path of ["/brand/zhijing-app-icon-64.png", "/brand/zhijing-app-icon-512.png", "/favicon.ico", "/brand/zhijing-horizontal.png", "/brand/zhijing-social-card.png", "/brand/zhijing-mark-editable.svg", "/brand/zhijing-wordmark-editable.svg"]) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toMatch(path.endsWith(".ico") ? /image\/x-icon|image\/vnd\.microsoft\.icon/ : path.endsWith(".svg") ? /image\/svg\+xml/ : /image\/png/);
  }

  const brandPixels = await page.evaluate(async () => {
    const image = new window.Image();
    image.src = "/brand/zhijing-app-icon-512.png";
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0, 128, 128);
    const pixels = context.getImageData(0, 0, 128, 128).data;
    let navy = 0;
    let orange = 0;
    let transparent = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const [red, green, blue] = [pixels[index], pixels[index + 1], pixels[index + 2]];
      if (pixels[index + 3] === 0) transparent += 1;
      if (blue > green && green > red && blue - red > 45) navy += 1;
      if (red > 190 && green > 90 && blue < 90) orange += 1;
    }
    return { width: image.naturalWidth, height: image.naturalHeight, navy, orange, transparent, cornerAlpha: pixels[3] };
  });
  expect(brandPixels).toMatchObject({ width: 512, height: 512 });
  expect(brandPixels.navy).toBeGreaterThan(2_000);
  expect(brandPixels.orange).toBeGreaterThan(2_000);
  expect(brandPixels.transparent).toBeGreaterThan(4_000);
  expect(brandPixels.cornerAlpha).toBe(0);

  const workspaceLockup = page.locator(".workspace-brand-lockup:visible").first();
  await expect(workspaceLockup).toBeVisible();
  await expect(workspaceLockup).toHaveAttribute("role", "img");
  const workspaceMark = workspaceLockup.locator("svg.brand-logo-mark[data-brand-mark]");
  await expect(workspaceMark).toBeVisible();
  await expect(workspaceMark.locator('[data-logo-part="node-left"]')).toHaveCSS("fill", "rgb(21, 156, 175)");
  await expect(workspaceMark.locator('[data-logo-part="node-right"]')).toHaveCSS("fill", "rgb(242, 163, 26)");
  await expect(workspaceMark).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await workspaceMark.evaluate((mark) => mark.style.setProperty("--zhijing-node-left", "#d946ef"));
  await expect(workspaceMark.locator('[data-logo-part="node-left"]')).toHaveCSS("fill", "rgb(217, 70, 239)");
  const workspaceWordmark = workspaceLockup.locator("svg.brand-logo-wordmark[data-brand-wordmark]");
  await expect(workspaceWordmark).toBeVisible();
  await expect(workspaceWordmark.locator('[data-wordmark-part="knowledge"]')).toBeVisible();
  await expect(workspaceWordmark.locator('[data-wordmark-part="path"]')).toBeVisible();
  await expect(workspaceWordmark).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await workspaceWordmark.evaluate((wordmark) => wordmark.style.setProperty("--zhijing-word-knowledge-start", "#8b5cf6"));
  await expect(workspaceWordmark.locator("linearGradient").first().locator("stop").first()).toHaveCSS("stop-color", "rgb(139, 92, 246)");
  const workbenchImage = testInfo.outputPath("official-workbench-lockup.png");
  await page.locator(".workspace-shell").screenshot({ path: workbenchImage, animations: "disabled" });

  const railLogo = page.locator(".rail-brand img");
  await expect(railLogo).toHaveCount(0);
  const railImage = testInfo.outputPath("official-rail-logo.png");
  await page.getByRole("complementary", { name: "全局导航" }).screenshot({ path: railImage, animations: "disabled" });

  await page.goto("/login");
  const loginLogo = page.locator(".showcase-nav .brand-logo-lockup");
  await expect(loginLogo).toBeVisible();
  await expect(loginLogo.locator("svg.brand-logo-mark[data-brand-mark]")).toBeVisible();
  await expect(loginLogo.locator("svg.brand-logo-wordmark[data-brand-wordmark]")).toBeVisible();
  const loginImage = testInfo.outputPath("official-login-lockup.png");
  await page.locator(".login-showcase-page").screenshot({ path: loginImage, animations: "disabled" });

  const manifestPath = testInfo.outputPath("visual-check.json");
  await writeFile(manifestPath, JSON.stringify({
    images: [workbenchImage, railImage, loginImage],
    criteria: [
      "图标使用透明背景的可编辑 SVG，蓝绿渐变、金色星点与知识节点结构清晰",
      "横版标志在知识库顶部和登录页中完整可读，中文字标比例未拉伸",
      "浏览器与工作台运行时图标保持透明",
      "图形标与中文字标颜色均可由 CSS 变量覆盖",
      "品牌资产覆盖浏览器图标、Apple 图标和社交分享预览",
    ],
  }, null, 2));
  console.log(`VISUAL_CHECK_MANIFEST=${manifestPath}`);
});
