import { expect, test } from "@playwright/test";

test("initial workspace does not fetch OCR or PDF rendering chunks", async ({ page }) => {
  const scriptUrls: string[] = [];
  page.on("response", (response) => {
    const contentType = response.headers()["content-type"] ?? "";
    if (response.request().resourceType() === "script" || contentType.includes("javascript")) scriptUrls.push(response.url());
  });

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  const heavyDocumentScripts = scriptUrls.filter((url) => /pdfjs|tesseract|browser-document-ocr/i.test(url));
  expect(heavyDocumentScripts, `首屏不应请求文档 OCR/PDF 重模块：${heavyDocumentScripts.join(", ")}`).toEqual([]);
  expect(scriptUrls.some((url) => /\/page-[^/]+\.js(?:\?|$)/.test(url))).toBe(true);
});

