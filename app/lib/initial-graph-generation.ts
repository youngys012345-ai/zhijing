import { formatLearningMapTitle } from "./learning-map-title.js";

export type InitialGraphNode = {
  id: string;
  title: string;
  parentId: string | null;
  relatedIds?: string[];
  description: string;
  keyPoints: string[];
};

export type InitialGraphRelation = {
  sourceId: string;
  targetId: string;
  kind: "hierarchy" | "related";
  label: string;
};

export type InitialKnowledgeGraph = {
  title: string;
  description: string;
  nodes: InitialGraphNode[];
  relations: InitialGraphRelation[];
};

export const initialGraphSystemPrompt = `你是“知径”的知识图谱构建器。用户只会提供一个主题，也可能补充学习目标。你的任务不是编写课程目录，而是构建一张紧凑、具体、覆盖主要技术脉络的实体关系图。

先在内部完成以下步骤，但不要输出过程：
1. 确定一个简短的中心主题节点，不复述学习目标。
2. 先规划覆盖骨架：若主题存在技术演进，优先提取 4—7 个关键代际或范式作为主干；否则使用“基础机制 → 核心方法 → 系统/工具 → 应用/工程 → 前沿”的依赖主干。
3. 再补充 4—8 个能代表关键分支、工程落地或前沿方向的具体技术实体，使总节点保持 9—14 个。
4. 节点优先使用公认的技术名词、算法、架构、模型、机制或系统名称；把代表性例子放入 description/keyPoints，不要把解释句塞进标题。
5. 删除同义重复、过于宽泛、无法单独成立或只是学习动作的候选项。
6. 建立一棵从中心主题可达的主干，并补充 2—4 条有意义的跨分支关系，表达分支汇合、技术依赖或工程落地。
7. 检查每条关系的两端都存在，且不存在自环；检查图谱不是所有节点都直接挂在根节点下的扁平清单。

只输出合法 JSON，不要 Markdown、前后缀或解释。结构必须为：
{"title":"学习主题 学习地图","description":"完整概括本知识库将覆盖的核心内容与边界","rootId":"root","nodes":[{"id":"root","title":"中心主题","type":"topic","description":"一句话定义","keyPoints":["关键事实1","关键事实2"]}],"relations":[{"sourceId":"root","targetId":"node-id","kind":"hierarchy","label":"包含"}]}

图谱命名规则：
- title 必须严格使用“用户学习主题 + 学习地图”，不要扩写学习目标、范围或节点名称。
- 即使不确定 title，也不要自行创造长标题；产品会以用户输入的主题作为最终名称。
- 图谱顶层 description 是知识库简介，必须用一句完整的话概括本知识库覆盖的核心概念、技术关系或学习范围，不要写“学习空间”“知识图谱”等空泛占位语。

节点规则：
- title 必须是可检索的技术实体名或简短范式名，中文尽量不超过 10 字，英文不超过 5 个单词，总长度不超过 24 个字符；不要写完整句子。
- 优先使用“CNN”“ResNet”“Vision Transformer”“CLIP”“端侧部署”等规范名称；如果节点表达技术代际，可使用“CNN 时代”“ViT 时代”，并把 AlexNet→ResNet、ViT/Swin/MAE 等例子放入 keyPoints。
- 节点应是概念、技术、组件、方法、机制、指标或问题；不要把“基础知识、核心概念、进阶内容、应用实践、学习路径”等章节名当作节点。
- 不要创建“理解……、学习……、掌握……、如何……、为什么……”这类动作或问题节点。
- description 只写该实体的定义或作用，12—32 个中文字；不要写学习建议、背景铺垫或多个并列段落。
- keyPoints 写 2—3 条短事实、组成或约束，每条尽量不超过 16 个中文字；不要写“学习、理解、掌握”等任务指令。

关系规则：
- hierarchy 表示主干结构，方向固定为“较宽/前置实体 → 较窄/后续实体”，每个非根节点只能有一个主干父节点。
- related 表示跨分支的依赖、使用、影响、对比或度量关系；label 使用“依赖、使用、影响、度量、对比、实现”等简短动词。
- 不能只靠上下排列暗示关系；每个非根节点都必须出现在至少一条关系中。
- 技术演进主题应形成可读主链，同时允许像“高效小模型 → 端侧部署”“多模态大模型 → 工程落地”这样的分支汇合；不要为了凑层级制造“第一章/第二章”。

反例："理解推理系统的核心概念"、"基础知识"、"应用实践"。
正例："推理服务"、"连续批处理"、"KV Cache"、"GPU 调度"。`;

const genericTitles = new Set([
  "基础", "基础知识", "入门", "核心", "核心概念", "基本概念", "进阶", "进阶内容", "高级内容",
  "应用", "应用实践", "实践", "实战", "学习", "学习路径", "知识体系", "概述", "简介", "总结", "其他", "扩展",
]);

const actionTitlePattern = /^(?:理解|学习|掌握|了解|认识|探索|分析|研究|熟悉|如何|为什么|怎样|怎么)/u;
const taskPrefixPattern = /^(?:学习|理解|掌握|了解|认识|探索|分析|研究|熟悉)\s*/u;

function compactText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  return Array.from(value.trim().replace(/\s+/g, " ")).slice(0, maxLength).join("").trim();
}

function sanitizeId(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
}

function normalizeTitle(value: unknown) {
  const title = compactText(value, 24).replace(/^[\s“”‘’"'【】《》]+|[\s“”‘’"'【】《》]+$/gu, "");
  if (!title || genericTitles.has(title) || actionTitlePattern.test(title) || /[。！？!?；;]/u.test(title)) return "";
  return title;
}

function titleKey(value: string) {
  return value.toLocaleLowerCase().replace(/[\s\-_—·/()（）]+/gu, "");
}

function normalizeDescription(value: unknown, title: string) {
  const description = compactText(value, 48).replace(/^(?:本节点|该节点|本知识点)(?:介绍|描述|讲解)?[:：]?/u, "");
  return description || `${title}在该主题中的定义与核心作用。`;
}

function normalizeKeyPoints(value: unknown, title: string) {
  const points = Array.isArray(value)
    ? value.flatMap((point) => {
      const text = compactText(point, 28).replace(taskPrefixPattern, "").replace(/^[：:、，,\s]+/u, "");
      return text ? [text] : [];
    })
    : [];
  return Array.from(new Set(points)).slice(0, 3).length
    ? Array.from(new Set(points)).slice(0, 3)
    : [`${title}的核心定义`, `${title}的关键作用`];
}

function createsCycle(parentById: Map<string, string>, parentId: string, childId: string) {
  let cursor: string | undefined = parentId;
  const visited = new Set<string>();
  while (cursor) {
    if (cursor === childId) return true;
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = parentById.get(cursor);
  }
  return false;
}

export function normalizeInitialGraph(value: unknown, fallbackTitle: string): InitialKnowledgeGraph {
  if (!value || typeof value !== "object") throw new Error("MODEL_OUTPUT_INVALID");
  const raw = value as { title?: unknown; description?: unknown; rootId?: unknown; nodes?: unknown; relations?: unknown };
  if (!Array.isArray(raw.nodes)) throw new Error("MODEL_OUTPUT_INVALID");

  const idAliases = new Map<string, string>();
  const usedIds = new Set<string>();
  const usedOriginalIds = new Set<string>();
  const usedTitles = new Set<string>();
  const legacyParents = new Map<string, string>();
  const nodes: InitialGraphNode[] = [];

  for (const [rawIndex, item] of raw.nodes.slice(0, 18).entries()) {
    if (!item || typeof item !== "object") continue;
    const node = item as { id?: unknown; title?: unknown; parentId?: unknown; description?: unknown; keyPoints?: unknown };
    const originalId = typeof node.id === "string" ? node.id.trim() : "";
    if (originalId && usedOriginalIds.has(originalId)) continue;
    const sanitizedId = sanitizeId(node.id);
    const id = sanitizedId || `node-${rawIndex + 1}`;
    const title = normalizeTitle(node.title);
    const normalizedTitle = titleKey(title);
    if (!title || usedIds.has(id) || usedTitles.has(normalizedTitle)) continue;
    usedIds.add(id);
    if (originalId) usedOriginalIds.add(originalId);
    usedTitles.add(normalizedTitle);
    idAliases.set(originalId, id);
    idAliases.set(id, id);
    nodes.push({
      id,
      title,
      parentId: null,
      description: normalizeDescription(node.description, title),
      keyPoints: normalizeKeyPoints(node.keyPoints, title),
    });
    if (typeof node.parentId === "string" && node.parentId.trim()) legacyParents.set(id, node.parentId.trim());
  }

  if (nodes.length < 4) throw new Error("MODEL_OUTPUT_INVALID");
  const limitedNodes = nodes.slice(0, 14);
  const allowedIds = new Set(limitedNodes.map((node) => node.id));
  const requestedRootId = typeof raw.rootId === "string" ? idAliases.get(raw.rootId.trim()) : undefined;
  const legacyRoot = limitedNodes.find((node) => !legacyParents.has(node.id));
  const rootId = requestedRootId && allowedIds.has(requestedRootId) ? requestedRootId : (legacyRoot?.id ?? limitedNodes[0].id);

  const relationCandidates: InitialGraphRelation[] = [];
  const relationKeys = new Set<string>();
  const addRelation = (sourceValue: unknown, targetValue: unknown, kindValue: unknown, labelValue: unknown) => {
    if (typeof sourceValue !== "string" || typeof targetValue !== "string") return;
    const sourceId = idAliases.get(sourceValue.trim()) ?? sanitizeId(sourceValue);
    const targetId = idAliases.get(targetValue.trim()) ?? sanitizeId(targetValue);
    if (!allowedIds.has(sourceId) || !allowedIds.has(targetId) || sourceId === targetId) return;
    const normalizedKind = typeof kindValue === "string" ? kindValue.trim().toLocaleLowerCase() : "";
    const kind = ["related", "relation", "cross", "association", "关联", "相关", "依赖"].includes(normalizedKind) ? "related" : "hierarchy";
    const label = compactText(labelValue, 12) || (kind === "hierarchy" ? "包含" : "关联");
    const key = `${sourceId}|${targetId}|${kind}`;
    if (relationKeys.has(key)) return;
    relationKeys.add(key);
    relationCandidates.push({ sourceId, targetId, kind, label });
  };

  if (Array.isArray(raw.relations)) {
    for (const item of raw.relations.slice(0, 32)) {
      if (!item || typeof item !== "object") continue;
      const relation = item as { sourceId?: unknown; targetId?: unknown; kind?: unknown; label?: unknown };
      addRelation(relation.sourceId, relation.targetId, relation.kind, relation.label);
    }
  }
  for (const [childId, legacyParentId] of legacyParents) addRelation(legacyParentId, childId, "hierarchy", "包含");

  const primaryParents = new Map<string, string>();
  const reachable = new Set<string>([rootId]);
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const relation of relationCandidates) {
      if (relation.kind !== "hierarchy" || relation.targetId === rootId || primaryParents.has(relation.targetId)) continue;
      if (!reachable.has(relation.sourceId) || createsCycle(primaryParents, relation.sourceId, relation.targetId)) continue;
      primaryParents.set(relation.targetId, relation.sourceId);
      reachable.add(relation.targetId);
      progressed = true;
    }
  }
  for (const node of limitedNodes) {
    if (node.id !== rootId && !primaryParents.has(node.id)) primaryParents.set(node.id, rootId);
  }

  const acceptedRelations: InitialGraphRelation[] = [];
  for (const [targetId, sourceId] of primaryParents) {
    const matched = relationCandidates.find((relation) => relation.kind === "hierarchy" && relation.sourceId === sourceId && relation.targetId === targetId);
    acceptedRelations.push(matched ?? { sourceId, targetId, kind: "hierarchy", label: "包含" });
  }

  let relatedCount = 0;
  for (const relation of relationCandidates) {
    if (relatedCount >= 4) break;
    const isPrimary = primaryParents.get(relation.targetId) === relation.sourceId;
    if (isPrimary || relation.targetId === rootId || relation.sourceId === rootId && relation.kind === "hierarchy") continue;
    const duplicate = acceptedRelations.some((item) => item.sourceId === relation.sourceId && item.targetId === relation.targetId)
      || acceptedRelations.some((item) => item.kind === "related" && item.sourceId === relation.targetId && item.targetId === relation.sourceId);
    if (duplicate) continue;
    acceptedRelations.push({ ...relation, kind: "related" });
    relatedCount += 1;
  }

  const normalizedNodes = limitedNodes.map((node) => {
    const relatedIds = acceptedRelations
      .filter((relation) => relation.kind === "related" && relation.targetId === node.id)
      .map((relation) => relation.sourceId)
      .filter((id) => id !== primaryParents.get(node.id));
    return {
      ...node,
      parentId: node.id === rootId ? null : (primaryParents.get(node.id) ?? rootId),
      ...(relatedIds.length ? { relatedIds: Array.from(new Set(relatedIds)).slice(0, 2) } : {}),
    };
  });

  return {
    title: formatLearningMapTitle(fallbackTitle),
    description: compactText(raw.description, 72) || `围绕${compactText(fallbackTitle, 36)}建立的核心概念与关系图谱。`,
    nodes: normalizedNodes,
    relations: acceptedRelations,
  };
}

export function initialGraphQualityIssues(graph: InitialKnowledgeGraph) {
  const issues: string[] = [];
  const parentById = new Map(graph.nodes.filter((node) => node.parentId).map((node) => [node.id, node.parentId!]));
  const depthOf = (nodeId: string) => {
    let depth = 0;
    let cursor = parentById.get(nodeId);
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      depth += 1;
      cursor = parentById.get(cursor);
    }
    return depth;
  };
  const root = graph.nodes.find((node) => node.parentId === null);
  const rootChildren = root ? graph.nodes.filter((node) => node.parentId === root.id).length : 0;
  const maximumDepth = Math.max(0, ...graph.nodes.map((node) => depthOf(node.id)));
  const relatedRelations = graph.relations.filter((relation) => relation.kind === "related").length;

  if (graph.nodes.length < 8) issues.push("节点不足 8 个，尚未覆盖主题的主要技术脉络");
  if (graph.nodes.length > 14) issues.push("节点超过 14 个，初始图谱不够聚焦");
  if (maximumDepth < 2) issues.push("图谱过于扁平，需要形成至少两层技术依赖或演进结构");
  if (graph.nodes.length >= 8 && rootChildren >= Math.ceil((graph.nodes.length - 1) * 0.75)) issues.push("大多数节点直接挂在根节点下，需要整理为主干与分支");
  if (graph.nodes.length >= 8 && relatedRelations < 1) issues.push("缺少跨分支依赖或汇合关系");
  if (graph.nodes.some((node) => Array.from(node.title).length > 24)) issues.push("存在过长节点标题，应改为具体技术名词并把解释移入知识卡片");
  return issues;
}
