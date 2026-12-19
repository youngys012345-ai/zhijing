import { readFile, stat } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";

const manifestPath = resolve("dist/client/.vite/manifest.json");
const chunksRoot = resolve("dist/client");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const pageEntry = manifest["app/page.tsx"];

if (!pageEntry) throw new Error("生产构建清单中缺少 app/page.tsx，请先执行 build。");

const staticFiles = new Set();

const collectStaticFiles = async (key) => {
  const entry = manifest[key];
  if (!entry || staticFiles.has(entry.file)) return;
  staticFiles.add(entry.file);
  for (const importedKey of entry.imports ?? []) await collectStaticFiles(importedKey);
};

await collectStaticFiles("app/page.tsx");

const metrics = [];
for (const file of staticFiles) {
  const buffer = await readFile(resolve(chunksRoot, file));
  metrics.push({ file, rawBytes: buffer.byteLength, gzipBytes: gzipSync(buffer).byteLength });
}

const pageBuffer = await readFile(resolve(chunksRoot, pageEntry.file));
const pageMetric = {
  file: pageEntry.file,
  rawBytes: (await stat(resolve(chunksRoot, pageEntry.file))).size,
  gzipBytes: gzipSync(pageBuffer).byteLength,
};
const staticRawBytes = metrics.reduce((total, item) => total + item.rawBytes, 0);
const staticGzipBytes = metrics.reduce((total, item) => total + item.gzipBytes, 0);
const forbiddenInitialPatterns = [/pdfjs/i, /tesseract/i, /browser-document-ocr/i];
const forbiddenInitialFiles = [...staticFiles].filter((file) => forbiddenInitialPatterns.some((pattern) => pattern.test(file)));
const dynamicFiles = Object.entries(manifest)
  .filter(([, entry]) => entry.isDynamicEntry)
  .map(([key, entry]) => ({ key, file: entry.file }));

const limits = {
  pageRawBytes: 700 * 1024,
  pageGzipBytes: 205 * 1024,
  staticGzipBytes: 380 * 1024,
};

const formatKib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;
console.log(`工作台页面：${formatKib(pageMetric.rawBytes)} raw / ${formatKib(pageMetric.gzipBytes)} gzip`);
console.log(`工作台静态闭包：${formatKib(staticRawBytes)} raw / ${formatKib(staticGzipBytes)} gzip，${staticFiles.size} 个 chunk`);
console.log(`动态入口：${dynamicFiles.map((item) => `${item.key} → ${item.file}`).join("；")}`);

const failures = [];
if (pageMetric.rawBytes > limits.pageRawBytes) failures.push(`工作台页面 raw 超过 ${formatKib(limits.pageRawBytes)}`);
if (pageMetric.gzipBytes > limits.pageGzipBytes) failures.push(`工作台页面 gzip 超过 ${formatKib(limits.pageGzipBytes)}`);
if (staticGzipBytes > limits.staticGzipBytes) failures.push(`工作台静态闭包 gzip 超过 ${formatKib(limits.staticGzipBytes)}`);
if (forbiddenInitialFiles.length) failures.push(`OCR/PDF 重模块进入静态闭包：${forbiddenInitialFiles.join(", ")}`);

if (failures.length) {
  console.error(failures.map((item) => `- ${item}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log("Bundle 门禁通过：重型文档能力保持按需加载，当前体积未超过基线预算。");
}

