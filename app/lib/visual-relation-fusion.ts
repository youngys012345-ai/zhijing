import { refreshDepths, type KnowledgeNode } from "./knowledge-graph-domain.ts";
import type { KnowledgeCardContent } from "./knowledge-assets.ts";
import type { VisualKnowledgeAnalysis } from "./visual-knowledge-analysis.ts";

export type VisualRelationEvidencePair = {
  sourceNodeId: string;
  targetNodeId: string;
  kind: "hierarchy" | "related";
  evidenceCount: number;
};

export type VisualRelationCandidate = {
  id: string;
  operation: "add_visual_relation";
  sourceNodeId: string;
  targetNodeId: string;
  kind: "hierarchy" | "related";
  confidence: number;
  visualEvidence: string;
  textEvidenceCount: number;
  reason: string;
  defaultSelected: false;
};

export type VisualRelationFusionPlan = {
  candidates: VisualRelationCandidate[];
  deferred: { relation: VisualKnowledgeAnalysis["relations"][number]; reason: string }[];
  rejected: { relation: VisualKnowledgeAnalysis["relations"][number]; reason: string }[];
};

const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("zh-CN").replace(/[\s·•_—–\-（）()【】：:，,。.!！?？/\\]/gu, "").replace(/\[|\]/gu, "");
const hierarchyTypes = new Set(["part_of", "partof", "component_of", "componentof", "contains", "contain", "includes", "include", "is_a", "isa", "隶属于", "包含", "组成"]);
const relationTypes = new Set(["maps_to", "mapsto", "depends_on", "dependson", "leads_to", "leadsto", "produces", "connects_to", "connected_to", "映射", "依赖", "指向", "连接"]);
const structuralEvidence = /(箭头|指向|连线|连接线|映射到|框内|包含框|层级|隶属|组成|arrow|points?\s+to|line|inside|contains?|part\s+of|component)/iu;
const hierarchyEvidence = /(框内|包含框|层级|隶属|组成|父级|子级|inside|contains?|part\s+of|component)/iu;
const coOccurrenceOnly = /(同时出现|共同出现|并列出现|co-?occur|appear together)/iu;
const textualHierarchyEvidence = /(属于|隶属|包含|组成|构成|是.+的一部分|父级|下级|part\s+of|belongs?\s+to|contains?|consists?\s+of|component)/iu;

const matchEndpoint = (value: string, nodes: KnowledgeNode[]) => {
  const normalized = normalize(value);
  if (!normalized) return undefined;
  const exact = nodes.find((node) => normalize(node.title) === normalized);
  if (exact) return { node: exact, score: 1 };
  if (normalized.length < 4) return undefined;
  const contained = nodes.filter((node) => {
    const title = normalize(node.title);
    return title.length >= 4 && (title.includes(normalized) || normalized.includes(title));
  });
  return contained.length === 1 ? { node: contained[0]!, score: .82 } : undefined;
};

const hasExistingRelation = (nodes: KnowledgeNode[], parentId: string, childId: string, kind: "hierarchy" | "related") => {
  const child = nodes.find((node) => node.id === childId);
  if (!child) return false;
  return kind === "hierarchy" ? child.primaryParentId === parentId : child.primaryParentId === parentId || child.additionalParentIds.includes(parentId);
};

export function deriveVisualTextEvidencePairs(nodes: KnowledgeNode[], documents: Record<string, KnowledgeCardContent>): VisualRelationEvidencePair[] {
  const sources = Object.values(documents).map((document) => [document.summary ?? "", ...document.sections.flatMap((section) => [section.title, section.body]), ...document.keyPoints].join(" "));
  const pairs: VisualRelationEvidencePair[] = [];
  nodes.forEach((parent) => nodes.forEach((child) => {
    if (parent.id === child.id) return;
    const parentTitle = normalize(parent.title);
    const childTitle = normalize(child.title);
    const evidenceCount = sources.filter((source) => {
      const compact = normalize(source);
      return compact.includes(parentTitle) && compact.includes(childTitle) && textualHierarchyEvidence.test(source);
    }).length;
    if (evidenceCount) pairs.push({ sourceNodeId: parent.id, targetNodeId: child.id, kind: "hierarchy", evidenceCount });
  }));
  return pairs;
}

export function planVisualRelationFusion(input: {
  analysis: VisualKnowledgeAnalysis;
  nodes: KnowledgeNode[];
  textEvidencePairs?: VisualRelationEvidencePair[];
}): VisualRelationFusionPlan {
  const plan: VisualRelationFusionPlan = { candidates: [], deferred: [], rejected: [] };
  if (!input.analysis.useful || input.analysis.stage !== "analyze") return plan;
  for (const relation of input.analysis.relations) {
    const evidence = relation.evidence.trim();
    if (!structuralEvidence.test(evidence) || coOccurrenceOnly.test(evidence)) {
      plan.rejected.push({ relation, reason: "图片中没有箭头、包含结构、连线或明确层级标注" });
      continue;
    }
    const source = matchEndpoint(relation.source, input.nodes);
    const target = matchEndpoint(relation.target, input.nodes);
    if (!source || !target || source.node.id === target.node.id) {
      plan.rejected.push({ relation, reason: "关系端点无法唯一匹配当前局部知识图谱" });
      continue;
    }
    const relationType = normalize(relation.type);
    const hierarchy = hierarchyTypes.has(relationType);
    if (!hierarchy && !relationTypes.has(relationType)) {
      plan.rejected.push({ relation, reason: "关系类型不在受控本体中" });
      continue;
    }
    if (hierarchy && !hierarchyEvidence.test(evidence)) {
      plan.rejected.push({ relation, reason: "父子关系缺少明确包含或层级视觉证据" });
      continue;
    }
    const sourceIsParent = relationType === normalize("contains") || relationType === normalize("contain") || relationType === normalize("includes") || relationType === normalize("include") || relationType === normalize("包含");
    const parentId = hierarchy ? sourceIsParent ? source.node.id : target.node.id : source.node.id;
    const childId = hierarchy ? sourceIsParent ? target.node.id : source.node.id : target.node.id;
    const kind = hierarchy ? "hierarchy" as const : "related" as const;
    if (hasExistingRelation(input.nodes, parentId, childId, kind)) {
      plan.rejected.push({ relation, reason: "当前知识图谱已经存在等价关系" });
      continue;
    }
    if (reaches(input.nodes, childId, parentId)) {
      plan.rejected.push({ relation, reason: "候选关系会形成循环或反向祖先关系" });
      continue;
    }
    const childNode = input.nodes.find((node) => node.id === childId);
    if (kind === "hierarchy" && childNode?.primaryParentId && childNode.primaryParentId !== parentId) {
      plan.deferred.push({ relation, reason: "目标节点已有主要父级，不能仅凭图片改写原始层级" });
      continue;
    }
    const textEvidenceCount = (input.textEvidencePairs ?? []).find((pair) => pair.sourceNodeId === parentId && pair.targetNodeId === childId && pair.kind === kind)?.evidenceCount ?? 0;
    if (kind === "hierarchy" && textEvidenceCount < 1) {
      plan.deferred.push({ relation, reason: "视觉层级关系需要至少一条独立文字证据交叉支持" });
      continue;
    }
    if (kind === "related" && input.analysis.relevanceScore < .85) {
      plan.deferred.push({ relation, reason: "跨节点关联未达到 0.85 的高相关阈值" });
      continue;
    }
    const confidence = Math.min(.98, input.analysis.relevanceScore * source.score * target.score * (kind === "hierarchy" ? .98 : .9));
    plan.candidates.push({
      id: `visual-relation:${parentId}:${childId}:${kind}`,
      operation: "add_visual_relation",
      sourceNodeId: parentId,
      targetNodeId: childId,
      kind,
      confidence,
      visualEvidence: evidence,
      textEvidenceCount,
      reason: kind === "hierarchy" ? "图片结构与独立文字证据共同支持父子关系" : "图片中存在明确连线且达到高相关阈值",
      defaultSelected: false,
    });
  }
  plan.candidates = plan.candidates.sort((left, right) => right.confidence - left.confidence).slice(0, 2);
  return plan;
}

const reaches = (nodes: KnowledgeNode[], startId: string, targetId: string) => {
  const queue = [startId];
  const seen = new Set<string>();
  while (queue.length) {
    const current = queue.shift()!;
    if (current === targetId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    nodes.filter((node) => node.primaryParentId === current || node.additionalParentIds.includes(current)).forEach((node) => queue.push(node.id));
  }
  return false;
};

export function applyVisualRelationCandidates(input: {
  nodes: KnowledgeNode[];
  candidates: VisualRelationCandidate[];
  decisions: Record<string, "accept" | "reject">;
}) {
  let nodes = input.nodes.map((node) => ({ ...node, position: { ...node.position }, additionalParentIds: [...node.additionalParentIds] }));
  const appliedCandidateIds: string[] = [];
  let hierarchyChanged = false;
  input.candidates.filter((candidate) => input.decisions[candidate.id] === "accept").forEach((candidate) => {
    const parent = nodes.find((node) => node.id === candidate.sourceNodeId);
    const child = nodes.find((node) => node.id === candidate.targetNodeId);
    if (!parent || !child || parent.id === child.id) throw new Error(`INVALID_VISUAL_RELATION_CANDIDATE:${candidate.id}`);
    if (reaches(nodes, child.id, parent.id)) throw new Error(`VISUAL_RELATION_CYCLE:${candidate.id}`);
    if (candidate.kind === "hierarchy") {
      if (child.primaryParentId && child.primaryParentId !== parent.id) throw new Error(`VISUAL_RELATION_REPARENT_REQUIRES_SEPARATE_REVIEW:${candidate.id}`);
      if (child.primaryParentId === parent.id) return;
      nodes = nodes.map((node) => node.id === child.id ? { ...node, primaryParentId: parent.id, additionalParentIds: node.additionalParentIds.filter((id) => id !== parent.id), detached: false } : node);
      nodes = refreshDepths(nodes);
      hierarchyChanged = true;
    } else {
      if (child.primaryParentId === parent.id || child.additionalParentIds.includes(parent.id)) return;
      nodes = nodes.map((node) => node.id === child.id ? { ...node, additionalParentIds: [...node.additionalParentIds, parent.id] } : node);
    }
    appliedCandidateIds.push(candidate.id);
  });
  return { nodes, appliedCandidateIds, hierarchyChanged };
}
