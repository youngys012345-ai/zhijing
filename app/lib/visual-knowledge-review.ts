import { cloneKnowledgeCard, migrateKnowledgeCardToV2, type KnowledgeCardContent } from "./knowledge-assets.ts";
import type { VisualKnowledgeAnalysis } from "./visual-knowledge-analysis.ts";

export type VisualAttachMediaCandidate = {
  id: string;
  operation: "attach_media";
  targetNodeId: string;
  assetId: string;
  caption: string;
  altText: string;
  summary: string;
  confidence: number;
  reason: string;
  imageType: VisualKnowledgeAnalysis["imageType"];
  evidenceFacts: string[];
  defaultSelected: false;
};

export type VisualContentCandidate = {
  id: string;
  operation: "add_visual_summary" | "add_visual_facts" | "add_visual_ocr";
  targetNodeId: string;
  assetId: string;
  proposedContent: string;
  confidence: number;
  reason: string;
  imageType: VisualKnowledgeAnalysis["imageType"];
  defaultSelected: false;
};

export type VisualKnowledgeReviewCandidate = VisualAttachMediaCandidate | VisualContentCandidate;
export type VisualKnowledgeReviewDecision = "accept" | "edit" | "reject";
export type VisualAttachMediaDecision = VisualKnowledgeReviewDecision;

type CandidateInput = {
  assetId: string;
  currentNodeId: string;
  analysis: VisualKnowledgeAnalysis;
  documents: Record<string, KnowledgeCardContent>;
};

const unique = <T>(values: T[]) => Array.from(new Set(values));
const normalize = (value: string) => value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("zh-CN");
const visualBlockId = (operation: VisualContentCandidate["operation"], assetId: string) => `visual-${operation.replace("add_visual_", "")}:${assetId}`;

/**
 * Turns a model preview into an explicit review plan. Suggestions below the
 * attachment threshold, the current card, and cards that already reference the
 * asset are deliberately excluded. The model never mutates a card directly.
 */
export function createVisualAttachMediaCandidates({ assetId, currentNodeId, analysis, documents }: CandidateInput): VisualAttachMediaCandidate[] {
  if (!assetId || analysis.stage !== "analyze" || !analysis.useful) return [];
  return analysis.suggestedNodes
    .filter((suggestion) => suggestion.confidence >= .72 && suggestion.nodeId !== currentNodeId)
    .filter((suggestion) => !(documents[suggestion.nodeId]?.mediaRefs ?? []).some((reference) => reference.assetId === assetId))
    .slice(0, 2)
    .map((suggestion) => ({
      id: `attach-media:${assetId}:${suggestion.nodeId}`,
      operation: "attach_media" as const,
      targetNodeId: suggestion.nodeId,
      assetId,
      caption: analysis.caption,
      altText: analysis.altText,
      summary: analysis.summary,
      confidence: suggestion.confidence,
      reason: suggestion.reason,
      imageType: analysis.imageType,
      evidenceFacts: unique(analysis.visualFacts.map((fact) => fact.trim()).filter(Boolean)).slice(0, 8),
      defaultSelected: false as const,
    }));
}

export function createVisualKnowledgeReviewCandidates(input: CandidateInput): VisualKnowledgeReviewCandidate[] {
  const { assetId, currentNodeId, analysis, documents } = input;
  if (!assetId || analysis.stage !== "analyze" || !analysis.useful) return [];
  const current = migrateKnowledgeCardToV2(documents[currentNodeId] ?? { sections: [], keyPoints: [] });
  const blockIds = new Set((current.blocks ?? []).map((block) => block.id));
  const existingText = [current.summary ?? "", ...current.sections.map((section) => section.body), ...current.keyPoints].map(normalize);
  const contentCandidates: VisualContentCandidate[] = [];
  const pushContent = (operation: VisualContentCandidate["operation"], content: string, reason: string, confidence: number) => {
    const proposedContent = content.trim();
    if (!proposedContent || blockIds.has(visualBlockId(operation, assetId)) || existingText.includes(normalize(proposedContent))) return;
    contentCandidates.push({ id: `${operation}:${assetId}:${currentNodeId}`, operation, targetNodeId: currentNodeId, assetId, proposedContent, confidence, reason, imageType: analysis.imageType, defaultSelected: false });
  };
  pushContent("add_visual_summary", analysis.summary, "把图片中的核心含义补充到当前知识卡片", analysis.relevanceScore);
  pushContent("add_visual_facts", unique(analysis.visualFacts.map((fact) => fact.trim()).filter(Boolean)).slice(0, 8).join("\n"), "保存图片中可直接核验的视觉事实", analysis.relevanceScore);
  pushContent("add_visual_ocr", analysis.ocrText, "保存模型识别的图片文字，便于检索与人工校对", Math.min(analysis.relevanceScore, .82));
  return [...contentCandidates, ...createVisualAttachMediaCandidates(input)];
}

export function applyVisualKnowledgeReviewCandidates(input: {
  documents: Record<string, KnowledgeCardContent>;
  candidates: VisualKnowledgeReviewCandidate[];
  decisions: Record<string, VisualKnowledgeReviewDecision>;
  editedContent?: Record<string, string>;
  updatedAt?: string;
}) {
  const documents = Object.fromEntries(Object.entries(input.documents).map(([nodeId, card]) => [nodeId, cloneKnowledgeCard(card)]));
  const appliedCandidateIds: string[] = [];
  const changedNodeIds: string[] = [];

  input.candidates.filter((candidate) => input.decisions[candidate.id] === "accept" || input.decisions[candidate.id] === "edit").forEach((candidate) => {
    if (!candidate.assetId || !candidate.targetNodeId) throw new Error(`INVALID_VISUAL_REVIEW_CANDIDATE:${candidate.id}`);
    const current = migrateKnowledgeCardToV2(documents[candidate.targetNodeId] ?? { sections: [], keyPoints: [] });
    const sourceRefId = `image:${candidate.assetId}`;
    const sourceRefs = (current.sourceRefs ?? []).some((reference) => reference.id === sourceRefId) ? current.sourceRefs ?? [] : [...(current.sourceRefs ?? []), {
        id: sourceRefId,
        sourceType: "image" as const,
        sourceId: candidate.assetId,
        label: candidate.operation === "attach_media" ? candidate.caption || "视觉材料" : "视觉分析材料",
      }];
    if (candidate.operation === "attach_media") {
      if ((current.mediaRefs ?? []).some((reference) => reference.assetId === candidate.assetId)) return;
      documents[candidate.targetNodeId] = {
        ...current,
        mediaRefs: [...(current.mediaRefs ?? []), { assetId: candidate.assetId, caption: candidate.caption, altText: candidate.altText, sourceRefId }],
        blocks: [...(current.blocks ?? []), { id: `visual-image:${candidate.assetId}`, type: "image", assetId: candidate.assetId, caption: candidate.caption, altText: candidate.altText, sourceRefId }],
        sourceRefs: sourceRefs.map((reference) => reference.id === sourceRefId ? { ...reference, excerpt: candidate.summary || candidate.evidenceFacts.join("；") } : reference),
        ...(input.updatedAt ? { updatedAt: input.updatedAt } : {}),
      };
    } else {
      const proposedContent = (input.decisions[candidate.id] === "edit" ? input.editedContent?.[candidate.id] : candidate.proposedContent)?.trim() ?? "";
      if (!proposedContent) throw new Error(`EMPTY_VISUAL_CONTENT_CANDIDATE:${candidate.id}`);
      const blockId = visualBlockId(candidate.operation, candidate.assetId);
      if ((current.blocks ?? []).some((block) => block.id === blockId)) return;
      const blocks = [...(current.blocks ?? [])];
      let sections = [...current.sections];
      let keyPoints = [...current.keyPoints];
      if (candidate.operation === "add_visual_summary") {
        blocks.push({ id: blockId, type: "paragraph", title: "视觉分析", text: proposedContent });
        sections = [...sections, { title: "视觉分析", body: proposedContent }];
      } else if (candidate.operation === "add_visual_facts") {
        const facts = unique(proposedContent.split(/\r?\n/u).map((fact) => fact.trim()).filter(Boolean)).slice(0, 12);
        blocks.push({ id: blockId, type: "bullet-list", title: "图片可见事实", items: facts });
        keyPoints = unique([...keyPoints, ...facts]).slice(0, 30);
      } else {
        blocks.push({ id: blockId, type: "quote", text: proposedContent, attribution: "图片 OCR（模型识别，需人工核对）", sourceRefId });
        sections = [...sections, { title: "图片 OCR（待核对）", body: proposedContent }];
      }
      documents[candidate.targetNodeId] = { ...current, sections, keyPoints, blocks, sourceRefs, ...(input.updatedAt ? { updatedAt: input.updatedAt } : {}) };
    }
    appliedCandidateIds.push(candidate.id);
    changedNodeIds.push(candidate.targetNodeId);
  });

  return { documents, appliedCandidateIds, changedNodeIds: unique(changedNodeIds) };
}

export function applyVisualAttachMediaCandidates(input: {
  documents: Record<string, KnowledgeCardContent>;
  candidates: VisualAttachMediaCandidate[];
  decisions: Record<string, VisualAttachMediaDecision>;
  updatedAt?: string;
}) {
  return applyVisualKnowledgeReviewCandidates(input);
}
