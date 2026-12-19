import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { POST } from "../app/api/knowledge-assets/analyze/route.ts";
import { isVisualQualityDataset } from "../app/lib/visual-quality.ts";
import { repairMissingVisualNodeSuggestion, shouldExtractVisualRelations, type VisualKnowledgeAnalysis, type VisualAnalysisStage } from "../app/lib/visual-knowledge-analysis.ts";

const argumentsList = process.argv.slice(2);
const datasetPath = resolve(argumentsList.find((item) => !item.startsWith("--")) ?? "tests/fixtures/visual-quality-pdf-v1.json");
const outputArgument = argumentsList.find((item) => item.startsWith("--output="))?.slice("--output=".length);
const outputPath = resolve(outputArgument || "tmp/visual-quality/predictions-deepseek-v1.json");
const limit = Number(argumentsList.find((item) => item.startsWith("--limit="))?.slice("--limit=".length) || "0");
const concurrency = Math.max(1, Math.min(3, Number(argumentsList.find((item) => item.startsWith("--concurrency="))?.slice("--concurrency=".length) || "2")));
const refreshRelations = argumentsList.includes("--refresh-relations");
const augmentRelations = argumentsList.includes("--augment-relations") || refreshRelations;
const repairNodes = argumentsList.includes("--repair-nodes");
const selectedIds = new Set((argumentsList.find((item) => item.startsWith("--ids="))?.slice("--ids=".length) ?? "").split(",").map((item) => item.trim()).filter(Boolean));

function loadLocalSecrets() {
  const path = resolve(".dev.vars");
  if (!existsSync(path)) return;
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}

function dataUrl(path: string) {
  const mime = extname(path).toLocaleLowerCase() === ".webp" ? "image/webp" : extname(path).toLocaleLowerCase() === ".jpg" || extname(path).toLocaleLowerCase() === ".jpeg" ? "image/jpeg" : "image/png";
  return `data:${mime};base64,${readFileSync(path).toString("base64")}`;
}

function persist(predictions: Record<string, VisualKnowledgeAnalysis>) {
  mkdirSync(dirname(outputPath), { recursive: true });
  const temporaryPath = `${outputPath}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(predictions, null, 2)}\n`, "utf8");
  renameSync(temporaryPath, outputPath);
}

function persistErrors(errors: Record<string, string>) {
  mkdirSync(dirname(errorsPath), { recursive: true });
  writeFileSync(errorsPath, `${JSON.stringify(errors, null, 2)}\n`, "utf8");
}

loadLocalSecrets();
process.env.VISUAL_RELATION_DIRECTION_REVIEW = argumentsList.includes("--verify-directions") ? "true" : "false";
process.env.DEMO_AUTH_ENABLED = "false";
const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as unknown;
if (!isVisualQualityDataset(dataset)) throw new Error(`视觉质量集格式无效：${datasetPath}`);
if (!process.env.DEEPSEEK_API_KEY?.trim()) throw new Error("未找到管理员 DeepSeek 配置。");

const existing = existsSync(outputPath) ? JSON.parse(readFileSync(outputPath, "utf8")) as Record<string, VisualKnowledgeAnalysis> : {};
const errorsPath = outputPath.replace(/\.json$/u, ".errors.json");
const errors = existsSync(errorsPath) ? JSON.parse(readFileSync(errorsPath, "utf8")) as Record<string, string> : {};
if (repairNodes) {
  let changed = 0;
  for (const item of dataset.cases) {
    const prediction = existing[item.id];
    if (!prediction) continue;
    const repaired = repairMissingVisualNodeSuggestion(prediction, item.candidateNodes);
    if (JSON.stringify(repaired.suggestedNodes) !== JSON.stringify(prediction.suggestedNodes)) changed += 1;
    existing[item.id] = repaired;
  }
  persist(existing);
  console.log(`已本地重算 ${Object.keys(existing).length} 例挂载建议，变更 ${changed} 例。`);
  process.exit(0);
}
const eligible = dataset.cases.filter((item) => item.approval === "approved"
  && item.outboundApproved
  && item.provenance === "user-authorized-real"
  && (!selectedIds.size || selectedIds.has(item.id))
  && (augmentRelations ? existing[item.id] && shouldExtractVisualRelations(existing[item.id]) && (refreshRelations || !existing[item.id].relations.length) : !existing[item.id]));
if (selectedIds.size) {
  const unknownIds = [...selectedIds].filter((id) => !dataset.cases.some((item) => item.id === id));
  if (unknownIds.length) throw new Error(`视觉质量集不存在这些样本：${unknownIds.join(", ")}`);
}
const cases = limit > 0 ? eligible.slice(0, limit) : eligible;
let cursor = 0;
let completed = 0;

async function runCase(item: (typeof cases)[number]) {
  const imagePath = resolve(item.imagePath);
  if (!existsSync(imagePath)) throw new Error(`${item.id} 缺少页面图片：${imagePath}`);
  const stage: VisualAnalysisStage = augmentRelations ? "relate" : "analyze";
  let lastError = "图片分析失败";
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const response = await POST(new Request("http://local.test/api/knowledge-assets/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        consent: true,
        stage,
        providerId: "deepseek",
        modelId: "deepseek-flash",
        image: { name: `${item.source.documentName} · 第 ${item.source.pageNumber} 页`, dataUrl: dataUrl(imagePath) },
        candidateNodes: item.candidateNodes,
      }),
    }));
    const payload = await response.json() as { analysis?: VisualKnowledgeAnalysis; error?: string; code?: string };
    if (response.ok && payload.analysis) {
      existing[item.id] = augmentRelations
        ? { ...existing[item.id], relations: payload.analysis.relations, warnings: Array.from(new Set([...existing[item.id].warnings, ...payload.analysis.warnings])) }
        : payload.analysis;
      delete errors[item.id];
      persistErrors(errors);
      completed += 1;
      persist(existing);
      console.log(augmentRelations
        ? `[${completed}/${cases.length}] ${item.id} · relations=${payload.analysis.relations.length}`
        : `[${completed}/${cases.length}] ${item.id} · useful=${payload.analysis.useful} · nodes=${payload.analysis.suggestedNodes.map((node) => node.nodeId).join(",") || "-"}`);
      return;
    }
    lastError = `${payload.code ?? response.status} ${payload.error ?? "图片分析失败"}`;
    if (attempt < 2) console.warn(`${item.id} 第 ${attempt} 次失败，正在重试：${lastError}`);
  }
  errors[item.id] = lastError;
  persistErrors(errors);
  completed += 1;
  console.error(`[${completed}/${cases.length}] ${item.id} · FAILED · ${lastError}`);
}

async function worker() {
  while (cursor < cases.length) {
    const item = cases[cursor];
    cursor += 1;
    await runCase(item);
  }
}

console.log(`视觉质量回归：待运行 ${cases.length} 例，已缓存 ${Object.keys(existing).length} 例，并发 ${concurrency}。`);
await Promise.all(Array.from({ length: Math.min(concurrency, cases.length || 1) }, () => worker()));
console.log(`预测已保存：${outputPath}`);
