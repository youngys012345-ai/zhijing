import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(".");
const goldPath = resolve(root, "tests/fixtures/digest-quality-gold.json");
const publicGoldPath = resolve(root, "public/digest-quality-gold.json");
const publicPredictionsPath = resolve(root, "public/digest-quality-deepseek-r1-release.json");
const holdoutPredictionsPath = resolve(root, ".audit/digest-quality-holdout-deepseek-v8.json");

const gold = JSON.parse(readFileSync(goldPath, "utf8"));
const existingPredictions = JSON.parse(readFileSync(publicPredictionsPath, "utf8"));
const holdoutPredictions = JSON.parse(readFileSync(holdoutPredictionsPath, "utf8"));
const predictions = { ...existingPredictions, ...holdoutPredictions };

writeFileSync(publicGoldPath, `${JSON.stringify(gold, null, 2)}\n`);
writeFileSync(publicPredictionsPath, `${JSON.stringify(predictions, null, 2)}\n`);
console.log(`已同步 ${gold.cases.length} 条样本与 ${Object.keys(predictions).length} 组 DeepSeek 候选到人工审核看板。`);
