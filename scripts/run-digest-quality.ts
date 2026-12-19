import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { evaluateDigestQuality, isDigestQualityDataset, selectDigestQualityCases } from "../app/lib/digest-quality.ts";
import type { DigestCandidate } from "../app/lib/conversation-digestion.ts";

const arg = (name: string, fallback = "") => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] ?? fallback : fallback;
};
const datasetPath = resolve(arg("--dataset", "tests/fixtures/digest-quality-gold.json"));
const outputPath = resolve(arg("--output", ".audit/digest-quality-predictions.json"));
const basePredictionsPath = arg("--base-predictions");
const baseUrl = arg("--base-url", "http://localhost:3001").replace(/\/$/, "");
const providerId = arg("--provider", "deepseek");
const modelId = arg("--model", "deepseek-flash");
const runId = arg("--run-id", `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`).replace(/[^a-z0-9-]/gi, "-").slice(0, 32);
const includeDrafts = process.argv.includes("--include-drafts");
const split = arg("--split", "all");
const caseIds = new Set(arg("--case").split(/[\s,]+/).map((value) => value.trim()).filter(Boolean));
if (split !== "all" && split !== "development" && split !== "calibration" && split !== "holdout") throw new Error("--split 只支持 all、development、calibration 或 holdout");

const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as unknown;
if (!isDigestQualityDataset(dataset)) throw new Error("质量集格式无效");
const selectedDataset = selectDigestQualityCases(dataset, split);
const cases = selectedDataset.cases.filter((item) => (includeDrafts || item.reviewStatus === "human-reviewed")
  && (!caseIds.size || caseIds.has(item.id)));
if (!cases.length) throw new Error("没有已完成人工签字的样本。请先审核质量集，或仅为开发检查显式使用 --include-drafts。");
if (caseIds.size) {
  const missingCaseIds = [...caseIds].filter((id) => !cases.some((item) => item.id === id));
  if (missingCaseIds.length) throw new Error(`找不到可运行的质量样本：${missingCaseIds.join("、")}`);
}

const predictions: Record<string, DigestCandidate[]> = basePredictionsPath
  ? JSON.parse(readFileSync(resolve(basePredictionsPath), "utf8")) as Record<string, DigestCandidate[]>
  : {};
const failures: { id: string; error: string }[] = [];
for (const testCase of cases) {
  try {
    const response = await fetch(`${baseUrl}/api/knowledge-digests/preview`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        // Quality and stability runs must be independent samples rather than
        // accidentally resuming a previous run's successful checkpoint.
        jobId: `digest-quality-${runId}-${testCase.id}`.slice(0, 100),
        conversations: testCase.conversations.map((conversation) => ({
          id: conversation.id,
          title: testCase.category,
          messages: conversation.messages.map((message) => ({ ...message, time: "quality-set" })),
        })),
        sourceDocuments: (testCase.sourceDocuments ?? []).map((document) => ({ ...document, uploadedAt: "quality-set" })),
        knowledge: {
          nodes: (testCase.existingKnowledge ?? []).map((node, index) => ({ ...node, depth: node.primaryParentId ? 1 : 0, position: { x: index * 180, y: 0 }, additionalParentIds: node.additionalParentIds ?? [] })),
          documents: {},
        },
        baseRevision: 0,
        providerId,
        modelId,
      }),
    });
    const payload = await response.json() as {
      candidates?: DigestCandidate[];
      error?: string;
      code?: string;
      warnings?: string[];
      contextStrategy?: { chunks?: number; outputRepairAttempts?: number; outputRepairSuccesses?: number; overflowRetries?: number };
    };
    if (!response.ok || !Array.isArray(payload.candidates)) throw new Error(`${payload.code ? `${payload.code}: ` : ""}${payload.error || "质量抽取失败"}`);
    predictions[testCase.id] = payload.candidates;
    console.log(JSON.stringify({
      caseId: testCase.id,
      candidates: payload.candidates.length,
      contextStrategy: payload.contextStrategy,
      warnings: payload.warnings ?? [],
    }));
  } catch (error) {
    predictions[testCase.id] = [];
    failures.push({ id: testCase.id, error: error instanceof Error ? error.message : "质量抽取失败" });
  }
}

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(predictions, null, 2));
const report = evaluateDigestQuality({ ...dataset, cases }, predictions);
console.log(JSON.stringify(report, null, 2));
if (!report.release.passed) process.exitCode = 1;
if (failures.length) {
  const failurePath = outputPath.replace(/\.json$/i, "-failures.json");
  writeFileSync(failurePath, JSON.stringify(failures, null, 2));
  console.log(`失败样本 ${failures.length} 个，详情已写入 ${failurePath}`);
}
console.log(`候选结果已写入 ${outputPath}`);

