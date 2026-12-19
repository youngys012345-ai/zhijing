export type KnowledgeQaNode = {
  id: string;
  title: string;
  primaryParentId?: string | null;
  additionalParentIds?: string[];
};

export type KnowledgeQaDocument = {
  summary?: string;
  sections: { title: string; body: string }[];
  keyPoints: string[];
  sourceDocumentIds?: string[];
  mediaRefs?: { assetId: string; caption: string; altText: string; sourceRefId?: string }[];
  blocks?: ({ id: string; type: "paragraph"; title?: string; text: string } | { id: string; type: "bullet-list"; title?: string; items: string[] } | { id: string; type: "quote"; text: string; attribution?: string; sourceRefId?: string } | { id: string; type: "image"; assetId: string; caption?: string; altText?: string; sourceRefId?: string })[];
};

export type KnowledgeQaSourceDocument = { id: string; name: string; content: string };

export type KnowledgeQaConversation = {
  id: string;
  title: string;
  tags: string[];
  archived?: boolean;
  trashedAt?: string;
  messages: { role: "user" | "ai"; text: string }[];
};

export type KnowledgeQaSource = {
  id: string;
  nodeId: string;
  title: string;
  kind: "knowledge-card" | "archived-conversation" | "source-document" | "image";
  excerpt: string;
  score: number;
  documentId?: string;
  locatorLabel?: string;
  assetId?: string;
};

const chineseStopTerms = new Set(["什么", "如何", "介绍", "解释", "知识", "核心", "框架", "关系", "节点", "其他", "之间", "这个", "哪些", "可以", "结合", "基于", "请问", "请介绍"]);
const semanticTermGroups = [
  ["首字", "第一个词", "首个词", "首 token", "首token", "ttft"],
  ["显存", "gpu 内存", "gpu内存", "设备内存"],
  ["碎片", "零散", "不连续"],
  ["图像", "图片", "视觉"],
  ["文本", "文字", "语言"],
  ["对齐", "同一个表示空间", "共同表示空间"],
  ["检索增强生成", "先找外部资料再回答", "先检索再生成", "rag"],
  ["外部证据", "外部资料", "无依据回答", "可靠"],
  ["向量", "嵌入", "embedding"],
  ["近邻", "最相似", "相似内容", "相似向量"],
  ["数据并行", "多机训练", "多台机器一起训练"],
  ["梯度同步", "汇总梯度", "聚合梯度"],
  ["低比特", "少位数", "量化", "int8", "int4"],
] as const;

function normalize(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("zh-CN").replace(/\s+/g, " ").trim();
}

function queryTerms(question: string) {
  const normalized = normalize(question);
  const terms = new Set<string>();
  normalized.match(/[a-z0-9][a-z0-9.+#/_-]{1,}/g)?.forEach((term) => terms.add(term));
  normalized.match(/[\u3400-\u9fff]{2,}/g)?.forEach((chunk) => {
    if (chunk.length <= 6 && !chineseStopTerms.has(chunk)) terms.add(chunk);
    for (let size = Math.min(4, chunk.length); size >= 2; size -= 1) {
      for (let index = 0; index <= chunk.length - size; index += 1) {
        const term = chunk.slice(index, index + size);
        if (!chineseStopTerms.has(term)) terms.add(term);
      }
    }
  });
  semanticTermGroups.forEach((group) => {
    if (!group.some((term) => normalized.includes(normalize(term)))) return;
    group.forEach((term) => terms.add(normalize(term)));
  });
  return [...terms].filter((term) => term.length >= 2).sort((left, right) => right.length - left.length).slice(0, 48);
}

function relevance(text: string, terms: string[], title = false) {
  const normalized = normalize(text);
  let score = 0;
  for (const term of terms) {
    if (!normalized.includes(term)) continue;
    score += (title ? 8 : 2) + Math.min(4, term.length / 2);
  }
  return score;
}

function countOccurrences(text: string, term: string) {
  if (!term || !text) return 0;
  let count = 0;
  let offset = 0;
  while ((offset = text.indexOf(term, offset)) >= 0) {
    count += 1;
    offset += Math.max(1, term.length);
  }
  return count;
}

function bm25Scores(terms: string[], corpora: string[]) {
  if (!terms.length || !corpora.length) return corpora.map(() => 0);
  const normalizedCorpora = corpora.map(normalize);
  const lengths = normalizedCorpora.map((corpus) => Math.max(1, corpus.length / 4));
  const averageLength = lengths.reduce((total, length) => total + length, 0) / lengths.length;
  const documentFrequency = new Map(terms.map((term) => [term, normalizedCorpora.filter((corpus) => corpus.includes(term)).length]));
  return normalizedCorpora.map((corpus, index) => terms.reduce((score, term) => {
    const frequency = countOccurrences(corpus, term);
    if (!frequency) return score;
    const df = documentFrequency.get(term) ?? 0;
    const inverseFrequency = Math.log(1 + (normalizedCorpora.length - df + 0.5) / (df + 0.5));
    const denominator = frequency + 1.2 * (0.25 + 0.75 * lengths[index] / averageLength);
    return score + inverseFrequency * (frequency * 2.2) / denominator;
  }, 0));
}

const relationIntentPattern = /关系|关联|结构|框架|组成|包括|包含|上位|下级|父级|子级|分支|路径|体系/;

function rankKnowledgeSources(candidates: KnowledgeQaSource[], limit: number, diversifyNodes: boolean) {
  const maximum = Math.max(1, Math.min(8, limit));
  const sorted = [...candidates].sort((left, right) => right.score - left.score || left.title.localeCompare(right.title, "zh-CN"));
  if (!diversifyNodes) return sorted.slice(0, maximum);

  // Relation questions need more than repeated evidence about one entity. Take
  // the best result for each matched graph node first, then use the remaining
  // budget for additional documents/images from those nodes.
  const selected: KnowledgeQaSource[] = [];
  const selectedIds = new Set<string>();
  const coveredNodes = new Set<string>();
  for (const candidate of sorted) {
    if (coveredNodes.has(candidate.nodeId)) continue;
    selected.push(candidate);
    selectedIds.add(candidate.id);
    coveredNodes.add(candidate.nodeId);
    if (selected.length >= maximum) return selected;
  }
  for (const candidate of sorted) {
    if (selectedIds.has(candidate.id)) continue;
    selected.push(candidate);
    if (selected.length >= maximum) break;
  }
  return selected;
}

const knowledgeBlockText = (block: NonNullable<KnowledgeQaDocument["blocks"]>[number]) => block.type === "paragraph"
  ? [block.title, block.text].filter(Boolean).join(" ")
  : block.type === "bullet-list"
    ? [block.title, ...block.items].filter(Boolean).join(" ")
    : block.type === "quote"
      ? [block.text, block.attribution].filter(Boolean).join(" ")
      : [block.caption, block.altText].filter(Boolean).join(" ");

function excerptAround(text: string, terms: string[], maximum = 900) {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= maximum) return compact;
  const normalized = normalize(compact);
  const firstMatch = terms.map((term) => normalized.indexOf(term)).filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, firstMatch - 180);
  const slice = compact.slice(start, start + maximum);
  return `${start > 0 ? "…" : ""}${slice}${start + maximum < compact.length ? "…" : ""}`;
}

/**
 * Deterministic first-stage retrieval. It only receives the active library's
 * snapshot, so data from another graph cannot enter the model context.
 */
export function retrieveKnowledgeContext(
  question: string,
  nodes: KnowledgeQaNode[],
  documents: Record<string, KnowledgeQaDocument>,
  conversations: KnowledgeQaConversation[],
  sourceDocuments: KnowledgeQaSourceDocument[] = [],
  limit = 5,
): KnowledgeQaSource[] {
  const terms = queryTerms(question);
  if (!terms.length) return [];

  const nodeCorpora = nodes.map((node) => {
    const document = documents[node.id];
    return [node.title, document?.summary, ...(document?.sections ?? []).flatMap((section) => [section.title, section.body]), ...(document?.keyPoints ?? []), ...(document?.mediaRefs ?? []).flatMap((media) => [media.caption, media.altText]), ...(document?.blocks ?? []).map(knowledgeBlockText)].filter(Boolean).join("\n");
  });
  const sparseScores = bm25Scores(terms, nodeCorpora);
  const directNodeScores = new Map(nodes.map((node, index) => {
    const document = documents[node.id];
    const body = document ? [document.summary, ...document.sections.flatMap((section) => [section.title, section.body]), ...document.keyPoints, ...(document.mediaRefs ?? []).flatMap((media) => [media.caption, media.altText]), ...(document.blocks ?? []).map(knowledgeBlockText)].filter(Boolean).join("\n") : "";
    return [node.id, relevance(node.title, terms, true) + relevance(body, terms) + sparseScores[index] * 2.4];
  }));
  const structuralBoosts = new Map<string, number>();
  if (relationIntentPattern.test(question)) {
    const strongSeeds = nodes.filter((node) => (directNodeScores.get(node.id) ?? 0) >= 8);
    strongSeeds.forEach((seed) => {
      const neighborIds = new Set<string>([
        ...(seed.primaryParentId ? [seed.primaryParentId] : []),
        ...(seed.additionalParentIds ?? []),
        ...nodes.filter((node) => node.primaryParentId === seed.id || node.additionalParentIds?.includes(seed.id)).map((node) => node.id),
      ]);
      neighborIds.forEach((nodeId) => structuralBoosts.set(nodeId, Math.max(structuralBoosts.get(nodeId) ?? 0, Math.min(8, (directNodeScores.get(seed.id) ?? 0) * 0.24))));
    });
  }

  const candidates: KnowledgeQaSource[] = [];
  for (const node of nodes) {
    const document = documents[node.id];
    const documentText = document
      ? [document.summary, ...document.sections.flatMap((section) => [section.title, section.body]), ...document.keyPoints, ...(document.mediaRefs ?? []).flatMap((media) => [media.caption, media.altText]), ...(document.blocks ?? []).map(knowledgeBlockText)].filter(Boolean).join("\n")
      : "";
    const titleScore = relevance(node.title, terms, true);
    const bodyScore = relevance(documentText, terms);
    const nodeScore = (directNodeScores.get(node.id) ?? titleScore + bodyScore) + (structuralBoosts.get(node.id) ?? 0);
    if (nodeScore >= 5) {
      candidates.push({
        id: `knowledge-card:${node.id}`,
        nodeId: node.id,
        title: node.title,
        kind: "knowledge-card",
        excerpt: excerptAround([document?.summary, documentText].filter(Boolean).join("\n"), terms) || node.title,
        score: nodeScore,
      });
    }

    (document?.mediaRefs ?? []).forEach((media) => {
      const sourceRefId = media.sourceRefId ?? `image:${media.assetId}`;
      const mediaBlocks = (document.blocks ?? []).filter((block) => block.id.endsWith(`:${media.assetId}`) || ("sourceRefId" in block && block.sourceRefId === sourceRefId));
      const mediaText = [media.caption, media.altText, ...mediaBlocks.map(knowledgeBlockText)].filter(Boolean).join("\n");
      const mediaScore = relevance(media.caption, terms, true) + relevance(mediaText, terms) + Math.min(3, nodeScore * .06);
      if (mediaScore < 5) return;
      candidates.push({
        id: `image:${media.assetId}:${node.id}`,
        nodeId: node.id,
        title: `${node.title} · ${media.caption || "视觉材料"}`,
        kind: "image",
        excerpt: excerptAround(mediaText, terms),
        score: mediaScore,
        assetId: media.assetId,
      });
    });

    conversations
      .filter((conversation) => conversation.archived && !conversation.trashedAt && conversation.tags.includes(node.id))
      .forEach((conversation) => {
        const conversationText = conversation.messages.map((message) => message.text).join("\n");
        const conversationScore = relevance(conversation.title, terms, true) + relevance(conversationText, terms) + Math.min(4, nodeScore * 0.08);
        if (conversationScore < 5) return;
        candidates.push({
          id: `archived-conversation:${conversation.id}:${node.id}`,
          nodeId: node.id,
          title: `${node.title} · ${conversation.title}`,
          kind: "archived-conversation",
          excerpt: excerptAround(conversationText, terms),
          score: conversationScore,
        });
      });

    (document?.sourceDocumentIds ?? []).forEach((documentId) => {
      const sourceDocument = sourceDocuments.find((item) => item.id === documentId);
      if (!sourceDocument) return;
      const sourceScore = relevance(sourceDocument.name, terms, true) + relevance(sourceDocument.content, terms) + Math.min(4, nodeScore * 0.08);
      if (sourceScore < 5) return;
      const located = bestDocumentEvidenceSegment(sourceDocument.content, terms);
      candidates.push({
        id: `source-document:${sourceDocument.id}:${node.id}`,
        nodeId: node.id,
        title: `${node.title} · ${sourceDocument.name}`,
        kind: "source-document",
        excerpt: excerptAround(located?.content ?? sourceDocument.content, terms),
        score: sourceScore,
        documentId: sourceDocument.id,
        locatorLabel: located?.label,
      });
    });
  }

  return rankKnowledgeSources(candidates, limit, relationIntentPattern.test(question));
}

import { bestDocumentEvidenceSegment } from "./document-evidence.ts";

