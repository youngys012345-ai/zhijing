import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateEvidenceConfidence,
  applyDigestCandidates,
  buildDigestContextDigest,
  buildDigestPlan,
  buildLocalKnowledgeContext,
  createDigestContextBudget,
  createVerifiedEvidence,
  labelSimilarity,
  mergeDigestExtractions,
  normalizeKnowledgeLabel,
  processDigestChunkAdaptively,
  splitDigestConversations,
  validateOntologyRelation,
  type DigestExtraction,
  type DigestMessage,
} from "../app/lib/conversation-digestion.ts";
import { arrangeMindMapPositions, knowledgeNodeWidth, type KnowledgeNode } from "../app/lib/knowledge-graph-domain.ts";
import { canUndoDigestAudit, restoreDigestAudit, type DigestAuditRecord } from "../app/lib/digest-audit.ts";
import { canResumeDigestJob, interruptRunningDigestJobs, isDigestJobRecord, latestRecoverableDigestJob, type DigestJobRecord } from "../app/lib/digest-job.ts";
import { parseStructuredOutputWithSingleRepair } from "../app/lib/structured-output-repair.ts";
import { resolveDigestContextWindowTokens } from "../app/lib/chat-models.ts";

const message = (id: string, text: string): DigestMessage => ({ conversationId: "conversation-1", messageId: id, role: id === "1" ? "user" : "assistant", text });
const evidence = (source: DigestMessage, quote: string) => createVerifiedEvidence([source], { conversationId: source.conversationId, messageId: source.messageId, quote })!;
const node = (id: string, title: string, primaryParentId?: string): KnowledgeNode => ({ id, title, primaryParentId, additionalParentIds: [], depth: primaryParentId ? 1 : 0, position: { x: 0, y: 0 } });

test("resolves conservative digest context budgets from the selected provider and model", () => {
  assert.equal(resolveDigestContextWindowTokens("deepseek", "deepseek-flash"), 8_192);
  assert.equal(resolveDigestContextWindowTokens("bailian", "qwen3.8-max"), 8_192);
  assert.equal(resolveDigestContextWindowTokens("openrouter", "custom/model", 128_000), 8_192);
  assert.equal(resolveDigestContextWindowTokens("deepseek", "deepseek-flash", 4_096), 4_096);
});

test("normalizes multilingual labels and computes conservative fuzzy similarity", () => {
  assert.equal(normalizeKnowledgeLabel(" Paged-Attention "), "pagedattention");
  assert.equal(labelSimilarity("KV Cache", "KV-Cache"), 1);
  assert.ok(labelSimilarity("推理服务", "推理系统") < 0.86);
});

test("width-aware graph layout keeps single-child edges vertical and sibling cards apart", () => {
  const nodes: KnowledgeNode[] = [
    { ...node("root", "连接模块设计") },
    { ...node("level-1", "连接模块设计的第一级完整标题", "root"), depth: 1 },
    { ...node("level-2-a", "协议", "level-1"), depth: 2 },
    { ...node("level-2-b", "非常长的二级知识节点名称用于验证自适应宽度", "level-1"), depth: 2 },
  ];
  const arranged = arrangeMindMapPositions(nodes);
  const byId = new Map(arranged.map((item) => [item.id, item]));
  const center = (id: string) => byId.get(id)!.position.x + 84;
  assert.equal(center("root"), center("level-1"));

  const left = (id: string) => byId.get(id)!.position.x - (knowledgeNodeWidth(byId.get(id)!.title, byId.get(id)!.depth) - 168) / 2;
  const right = (id: string) => left(id) + knowledgeNodeWidth(byId.get(id)!.title, byId.get(id)!.depth);
  assert.ok(right("level-2-a") + 30 <= left("level-2-b"));
  assert.ok(knowledgeNodeWidth(byId.get("level-1")!.title, 1) > 168);
});

test("knowledge node width expands beyond the former cap for long titles", () => {
  const longTitle = "面向超大规模异构计算集群的分布式训练资源动态调度弹性伸缩容错恢复与性能隔离机制";
  assert.ok(knowledgeNodeWidth(longTitle, 1) > 520);
  assert.ok(knowledgeNodeWidth(longTitle, 2) > 520);
  assert.ok(knowledgeNodeWidth(longTitle, 1) <= 840);
});

test("splits long conversations on message boundaries with bounded overlap", () => {
  const messages = Array.from({ length: 7 }, (_, index) => message(String(index + 1), `第${index + 1}轮：${"知识".repeat(80)}`));
  const chunks = splitDigestConversations([{ id: "conversation-1", title: "测试", messages }], { maxEstimatedTokens: 350, maxMessages: 3, overlapMessages: 1 });
  assert.ok(chunks.length >= 3);
  assert.equal(chunks[0].messages.at(-1)?.messageId, chunks[1].messages[0].messageId);
  assert.ok(chunks.every((chunk) => chunk.messages.length <= 3));
});

test("never mixes unrelated conversations into one extraction chunk", () => {
  const first = { ...message("2", "分页注意力用于管理 KV Cache。"), conversationId: "conversation-a" };
  const second = { ...message("2", "CSS Grid 用于网页布局。"), conversationId: "conversation-b" };
  const chunks = splitDigestConversations([
    { id: "conversation-a", title: "推理", messages: [first] },
    { id: "conversation-b", title: "前端", messages: [second] },
  ], { maxEstimatedTokens: 2_000, maxMessages: 10 });
  assert.equal(chunks.length, 2);
  assert.deepEqual(chunks.map((chunk) => [...new Set(chunk.messages.map((item) => item.conversationId))]), [["conversation-a"], ["conversation-b"]]);
});

test("semantically splits one oversized document instead of sending an overflowing chunk", () => {
  const text = Array.from({ length: 18 }, (_, index) => `第${index + 1}节介绍 PagedAttention 的分页块机制以及对应的显存管理边界。`).join("\n");
  const chunks = splitDigestConversations([{
    id: "document:doc-long",
    title: "长文档",
    messages: [{ conversationId: "document:doc-long", messageId: "content", role: "assistant", text, sourceType: "document", documentId: "doc-long", documentName: "长文档.md" }],
  }], { maxEstimatedTokens: 300, maxMessages: 4, overlapMessages: 0 });
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.estimatedTokens <= 300));
  assert.ok(chunks.flatMap((chunk) => chunk.messages).every((item) => item.originalMessageId === "content" && item.messageId.includes("#part-")));
  const secondBlock = chunks[1].messages[0];
  const quote = secondBlock.text.slice(0, 18);
  const cited = createVerifiedEvidence(chunks[1].messages, { conversationId: secondBlock.conversationId, messageId: secondBlock.messageId, quote });
  assert.equal(cited?.messageId, "content");
  assert.ok((cited?.start ?? 0) > 0);
});

test("allocates a conservative context budget for small user-provided models", () => {
  const budget = createDigestContextBudget(4_096);
  assert.equal(budget.contextWindowTokens, 4_096);
  assert.ok(budget.sourceChunkTokens >= 700);
  assert.ok(budget.outputTokens >= 900);
  assert.ok(budget.sourceChunkTokens + budget.rollingContextTokens + budget.graphContextTokens + budget.outputTokens + budget.safetyTokens + budget.systemAndSchemaTokens < budget.contextWindowTokens);
});

test("builds bounded rolling context without copying evidence text", () => {
  const source = message("2", "PagedAttention 通过分页管理 KV Cache，减少显存碎片。");
  const digest = buildDigestContextDigest([{
    concepts: [{ ref: "paged", title: "PagedAttention", summary: "这段摘要不应进入滚动上下文", keyPoints: [], aliases: ["Paged Attention"], confidence: 0.9, evidence: [evidence(source, "PagedAttention 通过分页管理 KV Cache")] }],
    relations: [],
  }], 80);
  assert.match(digest, /PagedAttention/);
  assert.doesNotMatch(digest, /这段摘要不应进入滚动上下文/);
});

test("sends only relevant local graph candidates into extraction context", () => {
  const source = message("2", "PagedAttention 通过分页块改进 KV Cache 管理。");
  const chunk = splitDigestConversations([{ id: "conversation-1", title: "测试", messages: [source] }], { maxEstimatedTokens: 600 })[0];
  const context = buildLocalKnowledgeContext(chunk, {
    nodes: [node("ai", "AI Infra"), node("kv", "KV Cache", "ai"), node("css", "CSS Grid", "ai"), node("cook", "意大利烹饪", "ai")],
    documents: { kv: { summary: "大模型推理中的键值缓存。", sections: [], keyPoints: [] } },
  }, { maxNodes: 3, maxEstimatedTokens: 160 });
  assert.match(context, /KV Cache/);
  assert.doesNotMatch(context, /意大利烹饪/);
});

test("retrieves graph candidates from knowledge-card semantics and expands their neighborhood", () => {
  const source = message("2", "系统会在每个解码步动态补入请求，减少等待最长序列造成的空转。");
  const chunk = splitDigestConversations([{ id: "conversation-1", title: "测试", messages: [source] }], { maxEstimatedTokens: 600 })[0];
  const context = buildLocalKnowledgeContext(chunk, {
    nodes: [
      node("ai", "AI Infra"),
      node("scheduling", "推理调度", "ai"),
      node("batching", "连续批处理", "scheduling"),
      node("admission", "请求准入", "batching"),
      node("css", "CSS Grid", "ai"),
    ],
    documents: {
      batching: { summary: "在每个解码步动态补入请求，避免等待最长序列。", sections: [], keyPoints: ["动态补入请求"] },
    },
  }, { maxNodes: 4, maxEstimatedTokens: 500 });

  assert.match(context, /连续批处理/);
  assert.match(context, /推理调度/);
  assert.match(context, /请求准入/);
  assert.match(context, /"reason":"seed"/);
  assert.doesNotMatch(context, /CSS Grid/);
  const parsed = JSON.parse(context) as { schema: string; nodes: { ontologyType: string }[]; existingRelations: unknown[] };
  assert.equal(parsed.schema, "learning-map-local-subgraph-v1");
  assert.ok(parsed.nodes.every((item) => typeof item.ontologyType === "string"));
  assert.ok(parsed.existingRelations.length > 0);
});

test("only accepts evidence that is an exact span of the referenced message", () => {
  const source = message("2", "PagedAttention 通过分页管理 KV Cache，减少显存碎片。");
  assert.ok(createVerifiedEvidence([source], { conversationId: "conversation-1", messageId: "2", quote: "分页管理 KV Cache" }));
  const recovered = createVerifiedEvidence([source], { conversationId: "conversation-1", messageId: "2", quote: "PagedAttention 通过分页管理 KV Cache,减少显存碎片。" });
  assert.equal(recovered?.quote, "PagedAttention 通过分页管理 KV Cache，减少显存碎片。");
  const rebound = createVerifiedEvidence([source], { conversationId: "模型误写的来源", messageId: "99", quote: "分页管理 KV Cache" });
  assert.equal(rebound?.conversationId, "conversation-1");
  assert.equal(createVerifiedEvidence([source], { conversationId: "conversation-1", messageId: "2", quote: "分页管理缓存" }), null);
  assert.equal(createVerifiedEvidence([source], { conversationId: "other", messageId: "2", quote: "分页管理 KV Cache" })?.messageId, "2");
  assert.equal(createVerifiedEvidence([source, { ...source, conversationId: "conversation-2" }], { conversationId: "模型误写的来源", messageId: "99", quote: "分页管理 KV Cache" }), null);
});

test("keeps uploaded document provenance when a knowledge card is updated", () => {
  const documentMessage: DigestMessage = {
    conversationId: "document:doc-1",
    messageId: "content",
    role: "assistant",
    text: "PagedAttention 使用分页块管理 KV Cache。",
    sourceType: "document",
    documentId: "doc-1",
    documentName: "vLLM 笔记.md",
  };
  const cited = createVerifiedEvidence([documentMessage], { conversationId: "document:doc-1", messageId: "content", quote: "分页块管理 KV Cache" })!;
  const candidate = {
    id: "update-paged",
    operation: "update_document" as const,
    title: "更新知识卡片：PagedAttention",
    targetNodeId: "paged",
    summary: "PagedAttention 使用分页块管理 KV Cache。",
    keyPoints: ["降低显存碎片"],
    confidence: 0.94,
    risk: "low" as const,
    defaultSelected: true,
    evidence: [cited],
    reason: "来自上传文档",
  };
  const result = applyDigestCandidates({
    nodes: [node("paged", "PagedAttention")],
    documents: {},
    conversationTags: {},
    candidates: [candidate],
    decisions: { "update-paged": "accept" },
  });
  assert.equal(cited.sourceType, "document");
  assert.equal(cited.documentName, "vLLM 笔记.md");
  assert.equal(result.documents.paged.summary, "PagedAttention 使用分页块管理 KV Cache。");
  assert.deepEqual(result.documents.paged.sourceDocumentIds, ["doc-1"]);
  assert.deepEqual(result.conversationTags, {});
});

test("merges duplicate concepts across chunks while retaining provenance", () => {
  const first = message("2", "PagedAttention 通过分页管理 KV Cache。");
  const second = message("3", "PagedAttention 可以减少显存碎片。");
  const extraction = mergeDigestExtractions([
    { concepts: [{ ref: "c1", title: "PagedAttention", summary: "分页管理缓存", keyPoints: ["分页"], aliases: [], confidence: 0.8, evidence: [evidence(first, "PagedAttention 通过分页管理 KV Cache")] }], relations: [] },
    { concepts: [{ ref: "c9", title: "Paged Attention", summary: "通过分页管理缓存并降低碎片", keyPoints: ["减少显存碎片"], aliases: [], confidence: 0.9, evidence: [evidence(second, "PagedAttention 可以减少显存碎片")] }], relations: [] },
  ]);
  assert.equal(extraction.concepts.length, 1);
  assert.equal(extraction.concepts[0].evidence.length, 2);
  assert.deepEqual(extraction.concepts[0].keyPoints, ["分页", "减少显存碎片"]);
  assert.ok(extraction.concepts[0].confidence > 0.9);
});

test("keeps model-local concept refs scoped to each extracted chunk", () => {
  const paged = message("2", "块表是 PagedAttention 的组成部分。");
  const batching = message("4", "静态批处理是连续批处理的对照方法。");
  const extraction = mergeDigestExtractions([
    {
      concepts: [
        { ref: "c1", title: "PagedAttention", summary: "分页缓存", keyPoints: ["分页"], aliases: [], confidence: 0.98, evidence: [evidence(paged, "PagedAttention")] },
        { ref: "c2", title: "块表", summary: "地址映射", keyPoints: ["映射"], aliases: [], confidence: 0.98, evidence: [evidence(paged, "块表")] },
      ],
      relations: [{ sourceRef: "c2", targetRef: "c1", type: "part_of", description: "块表是 PagedAttention 的组成部分。", confidence: 0.98, evidence: [evidence(paged, "块表是 PagedAttention 的组成部分")] }],
    },
    {
      concepts: [
        { ref: "c1", title: "连续批处理", summary: "动态调度", keyPoints: ["补入请求"], aliases: [], confidence: 0.98, evidence: [evidence(batching, "连续批处理")] },
        { ref: "c2", title: "静态批处理", summary: "固定批次", keyPoints: ["等待最长序列"], aliases: [], confidence: 0.98, evidence: [evidence(batching, "静态批处理")] },
      ],
      relations: [{ sourceRef: "c2", targetRef: "c1", type: "contrasts_with", description: "静态批处理与连续批处理形成对照。", confidence: 0.98, evidence: [evidence(batching, "静态批处理是连续批处理的对照方法")] }],
    },
  ]);
  const titleByRef = new Map(extraction.concepts.map((concept) => [concept.ref, concept.title]));
  assert.deepEqual(extraction.relations.map((relation) => [titleByRef.get(relation.sourceRef), relation.type, titleByRef.get(relation.targetRef)]), [
    ["块表", "part_of", "PagedAttention"],
    ["静态批处理", "contrasts_with", "连续批处理"],
  ]);
  assert.equal(new Set(extraction.concepts.map((concept) => concept.ref)).size, extraction.concepts.length);
});

test("accumulates independent evidence without double-counting overlapped chunks", () => {
  const first = message("2", "分页注意力通过分页块管理缓存。 ");
  const second = message("4", "分页注意力还可以降低显存碎片。 ");
  const firstEvidence = evidence(first, "分页注意力通过分页块管理缓存");
  const secondEvidence = evidence(second, "分页注意力还可以降低显存碎片");
  const duplicated = aggregateEvidenceConfidence([
    { confidence: 0.94, evidence: [firstEvidence] },
    { confidence: 0.94, evidence: [firstEvidence] },
  ]);
  const corroborated = aggregateEvidenceConfidence([
    { confidence: 0.94, evidence: [firstEvidence] },
    { confidence: 0.94, evidence: [secondEvidence] },
  ]);
  assert.equal(duplicated, 0.94);
  assert.ok(corroborated > 0.95);
});

test("uses ontology domain and range constraints to reject invalid relation directions", () => {
  assert.equal(validateOntologyRelation("part_of", "metric", "system").allowed, true);
  assert.equal(validateOntologyRelation("part_of", "task", "metric").allowed, false);
  assert.equal(validateOntologyRelation("applies_to", "method", "task").allowed, true);
  assert.equal(validateOntologyRelation("applies_to", "metric", "method").allowed, false);
  assert.equal(validateOntologyRelation("contrasts_with", "method", "mechanism").allowed, true);
  assert.equal(validateOntologyRelation("contrasts_with", "metric", "system").allowed, false);
});

test("matches existing nodes and emits a document update instead of a duplicate node", () => {
  const source = message("2", "PagedAttention 通过分页管理 KV Cache，减少显存碎片。");
  const extraction: DigestExtraction = {
    concepts: [{ ref: "c1", title: "Paged Attention", summary: "通过分页管理 KV Cache。", keyPoints: ["减少显存碎片"], aliases: [], confidence: 0.92, evidence: [evidence(source, "PagedAttention 通过分页管理 KV Cache")] }],
    relations: [],
  };
  const plan = buildDigestPlan(extraction, { nodes: [node("ai", "AI Infra"), node("paged", "PagedAttention", "ai")], documents: {} });
  assert.equal(plan.candidates.length, 1);
  assert.equal(plan.candidates[0].operation, "update_document");
  assert.equal(plan.candidates[0].targetNodeId, "paged");
  assert.equal(plan.stats.matchedExisting, 1);
});

test("requires higher confidence for new nodes without blocking updates to existing knowledge", () => {
  const source = message("2", "KV Cache 用于复用历史键值；草稿调度器只是顺带提到；PagedAttention 属于 KV Cache。");
  const hierarchyEvidence = evidence(source, "PagedAttention 属于 KV Cache");
  const extraction: DigestExtraction = {
    concepts: [
      { ref: "kv", title: "KV Cache", summary: "复用历史键值。", keyPoints: ["缓存复用"], aliases: [], confidence: 0.92, evidence: [evidence(source, "KV Cache 用于复用历史键值")] },
      { ref: "draft", title: "草稿调度器", summary: "一次顺带提到的细节。", keyPoints: [], aliases: [], confidence: 0.85, evidence: [evidence(source, "草稿调度器只是顺带提到")] },
      { ref: "paged", title: "PagedAttention", summary: "使用分页块管理缓存。", keyPoints: ["分页块"], aliases: [], confidence: 0.95, importance: "core", evidence: [hierarchyEvidence] },
    ],
    relations: [{ sourceRef: "paged", targetRef: "kv", type: "part_of", description: "分页注意力是 KV Cache 的分页管理机制", confidence: 0.96, evidence: [hierarchyEvidence] }],
  };
  const plan = buildDigestPlan(extraction, { nodes: [node("ai", "AI Infra"), node("kv", "KV Cache", "ai")], documents: {} });

  assert.equal(plan.candidates.some((candidate) => candidate.operation === "update_document" && candidate.targetNodeId === "kv"), true);
  assert.equal(plan.candidates.some((candidate) => candidate.operation === "create_node" && candidate.nodeTitle === "PagedAttention"), true);
  assert.equal(plan.candidates.some((candidate) => candidate.operation === "create_node" && candidate.nodeTitle === "草稿调度器"), false);
  assert.match(plan.warnings.join(" "), /置信度不足.*草稿调度器/);
});

test("maps explicit hierarchy onto a new node and rejects weak semantic relations", () => {
  const source = message("2", "PagedAttention 属于 KV Cache 优化，并且应用于推理服务。");
  const sharedEvidence = evidence(source, "PagedAttention 属于 KV Cache 优化");
  const extraction: DigestExtraction = {
    concepts: [
      { ref: "paged", title: "PagedAttention", summary: "分页式缓存管理", keyPoints: [], aliases: [], confidence: 0.96, evidence: [sharedEvidence] },
      { ref: "kv", title: "KV Cache 优化", summary: "缓存优化", keyPoints: [], aliases: [], confidence: 0.9, evidence: [sharedEvidence] },
      { ref: "inference", title: "推理服务", summary: "在线推理", keyPoints: [], aliases: [], confidence: 0.9, evidence: [evidence(source, "应用于推理服务")] },
    ],
    relations: [
      { sourceRef: "paged", targetRef: "kv", type: "part_of", description: "分页注意力是 KV Cache 优化中的缓存管理机制", confidence: 0.96, evidence: [sharedEvidence] },
      { sourceRef: "paged", targetRef: "inference", type: "applies_to", description: "应用于", confidence: 0.8, evidence: [evidence(source, "应用于推理服务")] },
    ],
  };
  const plan = buildDigestPlan(extraction, { nodes: [node("ai", "AI Infra"), node("kv", "KV Cache 优化", "ai"), node("inference", "推理服务", "ai")] });
  const created = plan.candidates.find((candidate) => candidate.operation === "create_node");
  assert.equal(created?.parentNodeId, "kv");
  assert.equal(plan.candidates.some((candidate) => candidate.operation === "add_relation"), false);
  assert.match(plan.warnings.join(" "), /证据强度不足的非层级关联/);
});

test("globally prefers a specific parent over the root when hierarchy evidence is comparable", () => {
  const source = message("2", "前缀缓存复用已有 KV Cache，是推理缓存优化中的复用机制。");
  const cited = evidence(source, "前缀缓存复用已有 KV Cache，是推理缓存优化中的复用机制");
  const plan = buildDigestPlan({
    concepts: [
      { ref: "prefix", title: "前缀缓存", summary: "复用已有 KV Cache。", keyPoints: ["缓存复用"], aliases: [], confidence: 0.97, importance: "core", evidence: [cited] },
      { ref: "kv", title: "KV Cache 优化", summary: "推理缓存优化。", keyPoints: [], aliases: [], confidence: 0.96, evidence: [cited] },
      { ref: "root", title: "AI Infra", summary: "基础设施主题。", keyPoints: [], aliases: [], confidence: 0.96, evidence: [cited] },
    ],
    relations: [
      { sourceRef: "prefix", targetRef: "root", type: "part_of", description: "前缀缓存属于 AI Infra 主题", confidence: 0.97, evidence: [cited] },
      { sourceRef: "prefix", targetRef: "kv", type: "part_of", description: "前缀缓存是 KV Cache 优化中的缓存复用机制", confidence: 0.96, evidence: [cited] },
    ],
  }, { nodes: [node("root", "AI Infra"), node("inference", "推理服务", "root"), { ...node("kv", "KV Cache 优化", "inference"), depth: 2 }] });

  const created = plan.candidates.find((candidate) => candidate.operation === "create_node" && candidate.nodeTitle === "前缀缓存");
  assert.equal(created?.parentNodeId, "kv");
  assert.match(created?.reason ?? "", /父级具体度与分支负载/);
});

test("does not add an orange semantic edge for a pair already linked as parent and child", () => {
  const source = message("2", "分页注意力属于 KV Cache 优化，并应用于 KV Cache 优化。");
  const cited = evidence(source, "分页注意力属于 KV Cache 优化，并应用于 KV Cache 优化");
  const plan = buildDigestPlan({
    concepts: [
      { ref: "paged", title: "分页注意力（PagedAttention）", summary: "分页式缓存管理", keyPoints: [], aliases: [], confidence: 0.96, evidence: [cited] },
      { ref: "kv", title: "KV Cache 优化", summary: "缓存优化", keyPoints: [], aliases: [], confidence: 0.96, evidence: [cited] },
    ],
    relations: [
      { sourceRef: "paged", targetRef: "kv", type: "part_of", description: "分页注意力是 KV Cache 优化的分页管理机制", confidence: 0.98, evidence: [cited] },
      { sourceRef: "paged", targetRef: "kv", type: "applies_to", description: "应用于", confidence: 0.96, evidence: [cited] },
    ],
  }, { nodes: [node("root", "AI Infra"), node("kv", "KV Cache 优化", "root")] });

  assert.equal(plan.candidates.find((candidate) => candidate.operation === "create_node")?.parentNodeId, "kv");
  assert.equal(plan.candidates.some((candidate) => candidate.operation === "add_relation"), false);
  assert.match(plan.warnings.join(" "), /与父子层级重复/);
});

test("uses high-confidence semantic hierarchy inference instead of requiring literal belongs-to wording", () => {
  const source = message("2", "分页注意力把 KV Cache 切成固定大小的块；块表维护逻辑块到物理块的映射。");
  const cited = evidence(source, "分页注意力把 KV Cache 切成固定大小的块");
  const mechanismEvidence = evidence(source, "块表维护逻辑块到物理块的映射");
  const plan = buildDigestPlan({
    concepts: [
      { ref: "kv", title: "KV Cache 优化", summary: "通过缓存组织减少重复计算与显存浪费。", keyPoints: [], aliases: [], confidence: 0.96, evidence: [cited] },
      { ref: "paged", title: "分页注意力（PagedAttention）", summary: "通过 KV Cache 优化减少碎片。", keyPoints: ["分页管理缓存"], aliases: [], confidence: 0.95, importance: "core", evidence: [cited] },
      { ref: "block", title: "块表管理", summary: "分页注意力的核心机制。", keyPoints: ["映射逻辑块与物理块"], aliases: [], confidence: 0.96, importance: "supporting", evidence: [mechanismEvidence] },
    ],
    relations: [
      { sourceRef: "paged", targetRef: "kv", type: "part_of", description: "分页注意力承担 KV Cache 优化中的分页管理机制", confidence: 0.97, evidence: [cited] },
      { sourceRef: "block", targetRef: "paged", type: "part_of", description: "块表是分页注意力内部完成地址映射的组成机制", confidence: 0.97, evidence: [mechanismEvidence] },
    ],
  }, { nodes: [node("ai", "AI Infra"), node("inference", "推理服务", "ai"), node("kv", "KV Cache 优化", "inference")] });

  const paged = plan.candidates.find((candidate) => candidate.operation === "create_node" && candidate.nodeTitle?.includes("PagedAttention"));
  const block = plan.candidates.find((candidate) => candidate.operation === "create_node" && candidate.nodeTitle === "块表管理");
  assert.equal(paged?.parentNodeId, "kv");
  assert.equal(block?.parentNodeId, paged?.temporaryNodeId);
});

test("does not force a high-confidence co-mentioned concept onto an existing branch", () => {
  const source = message("2", "PagedAttention 通过分页管理 KV Cache 来减少显存碎片。");
  const cited = evidence(source, "PagedAttention 通过分页管理 KV Cache 来减少显存碎片");
  const plan = buildDigestPlan({
    concepts: [{ ref: "paged", title: "分页注意力（PagedAttention）", summary: "分页管理 KV Cache。", keyPoints: [], aliases: [], confidence: 0.99, evidence: [cited] }],
    relations: [],
  }, { nodes: [node("ai", "AI Infra"), node("kv", "KV Cache 优化", "ai")] });

  assert.equal(plan.candidates.some((candidate) => candidate.operation === "create_node"), false);
  assert.match(plan.warnings.join(" "), /不会因同段出现而被强行挂载/);
});

test("allows only a high-confidence core concept to become a new root branch", () => {
  const source = message("2", "推理可观测性需要统一记录延迟、吞吐、错误率和追踪信息，是本轮讨论的核心能力。");
  const cited = evidence(source, "推理可观测性需要统一记录延迟、吞吐、错误率和追踪信息");
  const plan = buildDigestPlan({
    concepts: [{
      ref: "observability",
      title: "推理可观测性",
      summary: "统一记录推理服务的指标与追踪信息。",
      keyPoints: ["延迟与吞吐", "错误率与追踪"],
      aliases: [],
      confidence: 0.96,
      importance: "core",
      importanceReason: "本轮持续围绕服务观测体系展开，并给出了独立定义。",
      rootCandidate: true,
      evidence: [cited],
    }],
    relations: [],
  }, { nodes: [node("ai", "AI Infra"), node("inference", "推理服务", "ai")] });

  const created = plan.candidates.find((candidate) => candidate.operation === "create_node");
  assert.equal(created?.parentNodeId, "ai");
  assert.equal(created?.risk, "medium");
  assert.equal(created?.defaultSelected, false);
  assert.match(created?.reason ?? "", /新主分支/);
});

test("keeps attribute headings in knowledge cards instead of creating shallow nodes", () => {
  const source = message("2", "推测解码的目标是在不改变输出分布的前提下降低生成延迟。");
  const cited = evidence(source, "推测解码的目标是在不改变输出分布的前提下降低生成延迟");
  const plan = buildDigestPlan({
    concepts: [{
      ref: "speculative-goal",
      title: "推测解码目标",
      summary: "在不改变输出分布的前提下降低生成延迟。",
      keyPoints: ["保持输出分布不变"],
      aliases: [],
      confidence: 0.99,
      importance: "core",
      rootCandidate: true,
      evidence: [cited],
    }],
    relations: [],
  }, { nodes: [node("inference", "推理优化")] });

  assert.equal(plan.candidates.some((candidate) => candidate.operation === "create_node"), false);
  assert.match(plan.warnings.join(" "), /属性型标题/);
});

test("keeps the root-branch gate closed below 96 percent even for a core candidate", () => {
  const source = message("2", "推理可观测性是本轮核心主题，并统一记录延迟与错误率。");
  const cited = evidence(source, "推理可观测性是本轮核心主题，并统一记录延迟与错误率");
  const plan = buildDigestPlan({
    concepts: [{
      ref: "observability",
      title: "推理可观测性",
      summary: "统一记录推理服务指标。",
      keyPoints: ["延迟", "错误率"],
      aliases: [],
      confidence: 0.95,
      importance: "core",
      importanceReason: "来源明确称为本轮核心主题。",
      rootCandidate: true,
      evidence: [cited],
    }],
    relations: [],
  }, { nodes: [node("ai", "AI Infra")] });

  assert.equal(plan.candidates.some((candidate) => candidate.operation === "create_node"), false);
});

test("allows a repeatedly discussed orphan concept but rejects a one-off supporting root candidate", () => {
  const first = message("2", "绿色 AI 基础设施关注数据中心能耗与碳排放指标。");
  const second = { ...message("4", "绿色 AI 基础设施还需要跟踪能源结构与设备利用率。"), conversationId: "conversation-2" };
  const oneOff = message("6", "顺带提到一次机房照明优化。");
  const plan = buildDigestPlan({
    concepts: [
      {
        ref: "green-ai",
        title: "绿色 AI 基础设施",
        summary: "面向能耗和碳排放优化的基础设施能力。",
        keyPoints: [],
        aliases: [],
        confidence: 0.98,
        importance: "supporting",
        rootCandidate: true,
        evidence: [evidence(first, "绿色 AI 基础设施关注数据中心能耗与碳排放指标"), evidence(second, "绿色 AI 基础设施还需要跟踪能源结构与设备利用率")],
      },
      {
        ref: "lighting",
        title: "机房照明优化",
        summary: "一次性提及的细节。",
        keyPoints: [],
        aliases: [],
        confidence: 0.99,
        importance: "supporting",
        rootCandidate: true,
        evidence: [evidence(oneOff, "机房照明优化")],
      },
    ],
    relations: [],
  }, { nodes: [node("ai", "AI Infra")] });

  assert.equal(plan.candidates.some((candidate) => candidate.nodeTitle === "绿色 AI 基础设施" && candidate.parentNodeId === "ai"), true);
  assert.equal(plan.candidates.some((candidate) => candidate.nodeTitle === "机房照明优化"), false);
});

test("uses a high threshold before updating an existing node knowledge card", () => {
  const source = message("2", "KV Cache 会复用历史键值以减少重复计算。");
  const cited = evidence(source, "KV Cache 会复用历史键值以减少重复计算");
  const low = buildDigestPlan({ concepts: [{ ref: "kv", title: "KV Cache", summary: "复用历史键值。", keyPoints: [], aliases: [], confidence: 0.89, evidence: [cited] }], relations: [] }, { nodes: [node("ai", "AI Infra"), node("kv", "KV Cache", "ai")], documents: {} });
  const high = buildDigestPlan({ concepts: [{ ref: "kv", title: "KV Cache", summary: "复用历史键值。", keyPoints: [], aliases: [], confidence: 0.92, evidence: [cited] }], relations: [] }, { nodes: [node("ai", "AI Infra"), node("kv", "KV Cache", "ai")], documents: {} });

  assert.equal(low.candidates.some((candidate) => candidate.operation === "update_document"), false);
  assert.equal(high.candidates.some((candidate) => candidate.operation === "update_document"), true);
});

test("caps strong semantic relations while preserving explicit parent-child depth", () => {
  const source = message("2", "分页注意力属于 KV 缓存优化，并明确关联推理调度、显存管理与服务监控。");
  const cited = evidence(source, "分页注意力属于 KV 缓存优化，并明确关联推理调度、显存管理与服务监控");
  const concepts = [
    ["paged", "分页注意力（PagedAttention）"], ["kv", "KV 缓存优化"], ["scheduling", "推理调度"], ["memory", "显存管理"], ["monitoring", "服务监控"],
  ].map(([ref, title]) => ({ ref, title, summary: title, keyPoints: [], aliases: [], confidence: 0.96, evidence: [cited] }));
  const plan = buildDigestPlan({
    concepts,
    relations: [
      { sourceRef: "paged", targetRef: "kv", type: "part_of", description: "分页注意力是 KV 缓存优化中的分页管理机制", confidence: 0.98, evidence: [cited] },
      { sourceRef: "paged", targetRef: "scheduling", type: "related_to", description: "强关联", confidence: 0.96, evidence: [cited] },
      { sourceRef: "paged", targetRef: "memory", type: "applies_to", description: "用于", confidence: 0.95, evidence: [cited] },
      { sourceRef: "paged", targetRef: "monitoring", type: "related_to", description: "强关联", confidence: 0.94, evidence: [cited] },
    ],
  }, { nodes: [node("ai", "AI Infra"), node("kv", "KV 缓存优化", "ai"), node("scheduling", "推理调度", "ai"), node("memory", "显存管理", "ai"), node("monitoring", "服务监控", "ai")] });

  assert.equal(plan.candidates.find((candidate) => candidate.operation === "create_node")?.parentNodeId, "kv");
  assert.equal(plan.candidates.filter((candidate) => candidate.operation === "add_relation").length, 2);
  assert.match(plan.warnings.join(" "), /限制非层级关联数量|证据强度不足的非层级关联/);
});

test("accepts an explicit existing-node placement at 95 percent but does not duplicate relation-only card updates", () => {
  const source = message("2", "TensorRT-LLM 属于推理引擎，应放在推理引擎节点下面。");
  const full = evidence(source, "TensorRT-LLM 属于推理引擎，应放在推理引擎节点下面");
  const relationEvidence = evidence(source, "TensorRT-LLM 属于推理引擎");
  const plan = buildDigestPlan({
    concepts: [
      { ref: "trt", title: "TensorRT-LLM", summary: "一种推理引擎。", keyPoints: ["归入推理引擎"], aliases: [], confidence: 0.95, evidence: [full] },
      { ref: "engine", title: "推理引擎", summary: "承载模型推理执行。", keyPoints: [], aliases: [], confidence: 0.95, evidence: [full] },
    ],
    relations: [{ sourceRef: "trt", targetRef: "engine", type: "is_a", description: "TensorRT-LLM 是推理引擎的一种具体实现", confidence: 0.95, evidence: [relationEvidence] }],
  }, { nodes: [node("engine", "推理引擎"), node("trt", "TensorRT-LLM")], documents: {} });

  assert.equal(plan.candidates.some((candidate) => candidate.operation === "move_node" && candidate.targetNodeId === "trt" && candidate.parentNodeId === "engine"), true);
  assert.equal(plan.candidates.some((candidate) => candidate.operation === "update_document"), false);
});

test("rejects a model-proposed hierarchy that would create a cycle", () => {
  const source = message("2", "对话错误地建议 AI Infra 属于推理服务。");
  const cited = evidence(source, "AI Infra 属于推理服务");
  const extraction: DigestExtraction = {
    concepts: [
      { ref: "root", title: "AI Infra", summary: "", keyPoints: [], aliases: [], confidence: 0.9, evidence: [cited] },
      { ref: "child", title: "推理服务", summary: "", keyPoints: [], aliases: [], confidence: 0.9, evidence: [cited] },
    ],
    relations: [{ sourceRef: "root", targetRef: "child", type: "part_of", description: "错误地把总主题判定为推理服务的组成部分", confidence: 0.98, evidence: [cited] }],
  };
  const plan = buildDigestPlan(extraction, { nodes: [node("ai", "AI Infra"), node("inference", "推理服务", "ai")] });
  assert.equal(plan.candidates.some((candidate) => candidate.operation === "move_node"), false);
  assert.match(plan.warnings[0], /形成循环|本体约束拒绝/);
});

test("rejects a cycle between two newly proposed hierarchy nodes", () => {
  const source = message("2", "模型同时声称概念甲属于概念乙，概念乙属于概念甲。");
  const cited = evidence(source, "概念甲属于概念乙，概念乙属于概念甲");
  const plan = buildDigestPlan({
    concepts: [
      { ref: "a", title: "概念甲", summary: "甲", keyPoints: [], aliases: [], confidence: 0.96, evidence: [cited] },
      { ref: "b", title: "概念乙", summary: "乙", keyPoints: [], aliases: [], confidence: 0.96, evidence: [cited] },
    ],
    relations: [
      { sourceRef: "a", targetRef: "b", type: "part_of", description: "概念甲被判断为概念乙的内部组成部分", confidence: 0.98, evidence: [cited] },
      { sourceRef: "b", targetRef: "a", type: "part_of", description: "概念乙又被错误判断为概念甲的内部组成部分", confidence: 0.97, evidence: [cited] },
    ],
  }, { nodes: [node("root", "根主题")] });

  const created = plan.candidates.filter((candidate) => candidate.operation === "create_node");
  const parentById = new Map(created.map((candidate) => [candidate.temporaryNodeId, candidate.parentNodeId]));
  assert.equal(created.some((candidate) => parentById.get(candidate.parentNodeId) === candidate.temporaryNodeId), false);
  assert.match(plan.warnings.join(" "), /形成循环/);
});

test("only creates destructive candidates from explicit correction evidence and keeps them unselected", () => {
  const source = message("2", "请删除错误节点旧式缓存；KV 缓存与训练管线的关联也不成立；Paged Attention 和 PagedAttention 是同一个概念，请合并。");
  const graph = [
    node("ai", "AI Infra"),
    node("legacy", "旧式缓存", "ai"),
    { ...node("training", "训练管线", "ai"), additionalParentIds: ["kv"] },
    node("kv", "KV 缓存", "ai"),
    node("paged-old", "Paged Attention", "ai"),
    node("paged", "PagedAttention", "ai"),
  ];
  const plan = buildDigestPlan({
    concepts: [],
    relations: [],
    corrections: [
      { operation: "delete_node", targetNodeId: "legacy", reason: "节点错误", confidence: 0.98, evidence: [evidence(source, "删除错误节点旧式缓存")] },
      { operation: "remove_relation", targetNodeId: "training", relatedNodeId: "kv", reason: "关系不成立", confidence: 0.97, evidence: [evidence(source, "KV 缓存与训练管线的关联也不成立")] },
      { operation: "merge_node", targetNodeId: "paged-old", mergeIntoNodeId: "paged", reason: "同义节点", confidence: 0.99, evidence: [evidence(source, "Paged Attention 和 PagedAttention 是同一个概念，请合并")] },
      { operation: "delete_node", targetNodeId: "kv", reason: "模型猜测", confidence: 0.9, evidence: [evidence(source, "KV 缓存与训练管线")] },
    ],
  }, { nodes: graph, documents: { legacy: { summary: "旧摘要", sections: [], keyPoints: [] } } });

  assert.deepEqual(plan.candidates.map((candidate) => candidate.operation), ["delete_node", "remove_relation", "merge_node"]);
  assert.ok(plan.candidates.every((candidate) => candidate.risk === "high" && candidate.defaultSelected === false));
  assert.equal(plan.candidates.find((candidate) => candidate.operation === "delete_node")?.impact?.knowledgeCardCount, 1);
  assert.match(plan.warnings.join(" "), /缺少明确纠正或撤回证据/);
});

test("applies merge, relation removal and safe node deletion without losing descendants", () => {
  const source = message("2", "合并重复节点，移除错误关系，并删除错误节点。");
  const cited = evidence(source, "合并重复节点，移除错误关系，并删除错误节点");
  const candidates = [
    { id: "remove", operation: "remove_relation" as const, title: "移除关系", targetNodeId: "child", relatedNodeId: "related-parent", relationKind: "related" as const, keyPoints: [], confidence: 1, risk: "high" as const, defaultSelected: false, evidence: [cited], reason: "明确纠正" },
    { id: "merge", operation: "merge_node" as const, title: "合并节点", targetNodeId: "duplicate", mergeIntoNodeId: "canonical", keyPoints: [], confidence: 1, risk: "high" as const, defaultSelected: false, evidence: [cited], reason: "同义节点" },
    { id: "delete", operation: "delete_node" as const, title: "删除节点", targetNodeId: "obsolete", keyPoints: [], confidence: 1, risk: "high" as const, defaultSelected: false, evidence: [cited], reason: "明确撤回" },
  ];
  const result = applyDigestCandidates({
    nodes: [
      node("root", "根节点"),
      node("related-parent", "关联父级", "root"),
      { ...node("child", "子节点", "root"), additionalParentIds: ["related-parent"] },
      node("duplicate", "重复概念", "root"),
      node("canonical", "规范概念", "root"),
      node("duplicate-child", "重复节点下级", "duplicate"),
      node("obsolete", "错误节点", "root"),
      node("preserved-child", "应保留下级", "obsolete"),
    ],
    documents: {
      duplicate: { summary: "待迁移摘要", sections: [{ title: "来源", body: "迁移内容" }], keyPoints: ["迁移要点"], sourceDocumentIds: ["doc-1"] },
      canonical: { summary: "规范摘要", sections: [], keyPoints: ["规范要点"] },
      obsolete: { summary: "应删除", sections: [], keyPoints: [] },
    },
    conversationTags: { "conversation-1": ["duplicate", "obsolete"] },
    importantNodeIds: ["duplicate", "obsolete"],
    collapsedNodeIds: ["duplicate", "obsolete"],
    candidates,
    decisions: { remove: "accept", merge: "accept", delete: "accept" },
  });

  assert.equal(result.nodes.some((item) => item.id === "duplicate" || item.id === "obsolete"), false);
  assert.equal(result.nodes.find((item) => item.id === "duplicate-child")?.primaryParentId, "canonical");
  assert.equal(result.nodes.find((item) => item.id === "preserved-child")?.primaryParentId, "root");
  assert.deepEqual(result.nodes.find((item) => item.id === "child")?.additionalParentIds, []);
  assert.equal(result.documents.canonical.summary, "规范摘要");
  assert.deepEqual(result.documents.canonical.keyPoints, ["规范要点", "迁移要点"]);
  assert.equal(result.documents.duplicate, undefined);
  assert.equal(result.documents.obsolete, undefined);
  assert.deepEqual(result.conversationTags["conversation-1"], ["canonical"]);
  assert.deepEqual(result.importantNodeIds, ["canonical"]);
  assert.deepEqual(result.collapsedNodeIds, ["canonical"]);
});

test("applies accepted candidates atomically and remains idempotent on retry", () => {
  const source = message("2", "PagedAttention 通过分页管理 KV Cache。");
  const cited = evidence(source, "PagedAttention 通过分页管理 KV Cache");
  const candidates = [{
    id: "create-paged", operation: "create_node" as const, title: "新建知识点：PagedAttention", nodeTitle: "PagedAttention", temporaryNodeId: "digest-paged", parentNodeId: "kv",
    summary: "通过分页管理 KV Cache。", keyPoints: ["分页管理"], confidence: 0.9, risk: "low" as const, defaultSelected: true, evidence: [cited], reason: "测试",
  }];
  const first = applyDigestCandidates({
    nodes: [node("ai", "AI Infra"), node("kv", "KV Cache 优化", "ai")], documents: {}, conversationTags: { "conversation-1": [] }, candidates, decisions: { "create-paged": "accept" },
  });
  const second = applyDigestCandidates({
    nodes: first.nodes, documents: first.documents, conversationTags: first.conversationTags, candidates, decisions: { "create-paged": "accept" },
  });
  assert.equal(second.nodes.filter((item) => item.title === "PagedAttention").length, 1);
  assert.equal(second.documents["digest-paged"].sections.length, 1);
  assert.deepEqual(second.conversationTags["conversation-1"], ["digest-paged"]);
});

test("applies reviewed node-title and knowledge-card edits for new and existing nodes", () => {
  const source = message("2", "PagedAttention 通过块表映射离散物理块，并补充 KV Cache 的分页机制。");
  const cited = evidence(source, "PagedAttention 通过块表映射离散物理块");
  const candidates = [{
    id: "create-paged", operation: "create_node" as const, title: "新建知识点：PagedAttention", nodeTitle: "PagedAttention", temporaryNodeId: "digest-paged", parentNodeId: "kv",
    summary: "旧的新节点描述。", keyPoints: ["分页管理"], confidence: 0.9, risk: "low" as const, defaultSelected: true, evidence: [cited], reason: "测试",
  }, {
    id: "update-kv", operation: "update_document" as const, title: "补充「KV Cache 优化」", targetNodeId: "kv",
    summary: "旧的已有节点描述。", keyPoints: ["缓存复用"], confidence: 0.88, risk: "low" as const, defaultSelected: true, evidence: [cited], reason: "测试",
  }];
  const result = applyDigestCandidates({
    nodes: [node("ai", "AI Infra"), node("kv", "KV Cache 优化", "ai")],
    documents: {},
    conversationTags: { "conversation-1": [] },
    candidates,
    decisions: { "create-paged": "edit", "update-kv": "edit" },
    editedNodeTitles: { "create-paged": "PagedAttention 分页缓存", "update-kv": "KV 缓存优化" },
    editedSummaries: { "create-paged": "通过块表映射离散物理块。", "update-kv": "围绕容量、复用与分页管理 KV Cache。" },
  });

  assert.equal(result.nodes.find((item) => item.id === "digest-paged")?.title, "PagedAttention 分页缓存");
  assert.equal(result.nodes.find((item) => item.id === "kv")?.title, "KV 缓存优化");
  assert.equal(result.documents["digest-paged"].summary, "通过块表映射离散物理块。");
  assert.equal(result.documents.kv.summary, "围绕容量、复用与分页管理 KV Cache。");
});

test("compresses auxiliary context before splitting source after a provider context overflow", async () => {
  const repeated = (label: string) => Array.from({ length: 7 }, (_, index) => `${label}${index + 1}：PagedAttention 使用分页块管理 KV Cache，并减少连续显存分配。`).join(" ");
  const chunk = splitDigestConversations([{
    id: "conversation-overflow",
    title: "溢出重试",
    messages: [message("1", repeated("问题")), message("2", repeated("回答"))],
  }], { maxEstimatedTokens: 600, maxMessages: 4, overlapMessages: 0 })[0];
  let calls = 0;
  const priorCounts: number[] = [];
  const compressionLevels: number[] = [];
  const result = await processDigestChunkAdaptively<string>(chunk, [], async (current, prior, attempt) => {
    calls += 1;
    compressionLevels.push(attempt.contextCompressionLevel);
    if (calls === 1) throw Object.assign(new Error("maximum context length exceeded"), { code: "CONTEXT_TOO_LONG" });
    priorCounts.push(prior.length);
    return current.id;
  }, { classifyRetry: (error) => (error as { code?: string }).code === "CONTEXT_TOO_LONG" ? "input_overflow" : "none" });
  assert.equal(calls, 2);
  assert.deepEqual(compressionLevels, [0, 1]);
  assert.equal(result.contextCompressionRetries, 1);
  assert.equal(result.splitRetries, 0);
  assert.equal(result.inputOverflowRetries, 1);
  assert.equal(result.chunks.length, 1);
  assert.equal(result.results.length, result.chunks.length);
  assert.equal(priorCounts[0], 0);
});

test("splits source only after all auxiliary-context compression levels still overflow", async () => {
  const repeated = Array.from({ length: 18 }, (_, index) => `段落${index + 1}：连续批处理会动态补入请求并提升 GPU 利用率。`).join(" ");
  const chunk = splitDigestConversations([{
    id: "conversation-hard-overflow",
    title: "持续溢出",
    messages: [message("1", repeated), message("2", repeated)],
  }], { maxEstimatedTokens: 1_200, maxMessages: 4, overlapMessages: 0 })[0];
  const seen = new Map<string, number>();
  const result = await processDigestChunkAdaptively(chunk, [], async (current) => {
    const count = (seen.get(current.id) ?? 0) + 1;
    seen.set(current.id, count);
    if (current.estimatedTokens > 650) throw Object.assign(new Error("context overflow"), { code: "CONTEXT_TOO_LONG" });
    return current.id;
  }, {
    maxContextCompressionSteps: 2,
    classifyRetry: (error) => (error as { code?: string }).code === "CONTEXT_TOO_LONG" ? "input_overflow" : "none",
  });
  assert.ok(result.contextCompressionRetries >= 2);
  assert.ok(result.splitRetries >= 1);
  assert.ok(result.inputOverflowRetries >= 3);
  assert.ok(result.chunks.length >= 2);
  assert.equal(result.results.length, result.chunks.length);
});

test("restores one digest batch only at its exact graph revision and keeps the audit", () => {
  const beforeNodes = [node("ai", "AI Infra")];
  const audit: DigestAuditRecord = {
    id: "audit-1",
    libraryId: "library-ai",
    jobId: "job-1",
    createdAt: "2026-09-25T00:00:00.000Z",
    providerId: "deepseek",
    modelId: "deepseek-flash",
    sourceConversationIds: ["conversation-1"],
    sourceDocumentIds: ["doc-1"],
    appliedCandidateIds: ["create-paged"],
    summary: { createNode: 1, updateDocument: 0, addRelation: 0, moveNode: 0 },
    beforeRevision: 3,
    afterRevision: 4,
    rollback: { knowledgeNodes: beforeNodes, knowledgeDocuments: {}, conversationTags: { "conversation-1": [] }, conversationArchived: { "conversation-1": false } },
  };

  assert.equal(canUndoDigestAudit(audit, 4, "library-ai"), true);
  assert.equal(canUndoDigestAudit(audit, 5, "library-ai"), false);
  assert.equal(canUndoDigestAudit(audit, 4, "library-other"), false);

  const restored = restoreDigestAudit(audit, 4, "library-ai");
  assert.deepEqual(restored.knowledgeNodes, beforeNodes);
  assert.deepEqual(restored.conversationTags, { "conversation-1": [] });
  assert.deepEqual(restored.conversationArchived, { "conversation-1": false });
  assert.equal(restored.knowledgeRevision, 5);
  assert.ok(restored.audit.revertedAt);
  assert.equal(canUndoDigestAudit(restored.audit, 5, "library-ai"), false);
  assert.throws(() => restoreDigestAudit(audit, 5, "library-ai"), /REVISION_CONFLICT/);
});

test("persists digest jobs per library and converts a refreshed running task into an explicit interruption", () => {
  const running: DigestJobRecord = {
    id: "digest-running-1",
    libraryId: "library-ai",
    createdAt: "2026-09-29T10:00:00.000Z",
    updatedAt: "2026-09-29T10:00:00.000Z",
    status: "extracting",
    sourceConversationIds: ["conversation-1"],
    sourceDocumentIds: ["doc-1"],
    baseRevision: 3,
    providerId: "deepseek",
    modelId: "deepseek-flash",
    candidates: [],
    decisions: {},
    drafts: {},
  };
  assert.equal(isDigestJobRecord(running), true);
  const interrupted = interruptRunningDigestJobs([running], "2026-09-29T10:02:00.000Z");
  assert.equal(interrupted.changed, true);
  assert.equal(interrupted.jobs[0].status, "interrupted");
  assert.match(interrupted.jobs[0].error ?? "", /图谱没有被修改/);
  assert.equal(latestRecoverableDigestJob(interrupted.jobs, "library-ai")?.id, running.id);
  assert.equal(latestRecoverableDigestJob(interrupted.jobs, "library-other"), undefined);
});

test("restores only the newest reviewable digest job and ignores committed or cancelled work", () => {
  const base: DigestJobRecord = {
    id: "digest-base",
    libraryId: "library-ai",
    createdAt: "2026-09-29T10:00:00.000Z",
    updatedAt: "2026-09-29T10:00:00.000Z",
    status: "ready",
    sourceConversationIds: ["conversation-1"],
    sourceDocumentIds: [],
    baseRevision: 1,
    providerId: "deepseek",
    modelId: "deepseek-flash",
    candidates: [],
    decisions: {},
    drafts: {},
  };
  const jobs: DigestJobRecord[] = [
    { ...base, id: "digest-cancelled", status: "cancelled", updatedAt: "2026-09-29T10:05:00.000Z" },
    { ...base, id: "digest-committed", status: "committed", updatedAt: "2026-09-29T10:04:00.000Z" },
    { ...base, id: "digest-newest-ready", updatedAt: "2026-09-29T10:03:00.000Z" },
    { ...base, id: "digest-older-ready", updatedAt: "2026-09-29T10:02:00.000Z" },
  ];
  assert.equal(latestRecoverableDigestJob(jobs, "library-ai")?.id, "digest-newest-ready");
});

test("resumes a digest job only when sources, graph revision and model are unchanged", () => {
  const job: DigestJobRecord = {
    id: "digest-resume",
    libraryId: "library-ai",
    createdAt: "2026-10-11T10:00:00.000Z",
    updatedAt: "2026-10-11T10:01:00.000Z",
    status: "interrupted",
    sourceConversationIds: ["conversation-1", "conversation-2"],
    sourceDocumentIds: ["doc-1"],
    baseRevision: 4,
    providerId: "deepseek",
    modelId: "deepseek-flash",
    candidates: [],
    decisions: {},
    drafts: {},
  };
  const input = { baseRevision: 4, providerId: "deepseek", modelId: "deepseek-flash", sourceConversationIds: ["conversation-2", "conversation-1"], sourceDocumentIds: ["doc-1"] };
  assert.equal(canResumeDigestJob(job, input), true);
  assert.equal(canResumeDigestJob({ ...job, status: "committed" }, input), false);
  assert.equal(canResumeDigestJob(job, { ...input, baseRevision: 5 }), false);
  assert.equal(canResumeDigestJob(job, { ...input, modelId: "deepseek-v4-pro" }), false);
  assert.equal(canResumeDigestJob(job, { ...input, sourceDocumentIds: [] }), false);
});

test("repairs an invalid structured model output at most once", async () => {
  let repairCalls = 0;
  const repaired = await parseStructuredOutputWithSingleRepair(
    "{invalid",
    (content) => JSON.parse(content) as { concepts: unknown[]; relations: unknown[] },
    async () => {
      repairCalls += 1;
      return '{"concepts":[],"relations":[],"corrections":[]}';
    },
  );
  assert.equal(repaired.repaired, true);
  assert.equal(repairCalls, 1);
  assert.deepEqual(repaired.value.concepts, []);

  let failedRepairCalls = 0;
  await assert.rejects(() => parseStructuredOutputWithSingleRepair(
    "broken",
    (content) => JSON.parse(content),
    async () => {
      failedRepairCalls += 1;
      return "still broken";
    },
  ), /修复一次后仍无法通过/);
  assert.equal(failedRepairCalls, 1);
});
