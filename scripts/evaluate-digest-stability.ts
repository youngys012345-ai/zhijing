import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { evaluateDigestQualityStability, isDigestQualityDataset, selectDigestQualityCases } from "../app/lib/digest-quality.ts";
import type { DigestCandidate } from "../app/lib/conversation-digestion.ts";

const args = process.argv.slice(2);
const splitIndex = args.indexOf("--split");
const split = splitIndex >= 0 ? args[splitIndex + 1] ?? "all" : "all";
if (split !== "all" && split !== "development" && split !== "holdout") throw new Error("--split 只支持 all、development 或 holdout");
const positional = args.filter((_, index) => index !== splitIndex && index !== splitIndex + 1);
if (positional.length < 3) {
  console.error("用法：pnpm quality:stability <质量集.json> <第1轮结果.json> <第2轮结果.json> [...更多轮] [--split development|holdout|all]");
  process.exit(2);
}

const dataset = JSON.parse(readFileSync(resolve(positional[0]), "utf8")) as unknown;
if (!isDigestQualityDataset(dataset)) throw new Error("质量集格式无效");
const predictionRuns = positional.slice(1).map((path) => JSON.parse(readFileSync(resolve(path), "utf8")) as Record<string, DigestCandidate[]>);
const selectedDataset = selectDigestQualityCases(dataset, split);
if (!selectedDataset.cases.length) throw new Error(`所选 ${split} 分组没有质量样本`);
console.log(JSON.stringify(evaluateDigestQualityStability(selectedDataset, predictionRuns), null, 2));
