import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { retrieveKnowledgeContext, type KnowledgeQaDocument, type KnowledgeQaNode } from "../app/lib/knowledge-qa.ts";
import { evaluateKnowledgeQaRetrieval, type KnowledgeQaQualityCase } from "../app/lib/knowledge-qa-quality.ts";

const nodes: KnowledgeQaNode[] = [
  { id: "ai", title: "AI 基础设施" },
  { id: "inference", title: "推理服务", primaryParentId: "ai" },
  { id: "kv", title: "KV Cache 优化", primaryParentId: "inference" },
  { id: "paged", title: "分页注意力（PagedAttention）", primaryParentId: "kv" },
  { id: "continuous", title: "连续批处理", primaryParentId: "inference" },
  { id: "quantization", title: "低比特量化", primaryParentId: "inference" },
  { id: "training", title: "训练基础设施", primaryParentId: "ai" },
  { id: "rag", title: "检索增强生成（RAG）", primaryParentId: "ai", additionalParentIds: ["vector"] },
  { id: "vector", title: "向量数据库", primaryParentId: "rag" },
  { id: "multimodal", title: "多模态模型", primaryParentId: "ai" },
  { id: "clip", title: "视觉语言预训练（CLIP）", primaryParentId: "multimodal" },
];

const card = (summary: string, keyPoints: string[] = [], sourceDocumentIds?: string[]): KnowledgeQaDocument => ({ summary, sections: [], keyPoints, sourceDocumentIds });
const documents: Record<string, KnowledgeQaDocument> = {
  ai: card("AI 基础设施覆盖训练、推理、检索和多模态系统。"),
  inference: card("在线推理服务关注首字延迟、端到端延迟、吞吐和并发之间的权衡。", ["TTFT", "吞吐"]),
  kv: card("KV Cache 复用历史键值，减少自回归解码中的重复计算。"),
  paged: card("PagedAttention 用固定大小分页块和块表映射管理 KV Cache，减少显存碎片。", ["块表映射"], ["paged-paper"]),
  continuous: card("连续批处理也称动态批处理，会在解码步动态加入和移除请求，提高推理吞吐。"),
  quantization: card("低比特量化使用 INT8、INT4 等表示降低模型权重与激活的显存占用。"),
  training: card("训练基础设施使用数据并行和梯度同步；通信带宽可能成为扩展瓶颈。"),
  rag: card("检索增强生成先召回外部证据，再约束生成，以减少无依据回答。"),
  vector: card("向量数据库使用近似近邻搜索召回与查询向量相似的内容。"),
  multimodal: card("多模态模型共同编码和推理图像、文本等多种信息。"),
  clip: card("CLIP 通过图文对比学习目标对齐图像编码器和文本编码器。"),
};

const conversations = [{ id: "paged-chat", title: "分页注意力归档讨论", tags: ["paged"], archived: true, messages: [{ role: "ai" as const, text: "块表把逻辑块映射到离散物理块。" }] }];
const sourceDocuments = [{ id: "paged-paper", name: "PagedAttention 论文笔记.pdf", content: "[第 1 页]\n背景\n\n[第 2 页]\n块表负责逻辑块到物理块的映射。" }];

test("knowledge QA quality set meets the deterministic retrieval gate", async (context) => {
  const cases = JSON.parse(await readFile(new URL("./fixtures/knowledge-qa-quality.json", import.meta.url), "utf8")) as KnowledgeQaQualityCase[];
  assert.equal(cases.length, 30);
  const metrics = evaluateKnowledgeQaRetrieval(cases, (question) => retrieveKnowledgeContext(question, nodes, documents, conversations, sourceDocuments, 8));
  context.diagnostic(`recall@8=${metrics.recallAtK.toFixed(3)} MRR=${metrics.meanReciprocalRank.toFixed(3)} no-match=${metrics.noMatchAccuracy.toFixed(3)} isolation=${metrics.isolationViolations}`);
  assert.equal(metrics.isolationViolations, 0);
  assert.equal(metrics.noMatchAccuracy, 1);
  assert.ok(metrics.recallAtK >= 0.9, `recall@8 ${metrics.recallAtK.toFixed(3)} is below 0.9`);
  assert.ok(metrics.meanReciprocalRank >= 0.85, `MRR ${metrics.meanReciprocalRank.toFixed(3)} is below 0.85`);
});

test("graph relation questions expand only one hop from a strong matched node", () => {
  const results = retrieveKnowledgeContext("推理服务的知识结构包括哪些分支？", nodes, documents, conversations, sourceDocuments, 8);
  const nodeIds = new Set(results.map((result) => result.nodeId));
  assert.equal(nodeIds.has("inference"), true);
  assert.equal(nodeIds.has("kv"), true);
  assert.equal(nodeIds.has("continuous"), true);
  assert.equal(nodeIds.has("quantization"), true);
  assert.equal(nodeIds.has("clip"), false);
});

test("relation retrieval reserves context slots for distinct graph nodes before repeated evidence", () => {
  const results = retrieveKnowledgeContext("分页注意力与推理服务之间是什么关系？", nodes, documents, conversations, sourceDocuments, 3);
  assert.equal(results.length, 3);
  assert.equal(new Set(results.map((result) => result.nodeId)).size, 3);
  assert.equal(results.some((result) => result.nodeId === "paged"), true);
  assert.equal(results.some((result) => result.nodeId === "inference"), true);
});

test("frozen knowledge QA holdout v1 records its first-run metrics without development-set tuning", async (context) => {
  const holdout = JSON.parse(await readFile(new URL("./fixtures/knowledge-qa-holdout-v1.json", import.meta.url), "utf8")) as { status: string; cases: KnowledgeQaQualityCase[] };
  assert.equal(holdout.status, "frozen-before-first-run");
  assert.equal(holdout.cases.length, 12);
  const metrics = evaluateKnowledgeQaRetrieval(holdout.cases, (question) => retrieveKnowledgeContext(question, nodes, documents, conversations, sourceDocuments, 8));
  context.diagnostic(`holdout-v1 recall@8=${metrics.recallAtK.toFixed(3)} MRR=${metrics.meanReciprocalRank.toFixed(3)} no-match=${metrics.noMatchAccuracy.toFixed(3)} isolation=${metrics.isolationViolations}`);
  assert.equal(metrics.isolationViolations, 0);
});
