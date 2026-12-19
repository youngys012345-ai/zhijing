import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { evaluateDigestQuality, isDigestQualityDataset, selectDigestQualityCases } from "../app/lib/digest-quality.ts";
import type { DigestCandidate } from "../app/lib/conversation-digestion.ts";

const datasetPath = resolve(process.argv[2] ?? "tests/fixtures/digest-quality-gold.json");
const predictionsPath = process.argv[3] ? resolve(process.argv[3]) : "";
const splitIndex = process.argv.indexOf("--split");
const split = splitIndex >= 0 ? process.argv[splitIndex + 1] ?? "all" : "all";
if (split !== "all" && split !== "development" && split !== "calibration" && split !== "holdout") throw new Error("--split 只支持 all、development、calibration 或 holdout");
if (!predictionsPath) {
  console.error("用法：pnpm quality:evaluate <质量集.json> <模型候选结果.json>");
  console.error("候选结果格式：{ \"case-id\": DigestCandidate[] }");
  process.exit(2);
}

const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as unknown;
if (!isDigestQualityDataset(dataset)) throw new Error("质量集格式无效");
const predictions = JSON.parse(readFileSync(predictionsPath, "utf8")) as Record<string, DigestCandidate[]>;
const selectedDataset = selectDigestQualityCases(dataset, split);
if (!selectedDataset.cases.length) throw new Error(`所选 ${split} 分组没有质量样本`);
const report = evaluateDigestQuality(selectedDataset, predictions);
console.log(JSON.stringify(report, null, 2));

if (!report.release.passed) process.exitCode = 1;

