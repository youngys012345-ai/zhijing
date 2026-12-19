export const KNOWLEDGE_CARD_SCHEMA_VERSION = 2 as const;

export type KnowledgeCardSection = { title: string; body: string };

export type KnowledgeSourceReference = {
  id: string;
  sourceType: "conversation" | "document" | "image" | "web" | "video";
  sourceId: string;
  label: string;
  locator?: string;
  excerpt?: string;
};

export type KnowledgeMediaReference = {
  assetId: string;
  caption: string;
  altText: string;
  sourceRefId?: string;
};

export type KnowledgeCardBlock =
  | { id: string; type: "paragraph"; title?: string; text: string }
  | { id: string; type: "bullet-list"; title?: string; items: string[] }
  | { id: string; type: "quote"; text: string; attribution?: string; sourceRefId?: string }
  | { id: string; type: "image"; assetId: string; caption?: string; altText?: string; sourceRefId?: string };

/**
 * Version 2 remains source-compatible with the original card shape. Existing
 * views can keep rendering sections/keyPoints while richer views consume the
 * ordered blocks and normalized source/media references.
 */
export type KnowledgeCardContent = {
  schemaVersion?: typeof KNOWLEDGE_CARD_SCHEMA_VERSION;
  summary?: string;
  sections: KnowledgeCardSection[];
  keyPoints: string[];
  sourceDocumentIds?: string[];
  blocks?: KnowledgeCardBlock[];
  mediaRefs?: KnowledgeMediaReference[];
  sourceRefs?: KnowledgeSourceReference[];
  updatedAt?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const isOptionalString = (value: unknown) => value === undefined || typeof value === "string";
const nonEmpty = (value: string) => value.trim().length > 0;

export const isKnowledgeCardBlock = (value: unknown): value is KnowledgeCardBlock => {
  if (!isRecord(value) || typeof value.id !== "string" || !nonEmpty(value.id) || typeof value.type !== "string") return false;
  if (value.type === "paragraph") return typeof value.text === "string" && isOptionalString(value.title);
  if (value.type === "bullet-list") return Array.isArray(value.items) && value.items.every((item) => typeof item === "string") && isOptionalString(value.title);
  if (value.type === "quote") return typeof value.text === "string" && isOptionalString(value.attribution) && isOptionalString(value.sourceRefId);
  if (value.type === "image") return typeof value.assetId === "string" && nonEmpty(value.assetId)
    && isOptionalString(value.caption) && isOptionalString(value.altText) && isOptionalString(value.sourceRefId);
  return false;
};

const isMediaReference = (value: unknown): value is KnowledgeMediaReference => isRecord(value)
  && typeof value.assetId === "string" && nonEmpty(value.assetId)
  && typeof value.caption === "string"
  && typeof value.altText === "string"
  && isOptionalString(value.sourceRefId);

const sourceTypes = new Set<KnowledgeSourceReference["sourceType"]>(["conversation", "document", "image", "web", "video"]);
const isSourceReference = (value: unknown): value is KnowledgeSourceReference => isRecord(value)
  && typeof value.id === "string" && nonEmpty(value.id)
  && typeof value.sourceType === "string" && sourceTypes.has(value.sourceType as KnowledgeSourceReference["sourceType"])
  && typeof value.sourceId === "string" && nonEmpty(value.sourceId)
  && typeof value.label === "string"
  && isOptionalString(value.locator)
  && isOptionalString(value.excerpt);

export const isKnowledgeCardContent = (value: unknown): value is KnowledgeCardContent => isRecord(value)
  && (value.schemaVersion === undefined || value.schemaVersion === KNOWLEDGE_CARD_SCHEMA_VERSION)
  && isOptionalString(value.summary)
  && Array.isArray(value.sections)
  && value.sections.every((section) => isRecord(section) && typeof section.title === "string" && typeof section.body === "string")
  && Array.isArray(value.keyPoints)
  && value.keyPoints.every((point) => typeof point === "string")
  && (value.sourceDocumentIds === undefined || (Array.isArray(value.sourceDocumentIds) && value.sourceDocumentIds.every((id) => typeof id === "string")))
  && (value.blocks === undefined || (Array.isArray(value.blocks) && value.blocks.every(isKnowledgeCardBlock)))
  && (value.mediaRefs === undefined || (Array.isArray(value.mediaRefs) && value.mediaRefs.every(isMediaReference)))
  && (value.sourceRefs === undefined || (Array.isArray(value.sourceRefs) && value.sourceRefs.every(isSourceReference)))
  && isOptionalString(value.updatedAt);

const uniqueBy = <T>(values: T[], key: (value: T) => string) => Array.from(new Map(values.map((value) => [key(value), value])).values());

export function migrateKnowledgeCardToV2(card: KnowledgeCardContent): KnowledgeCardContent {
  const sourceRefs = uniqueBy([
    ...(card.sourceRefs ?? []).map((reference) => ({ ...reference })),
    ...(card.sourceDocumentIds ?? []).map((sourceId) => ({
      id: `document:${sourceId}`,
      sourceType: "document" as const,
      sourceId,
      label: sourceId,
    })),
  ], (reference) => reference.id);

  const blocks = card.blocks?.map((block) => block.type === "bullet-list"
    ? { ...block, items: [...block.items] }
    : { ...block }) ?? [
    ...card.sections.filter((section) => nonEmpty(section.body)).map((section, index) => ({
      id: `legacy-section-${index + 1}`,
      type: "paragraph" as const,
      ...(nonEmpty(section.title) ? { title: section.title } : {}),
      text: section.body,
    })),
    ...(card.keyPoints.length ? [{ id: "legacy-key-points", type: "bullet-list" as const, title: "关键要点", items: [...card.keyPoints] }] : []),
  ];

  return {
    ...card,
    schemaVersion: KNOWLEDGE_CARD_SCHEMA_VERSION,
    sections: card.sections.map((section) => ({ ...section })),
    keyPoints: [...card.keyPoints],
    sourceDocumentIds: [...(card.sourceDocumentIds ?? [])],
    blocks,
    mediaRefs: uniqueBy((card.mediaRefs ?? []).map((reference) => ({ ...reference })), (reference) => reference.assetId),
    sourceRefs,
  };
}

export const cloneKnowledgeCard = (card: KnowledgeCardContent): KnowledgeCardContent => migrateKnowledgeCardToV2(card);

export function mergeKnowledgeCards(primary: KnowledgeCardContent, secondary: KnowledgeCardContent): KnowledgeCardContent {
  const left = migrateKnowledgeCardToV2(primary);
  const right = migrateKnowledgeCardToV2(secondary);
  const normalized = (value: string) => value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("zh-CN");
  return {
    schemaVersion: KNOWLEDGE_CARD_SCHEMA_VERSION,
    summary: left.summary || right.summary,
    sections: uniqueBy([...left.sections, ...right.sections].map((section) => ({ ...section })), (section) => normalized(`${section.title}\n${section.body}`)),
    keyPoints: uniqueBy([...left.keyPoints, ...right.keyPoints], normalized),
    sourceDocumentIds: Array.from(new Set([...(left.sourceDocumentIds ?? []), ...(right.sourceDocumentIds ?? [])])),
    blocks: uniqueBy([...(left.blocks ?? []), ...(right.blocks ?? [])], (block) => block.id),
    mediaRefs: uniqueBy([...(left.mediaRefs ?? []), ...(right.mediaRefs ?? [])], (reference) => reference.assetId),
    sourceRefs: uniqueBy([...(left.sourceRefs ?? []), ...(right.sourceRefs ?? [])], (reference) => reference.id),
    updatedAt: left.updatedAt || right.updatedAt,
  };
}

export function knowledgeCardPlainText(card: KnowledgeCardContent) {
  const migrated = migrateKnowledgeCardToV2(card);
  return [
    migrated.summary,
    ...migrated.sections.flatMap((section) => [section.title, section.body]),
    ...migrated.keyPoints,
    ...(migrated.blocks ?? []).flatMap((block) => {
      if (block.type === "paragraph") return [block.title, block.text];
      if (block.type === "bullet-list") return [block.title, ...block.items];
      if (block.type === "quote") return [block.text, block.attribution];
      return [block.caption, block.altText];
    }),
  ].filter((value): value is string => Boolean(value?.trim())).join("\n");
}
