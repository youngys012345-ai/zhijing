import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { evaluateVisualQuality, isVisualQualityDataset } from "../app/lib/visual-quality.ts";
import type { VisualKnowledgeAnalysis } from "../app/lib/visual-knowledge-analysis.ts";

const datasetPath = resolve(process.argv[2] ?? "tests/fixtures/visual-quality-contract.json");
const predictionsPath = process.argv[3] ? resolve(process.argv[3]) : "";
if (!predictionsPath) {
  console.error("用法：npm run quality:visual -- <质量集.json> <模型预测.json>");
  process.exit(2);
}
const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as unknown;
if (!isVisualQualityDataset(dataset)) throw new Error("视觉质量集格式无效");
const predictions = JSON.parse(readFileSync(predictionsPath, "utf8")) as Record<string, VisualKnowledgeAnalysis>;
const report = evaluateVisualQuality(dataset, predictions);
console.log(JSON.stringify(report, null, 2));
if (!report.release.passed) process.exitCode = 1;
