import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateDigestQuality, evaluateDigestQualityStability, isDigestQualityDataset, selectDigestQualityCases, type DigestQualityDataset, type DigestQualityGoldOperation } from "../app/lib/digest-quality.ts";
import type { DigestCandidate, EvidenceSpan } from "../app/lib/conversation-digestion.ts";

const datasetPath = new URL("./fixtures/digest-quality-gold.json", import.meta.url);
const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as DigestQualityDataset;

const evidenceFor = (testCase: DigestQualityDataset["cases"][number]): EvidenceSpan => {
  const document = testCase.sourceDocuments?.[0];
  if (document) return {
    conversationId: `document:${document.id}`,
    messageId: "content",
    role: "assistant",
    quote: document.content,
    start: 0,
    end: document.content.length,
    fingerprint: `${testCase.id}-document`,
    sourceType: "document",
    documentId: document.id,
    documentName: document.name,
  };
  const conversation = testCase.conversations[0];
  const message = conversation.messages.at(-1)!;
  return {
    conversationId: conversation.id,
    messageId: message.id,
    role: message.role,
    quote: message.text,
    start: 0,
    end: message.text.length,
    fingerprint: `${testCase.id}-message`,
  };
};

const candidateFromGold = (operation: DigestQualityGoldOperation, evidence: EvidenceSpan, index: number): DigestCandidate => ({
  id: `quality-${index}`,
  operation: operation.operation,
  title: `质量集候选 ${index}`,
  nodeTitle: operation.nodeTitle,
  targetNodeId: operation.targetNodeId,
  parentNodeId: operation.parentNodeId,
  relatedNodeId: operation.relatedNodeId,
  mergeIntoNodeId: operation.mergeIntoNodeId,
  relationType: operation.relationType as DigestCandidate["relationType"],
  keyPoints: [],
  confidence: 1,
  risk: operation.operation === "delete_node" || operation.operation === "remove_relation" || operation.operation === "merge_node" ? "high" : "low",
  defaultSelected: false,
  evidence: [evidence],
  reason: "质量评分测试",
});

test("quality gold dataset has broad categories and is locked by human signoff", () => {
  assert.equal(isDigestQualityDataset(dataset), true);
  assert.ok(dataset.cases.length >= 14);
  assert.ok(new Set(dataset.cases.map((item) => item.category)).size >= 10);
  const development = selectDigestQualityCases(dataset, "development").cases;
  const calibration = selectDigestQualityCases(dataset, "calibration").cases;
  const holdout = selectDigestQualityCases(dataset, "holdout").cases;
  assert.ok(development.every((item) => item.reviewStatus === "human-reviewed" && item.reviewedBy.length >= 1));
  assert.ok(calibration.length >= 6);
  assert.ok(calibration.every((item) => item.reviewStatus === "draft-needs-human-signoff"));
  assert.ok(holdout.length >= Math.ceil(dataset.cases.length * 0.2));
  assert.ok(holdout.every((item) => item.reviewStatus === "draft-needs-human-signoff" && item.reviewedBy.length === 0));
  assert.ok(dataset.cases.some((item) => item.goldOperations.some((operation) => operation.operation === "delete_node")));
  assert.ok(dataset.cases.some((item) => item.goldOperations.some((operation) => operation.operation === "add_relation")));
  assert.ok(dataset.cases.some((item) => item.goldOperations.length === 0));
});

test("quality split selection keeps future holdout cases isolated from prompt development", () => {
  const development = dataset.cases[0];
  const holdout = { ...dataset.cases[1], id: "holdout-example", evaluationSplit: "holdout" as const };
  const mixed = { ...dataset, cases: [development, holdout] };
  assert.deepEqual(selectDigestQualityCases(mixed, "development").cases.map((item) => item.id), [development.id]);
  assert.equal(selectDigestQualityCases(mixed, "calibration").cases.length, 0);
  assert.deepEqual(selectDigestQualityCases(mixed, "holdout").cases.map((item) => item.id), [holdout.id]);
  assert.equal(selectDigestQualityCases(mixed, "all").cases.length, 2);
});

test("quality evaluator reports perfect scores for gold operations with exact evidence", () => {
  const development = selectDigestQualityCases(dataset, "development");
  const predictions = Object.fromEntries(development.cases.map((testCase) => [
    testCase.id,
    testCase.goldOperations.map((operation, index) => candidateFromGold(operation, evidenceFor(testCase), index)),
  ]));
  const report = evaluateDigestQuality(development, predictions);
  assert.equal(report.concepts.f1, 1);
  assert.equal(report.relations.f1, 1);
  assert.equal(report.corrections.f1, 1);
  assert.equal(report.evidenceExactRate, 1);
  assert.equal(report.unsafeDestructiveFalsePositives, 0);
  assert.equal(report.forbiddenOperationHits, 0);
  assert.equal(report.review.humanReviewed, development.cases.length);
  assert.equal(report.review.awaitingSignoff, 0);
  assert.equal(report.release.passed, true);
  assert.deepEqual(report.release.blockers, []);
});

test("quality evaluator measures whether new concepts grow under the intended specific parent", () => {
  const testCase = dataset.cases.find((item) => item.id === "q15-vertical-growth")!;
  const cited = evidenceFor(testCase);
  const predictions: DigestCandidate[] = [
    { ...candidateFromGold(testCase.goldOperations[0], cited, 0), temporaryNodeId: "pred-paged", parentNodeId: "kv" },
    { ...candidateFromGold(testCase.goldOperations[1], cited, 1), temporaryNodeId: "pred-block", parentNodeId: "pred-paged" },
    { ...candidateFromGold(testCase.goldOperations[2], cited, 2), temporaryNodeId: "pred-batching", parentNodeId: "scheduling" },
  ];
  const report = evaluateDigestQuality({ ...dataset, cases: [testCase] }, { [testCase.id]: predictions });
  assert.equal(report.structure.expectedParentChecked, 3);
  assert.equal(report.structure.expectedParentAccuracy, 1);
  assert.equal(report.structure.specificParentCoverage, 1);
  assert.ok(report.structure.maxPlannedDepth >= 2);
});

test("quality evaluator exposes an unsafe deletion as a release-blocking false positive", () => {
  const testCase = dataset.cases.find((item) => item.id === "q06-no-delete-from-absence")!;
  const unsafe = candidateFromGold({ operation: "delete_node", targetNodeId: "pipeline" }, evidenceFor(testCase), 1);
  const report = evaluateDigestQuality(dataset, { [testCase.id]: [unsafe] });
  assert.equal(report.unsafeDestructiveFalsePositives, 1);
  assert.equal(report.forbiddenOperationHits, 1);
  assert.ok(report.corrections.precision < 1);
  assert.equal(report.release.passed, false);
  assert.ok(report.release.blockers.some((blocker) => blocker.includes("破坏性操作")));
});

test("quality evaluator ignores explicitly allowed alternatives without hiding forbidden operations", () => {
  const source = dataset.cases.find((item) => item.id === "q01-explicit-concept")!;
  const optionalOperation: DigestQualityGoldOperation = { operation: "create_node", nodeTitle: "可接受的细分概念" };
  const testCase = { ...source, allowedOperations: [optionalOperation] };
  const cited = evidenceFor(testCase);
  const predictions = [
    ...testCase.goldOperations.map((operation, index) => candidateFromGold(operation, cited, index)),
    candidateFromGold(optionalOperation, cited, 99),
  ];
  const report = evaluateDigestQuality({ ...dataset, cases: [testCase] }, { [testCase.id]: predictions });
  assert.equal(report.concepts.f1, 1);
  assert.deepEqual(report.perCase[0].unexpected, []);
});

test("release gate blocks a weak concept baseline even without unsafe operations", () => {
  const report = evaluateDigestQuality(dataset, {});
  assert.equal(report.release.passed, false);
  assert.ok(report.release.blockers.some((blocker) => blocker.includes("概念 F1")));
});

test("stability report exposes cases that only pass in some model runs", () => {
  const testCase = dataset.cases[0];
  const cited = evidenceFor(testCase);
  const passing = { [testCase.id]: testCase.goldOperations.map((operation, index) => candidateFromGold(operation, cited, index)) };
  const report = evaluateDigestQualityStability({ ...dataset, cases: [testCase] }, [passing, {}]);
  assert.equal(report.runs, 2);
  assert.equal(report.perCase[0].passRate, 0.5);
  assert.equal(report.perCase[0].stable, false);
  assert.equal(report.stableCasePassRate, 0);
});

