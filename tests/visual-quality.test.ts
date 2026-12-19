import test from "node:test";
import assert from "node:assert/strict";
import { evaluateVisualQuality, isVisualQualityDataset, type VisualQualityDataset } from "../app/lib/visual-quality.ts";

const dataset: VisualQualityDataset = {
  schemaVersion: 1,
  title: "视觉知识质量契约样本",
  cases: [{
    id: "diagram-1", split: "development", provenance: "synthetic-contract", approval: "approved", outboundApproved: false,
    imagePath: "fixtures/diagram-1.png", source: { documentName: "contract.pdf", pageNumber: 1 }, imageType: "diagram",
    candidateNodes: [{ id: "kv", title: "KV Cache" }, { id: "serving", title: "推理服务" }],
    gold: {
      useful: true,
      suggestedNodeIds: ["kv"],
      relations: [{ source: "逻辑块", target: "物理块", type: "映射", typeAliases: ["maps_to"] }],
      relationsExhaustive: true,
      relationScope: { description: "逻辑块到物理块的映射区域。", endpoints: [{ name: "逻辑块" }, { name: "物理块" }] },
      ocrTerms: ["block table"],
    },
  }],
};

test("visual quality dataset validates explicit approval and unique case ids", () => {
  assert.equal(isVisualQualityDataset(dataset), true);
  assert.equal(isVisualQualityDataset({ ...dataset, cases: [...dataset.cases, dataset.cases[0]] }), false);
});

test("visual relation scoring accepts explicit aliases, filters out-of-scope detail and matches one-to-one", () => {
  const report = evaluateVisualQuality(dataset, {
    "diagram-1": {
      stage: "analyze", useful: true, relevanceScore: .95, imageType: "diagram", caption: "块表", altText: "逻辑块映射物理块", summary: "块映射", ocrText: "BLOCK TABLE",
      visualFacts: ["图中有箭头"], entities: [], relations: [
        { source: "逻辑块", target: "物理块", type: "maps_to", evidence: "明确箭头" },
        { source: "页脚", target: "版权声明", type: "包含", evidence: "页脚文字" },
      ], suggestedNodes: [{ nodeId: "kv", confidence: .92, reason: "直接对应" }], warnings: [],
    },
  });
  assert.equal(report.relations.truePositive, 1);
  assert.equal(report.relations.predicted, 1);
  assert.equal(report.relations.precision, 1);
});

test("exhaustive relation cases must declare a finite endpoint scope", () => {
  const invalid = structuredClone(dataset);
  delete invalid.cases[0]!.gold.relationScope;
  assert.equal(isVisualQualityDataset(invalid), false);
});

test("visual quality report scores attachment, relation, OCR and keeps real-image release gate closed", () => {
  const report = evaluateVisualQuality(dataset, {
    "diagram-1": {
      stage: "analyze", useful: true, relevanceScore: .95, imageType: "diagram", caption: "块表", altText: "逻辑块映射物理块", summary: "块映射", ocrText: "BLOCK TABLE",
      visualFacts: ["图中有箭头"], entities: [], relations: [{ source: "逻辑块", target: "物理块", type: "maps_to", evidence: "明确箭头" }], suggestedNodes: [{ nodeId: "kv", confidence: .92, reason: "直接对应" }], warnings: [],
    },
  });
  assert.equal(report.usefulnessAccuracy, 1);
  assert.equal(report.nodeAttachment.f1, 1);
  assert.equal(report.relations.f1, 1);
  assert.equal(report.keyRelations.recall, 1);
  assert.equal(report.ocrTermRecall, 1);
  assert.equal(report.release.passed, false);
  assert.match(report.release.blockers[0], /不足 30 张/u);
  assert.match(report.release.blockers[1], /holdout/u);
  assert.match(report.release.blockers[2], /穷举标注关系/u);
});
