import test from "node:test";
import assert from "node:assert/strict";
import { riskyVisualRelationIndices, applyVisualRelationVerification } from "../app/lib/visual-relation-verification.ts";

test("visual direction verification targets cycles and fails closed without adding endpoints", () => {
  const relations = [
    { source: "数据", target: "模型", type: "输入", evidence: "箭头" },
    { source: "模型", target: "控制", type: "输出", evidence: "箭头" },
    { source: "控制", target: "数据", type: "反馈", evidence: "闭环排版" },
    { source: "云", target: "端", type: "部署到", evidence: "部署箭头" },
  ];
  assert.deepEqual(riskyVisualRelationIndices(relations), [0, 1, 2]);
  assert.equal(riskyVisualRelationIndices([relations[3]!]).length, 0);
  assert.deepEqual(applyVisualRelationVerification(relations, [0, 1, 2], null), [relations[3]]);
  const verified = applyVisualRelationVerification(relations, [0, 1, 2], { verdicts: [
    { id: 0, action: "keep", evidence: "数据箭头指向模型" },
    { id: 1, action: "reverse", evidence: "控制箭头指向模型" },
    { id: 2, action: "reject", evidence: "没有反馈箭头" },
    { id: 99, action: "keep", source: "伪造节点", evidence: "恶意扩展" },
  ] });
  assert.equal(verified.length, 3);
  assert.equal(verified[1]?.source, "控制");
  assert.equal(verified[1]?.target, "模型");
  assert.equal(verified.some((relation) => relation.source === "伪造节点"), false);
});
import {
  normalizeVisualKnowledgeAnalysis,
  parseVisualKnowledgeModelOutput,
  repairMissingVisualNodeSuggestion,
  shouldExtractVisualRelations,
  visualKnowledgeSystemPrompt,
  visualRelationSystemPrompt,
  visualKnowledgeUserPrompt,
} from "../app/lib/visual-knowledge-analysis.ts";
import { applyVisualAttachMediaCandidates, applyVisualKnowledgeReviewCandidates, createVisualAttachMediaCandidates, createVisualKnowledgeReviewCandidates } from "../app/lib/visual-knowledge-review.ts";
import { applyVisualRelationCandidates, deriveVisualTextEvidencePairs, planVisualRelationFusion } from "../app/lib/visual-relation-fusion.ts";

test("visual analysis only keeps allowed high-confidence node suggestions", () => {
  const analysis = normalizeVisualKnowledgeAnalysis({
    useful: true,
    relevanceScore: .86,
    imageType: "diagram",
    caption: "PagedAttention 块表",
    altText: "逻辑块映射物理块",
    summary: "图中展示块表映射。",
    ocrText: "logical block physical block",
    visualFacts: ["箭头从逻辑块指向物理块", "箭头从逻辑块指向物理块"],
    entities: [{ name: "块表", type: "component", evidence: "图中标签 Block table" }],
    relations: [{ source: "逻辑块", target: "物理块", type: "maps_to", evidence: "图中存在明确箭头" }],
    suggestedNodes: [
      { nodeId: "kv", confidence: .91, reason: "直接解释 KV Cache 分页" },
      { nodeId: "unknown", confidence: .99, reason: "模型编造节点" },
      { nodeId: "inference", confidence: .42, reason: "相关性过宽" },
    ],
    warnings: [],
  }, "analyze", new Set(["kv", "inference"]));
  assert.equal(analysis.useful, true);
  assert.deepEqual(analysis.suggestedNodes, [{ nodeId: "kv", confidence: .91, reason: "直接解释 KV Cache 分页" }]);
  assert.deepEqual(analysis.visualFacts, ["箭头从逻辑块指向物理块"]);
  assert.equal(analysis.relations[0]?.evidence, "图中存在明确箭头");
});

test("relation extraction is routed to a compact evidence-only stage", () => {
  assert.match(visualRelationSystemPrompt, /最多 6 条/u);
  assert.match(visualRelationSystemPrompt, /最长流程骨架/u);
  assert.match(visualRelationSystemPrompt, /不要按阅读顺序/u);
  assert.match(visualRelationSystemPrompt, /只输出 useful,relevanceScore,imageType,relations,warnings/u);
  assert.match(visualRelationSystemPrompt, /箭头、连线方向、包含框/u);
  assert.match(visualKnowledgeUserPrompt("relate", "架构图.png", [{ id: "node", title: "架构" }]), /只抽取有明确视觉结构证据的关系/u);
  const base = { stage: "analyze" as const, useful: true, relevanceScore: .9, imageType: "other" as const, caption: "流程图", altText: "", summary: "箭头连接输入和输出", ocrText: "", visualFacts: [], entities: [], relations: [], suggestedNodes: [], warnings: [] };
  assert.equal(shouldExtractVisualRelations(base), true);
  assert.equal(shouldExtractVisualRelations({ ...base, useful: false }), false);
});

test("high-relevance visual results repair one clearly dominant missing node locally", () => {
  const repaired = repairMissingVisualNodeSuggestion({
    stage: "analyze", useful: true, relevanceScore: .86, imageType: "chart", caption: "制造业经验断层", altText: "", summary: "制造业老龄化加深，技能人才不足，老师傅经验传承出现断层。", ocrText: "专业技能人才规模不足",
    visualFacts: ["制造业平均年龄上升"], entities: [], relations: [], suggestedNodes: [], warnings: [],
  }, [
    { id: "talent", title: "制造业人才缺口", summary: "制造业老龄化、技能传承与岗位缺口" },
    { id: "agent", title: "制造业智能体", summary: "生产岗位智能体" },
    { id: "adaptive", title: "自适应制造", summary: "生产系统自主决策" },
  ]);
  assert.deepEqual(repaired.suggestedNodes.map((node) => node.nodeId), ["talent"]);
  assert.match(repaired.warnings.at(-1) ?? "", /本地候选文本匹配/u);
});

test("local visual node repair stays closed for low relevance or ambiguous candidates", () => {
  const base = { stage: "analyze" as const, useful: true, relevanceScore: .66, imageType: "diagram" as const, caption: "通用架构", altText: "", summary: "模型与数据协同", ocrText: "模型 数据", visualFacts: [], entities: [], relations: [], suggestedNodes: [], warnings: [] };
  assert.equal(repairMissingVisualNodeSuggestion(base, [{ id: "model", title: "模型" }]).suggestedNodes.length, 0);
  const ambiguous = repairMissingVisualNodeSuggestion({ ...base, relevanceScore: .9 }, [{ id: "a", title: "模型数据" }, { id: "b", title: "模型数据" }]);
  assert.equal(ambiguous.suggestedNodes.length, 0);
});

test("screening output cannot smuggle detailed unsupported relations", () => {
  const analysis = parseVisualKnowledgeModelOutput(JSON.stringify({
    useful: true,
    relevanceScore: .7,
    imageType: "screenshot",
    caption: "运行界面",
    altText: "推理服务监控截图",
    summary: "包含吞吐指标。",
    ocrText: "secret detail",
    visualFacts: ["吞吐 100"],
    entities: [{ name: "服务", type: "system", evidence: "可见" }],
    relations: [{ source: "A", target: "B", type: "related", evidence: "同时出现" }],
    suggestedNodes: [{ nodeId: "serving", confidence: .8, reason: "指标直接相关" }],
  }), "screen", new Set(["serving"]));
  assert.equal(analysis.ocrText, "");
  assert.deepEqual(analysis.visualFacts, []);
  assert.deepEqual(analysis.entities, []);
  assert.deepEqual(analysis.relations, []);
});

test("visual prompts enforce evidence, local graph constraints and two-stage cost control", () => {
  assert.match(visualKnowledgeSystemPrompt, /最多 2 个/u);
  assert.match(visualKnowledgeSystemPrompt, /“同时出现”不是关系证据/u);
  assert.match(visualKnowledgeSystemPrompt, /screen 阶段/u);
  assert.match(visualKnowledgeSystemPrompt, /封面.*useful=false/u);
  assert.match(visualKnowledgeSystemPrompt, /必须在 suggestedNodes/u);
  assert.match(visualKnowledgeSystemPrompt, /useful=true 时 suggestedNodes 必须至少包含 1 个/u);
  assert.match(visualKnowledgeSystemPrompt, /最多约 800 个汉字/u);
  const prompt = visualKnowledgeUserPrompt("screen", "架构图.png", [{ id: "node-1", title: "推理服务", summary: "在线服务" }]);
  assert.match(prompt, /只判断知识价值/u);
  assert.match(prompt, /node-1/u);
});

test("visual attachment proposals require strong relevance and exclude the current or already-linked card", () => {
  const analysis = normalizeVisualKnowledgeAnalysis({
    useful: true,
    relevanceScore: .9,
    imageType: "diagram",
    caption: "分页注意力块表",
    altText: "逻辑块映射到物理块",
    summary: "图中展示块表映射。",
    visualFacts: ["箭头表示映射", "箭头表示映射"],
    entities: [],
    relations: [],
    suggestedNodes: [
      { nodeId: "current", confidence: .99, reason: "当前卡片" },
      { nodeId: "kv", confidence: .91, reason: "直接解释 KV Cache" },
      { nodeId: "wide", confidence: .65, reason: "只有宽泛相关" },
      { nodeId: "existing", confidence: .88, reason: "已经挂载" },
    ],
  }, "analyze", new Set(["current", "kv", "wide", "existing"]));
  const candidates = createVisualAttachMediaCandidates({
    assetId: "asset-1",
    currentNodeId: "current",
    analysis,
    documents: { existing: { sections: [], keyPoints: [], mediaRefs: [{ assetId: "asset-1", caption: "原说明", altText: "原替代文本" }] } },
  });
  assert.deepEqual(candidates.map((candidate) => candidate.targetNodeId), ["kv"]);
  assert.equal(candidates[0]?.defaultSelected, false);
  assert.deepEqual(candidates[0]?.evidenceFacts, ["箭头表示映射"]);
});

test("accepted visual attachment writes an auditable image block without changing rejected cards", () => {
  const candidate = {
    id: "attach-media:asset-1:kv",
    operation: "attach_media" as const,
    targetNodeId: "kv",
    assetId: "asset-1",
    caption: "分页注意力块表",
    altText: "逻辑块映射到物理块",
    summary: "图中展示块表映射。",
    confidence: .91,
    reason: "直接解释 KV Cache",
    imageType: "diagram" as const,
    evidenceFacts: ["箭头表示映射"],
    defaultSelected: false as const,
  };
  const result = applyVisualAttachMediaCandidates({
    documents: { kv: { sections: [], keyPoints: ["保留原内容"] }, other: { sections: [], keyPoints: [] } },
    candidates: [candidate, { ...candidate, id: "attach-media:asset-1:other", targetNodeId: "other" }],
    decisions: { [candidate.id]: "accept", "attach-media:asset-1:other": "reject" },
    updatedAt: "2026-10-27T00:00:00.000Z",
  });
  assert.deepEqual(result.appliedCandidateIds, [candidate.id]);
  assert.deepEqual(result.changedNodeIds, ["kv"]);
  assert.equal(result.documents.kv.mediaRefs?.[0]?.assetId, "asset-1");
  assert.equal(result.documents.kv.blocks?.at(-1)?.type, "image");
  assert.equal(result.documents.kv.sourceRefs?.[0]?.sourceType, "image");
  assert.equal(result.documents.other.mediaRefs?.length ?? 0, 0);
});

test("visual summary, facts and OCR remain separate editable review candidates", () => {
  const analysis = normalizeVisualKnowledgeAnalysis({
    useful: true,
    relevanceScore: .91,
    imageType: "diagram",
    caption: "分页注意力块表",
    altText: "逻辑块映射到物理块",
    summary: "图中展示分页注意力的块表映射。",
    ocrText: "logical block → physical block",
    visualFacts: ["存在从逻辑块到物理块的箭头"],
    entities: [],
    relations: [],
    suggestedNodes: [],
  }, "analyze", new Set(["kv"]));
  const candidates = createVisualKnowledgeReviewCandidates({ assetId: "asset-2", currentNodeId: "kv", analysis, documents: { kv: { sections: [], keyPoints: [] } } });
  assert.deepEqual(candidates.map((candidate) => candidate.operation), ["add_visual_summary", "add_visual_facts", "add_visual_ocr"]);
  assert.equal(candidates.every((candidate) => candidate.defaultSelected === false), true);
  const summary = candidates.find((candidate) => candidate.operation === "add_visual_summary")!;
  const facts = candidates.find((candidate) => candidate.operation === "add_visual_facts")!;
  const ocr = candidates.find((candidate) => candidate.operation === "add_visual_ocr")!;
  const result = applyVisualKnowledgeReviewCandidates({
    documents: { kv: { sections: [], keyPoints: ["原有要点"] } },
    candidates,
    decisions: { [summary.id]: "edit", [facts.id]: "accept", [ocr.id]: "reject" },
    editedContent: { [summary.id]: "人工核对后的分页映射摘要。" },
  });
  assert.deepEqual(result.appliedCandidateIds, [summary.id, facts.id]);
  assert.equal(result.documents.kv.sections.some((section) => section.body === "人工核对后的分页映射摘要。"), true);
  assert.equal(result.documents.kv.keyPoints.includes("存在从逻辑块到物理块的箭头"), true);
  assert.equal(result.documents.kv.sections.some((section) => section.title.includes("OCR")), false);
  assert.equal(result.documents.kv.sourceRefs?.[0]?.sourceType, "image");
});

test("visual hierarchy relations require local endpoint matches and independent text corroboration", () => {
  const nodes = [
    { id: "serving", title: "推理服务", depth: 1, position: { x: 0, y: 0 }, additionalParentIds: [] },
    { id: "kv", title: "KV Cache 优化", depth: 2, position: { x: 0, y: 0 }, additionalParentIds: [] },
  ];
  const analysis = normalizeVisualKnowledgeAnalysis({
    useful: true,
    relevanceScore: .94,
    imageType: "diagram",
    caption: "推理服务结构图",
    altText: "KV Cache 位于推理服务框内",
    summary: "图中包含明确层级。",
    relations: [{ source: "KV Cache 优化", target: "推理服务", type: "part_of", evidence: "结构图显示 KV Cache 位于推理服务包含框内" }],
  }, "analyze", new Set(["serving", "kv"]));
  const deferred = planVisualRelationFusion({ analysis, nodes });
  assert.equal(deferred.candidates.length, 0);
  assert.match(deferred.deferred[0]?.reason ?? "", /独立文字证据/u);
  const ready = planVisualRelationFusion({ analysis, nodes, textEvidencePairs: [{ sourceNodeId: "serving", targetNodeId: "kv", kind: "hierarchy", evidenceCount: 1 }] });
  assert.deepEqual(ready.candidates.map((candidate) => [candidate.sourceNodeId, candidate.targetNodeId, candidate.kind]), [["serving", "kv", "hierarchy"]]);
  assert.equal(ready.candidates[0]?.defaultSelected, false);
});

test("visual relation fusion rejects co-occurrence and unknown ontology types", () => {
  const nodes = [
    { id: "serving", title: "推理服务", depth: 1, position: { x: 0, y: 0 }, additionalParentIds: [] },
    { id: "kv", title: "KV Cache 优化", depth: 2, position: { x: 0, y: 0 }, additionalParentIds: [] },
  ];
  const analysis = normalizeVisualKnowledgeAnalysis({
    useful: true,
    relevanceScore: .96,
    imageType: "diagram",
    caption: "概念拼图",
    altText: "两个概念同时出现",
    summary: "两个概念并列。",
    relations: [
      { source: "KV Cache 优化", target: "推理服务", type: "related", evidence: "两个概念同时出现" },
      { source: "KV Cache 优化", target: "推理服务", type: "improves_everything", evidence: "图中有连接线" },
    ],
  }, "analyze", new Set(["serving", "kv"]));
  const plan = planVisualRelationFusion({ analysis, nodes });
  assert.equal(plan.candidates.length, 0);
  assert.equal(plan.rejected.length, 2);
});

test("visual relation candidates apply only after acceptance and never silently reparent", () => {
  const nodes = [
    { id: "root", title: "AI Infra", depth: 0, position: { x: 0, y: 0 }, additionalParentIds: [] },
    { id: "serving", title: "推理服务", primaryParentId: "root", depth: 1, position: { x: 0, y: 100 }, additionalParentIds: [] },
    { id: "kv", title: "KV Cache 优化", depth: 0, position: { x: 0, y: 200 }, additionalParentIds: [], detached: true },
  ];
  const evidencePairs = deriveVisualTextEvidencePairs(nodes, { serving: { sections: [{ title: "组成", body: "KV Cache 优化属于推理服务的一部分。" }], keyPoints: [] } });
  assert.equal(evidencePairs.some((pair) => pair.sourceNodeId === "serving" && pair.targetNodeId === "kv"), true);
  const candidate = { id: "visual-relation:serving:kv:hierarchy", operation: "add_visual_relation" as const, sourceNodeId: "serving", targetNodeId: "kv", kind: "hierarchy" as const, confidence: .92, visualEvidence: "KV Cache 位于推理服务包含框内", textEvidenceCount: 1, reason: "双证据支持", defaultSelected: false as const };
  const rejected = applyVisualRelationCandidates({ nodes, candidates: [candidate], decisions: { [candidate.id]: "reject" } });
  assert.equal(rejected.nodes.find((node) => node.id === "kv")?.primaryParentId, undefined);
  const accepted = applyVisualRelationCandidates({ nodes, candidates: [candidate], decisions: { [candidate.id]: "accept" } });
  assert.equal(accepted.nodes.find((node) => node.id === "kv")?.primaryParentId, "serving");
  assert.equal(accepted.nodes.find((node) => node.id === "kv")?.detached, false);
  assert.equal(accepted.hierarchyChanged, true);
  const protectedNodes = nodes.map((node) => node.id === "kv" ? { ...node, primaryParentId: "root", detached: false } : node);
  assert.throws(() => applyVisualRelationCandidates({ nodes: protectedNodes, candidates: [candidate], decisions: { [candidate.id]: "accept" } }), /REPARENT_REQUIRES_SEPARATE_REVIEW/u);
});
