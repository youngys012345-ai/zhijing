export const KNOWLEDGE_SOURCE_SCHEMA_VERSION = 1 as const;
export const KNOWLEDGE_SOURCE_PROCESSOR_VERSION = "source-adapter-1.0.0";

export type KnowledgeSourceKind = "document" | "conversation" | "image" | "web" | "video";
export type KnowledgeSourceFormat = "text" | "markdown" | "html" | "json-chat" | "markdown-chat" | "pdf" | "docx" | "image" | "transcript";
export type KnowledgeSourceFragmentKind = "heading" | "paragraph" | "list-item" | "quote" | "code" | "message";

export type KnowledgeSourceLocator = {
  type: "page" | "paragraph" | "section" | "message" | "timestamp";
  label: string;
  value?: number | string;
};

export type KnowledgeSourceFragment = {
  id: string;
  index: number;
  kind: KnowledgeSourceFragmentKind;
  content: string;
  locator: KnowledgeSourceLocator;
  contentHash: string;
  role?: "user" | "assistant" | "system" | "tool";
  headingPath?: string[];
};

export type KnowledgeSourceExternalMedia = {
  id: string;
  kind: "image";
  url: string;
  altText: string;
  locator: KnowledgeSourceLocator;
  status: "reference-only";
};

export type KnowledgeSourceMetadata = {
  schemaVersion: typeof KNOWLEDGE_SOURCE_SCHEMA_VERSION;
  sourceKind: KnowledgeSourceKind;
  sourceFormat: KnowledgeSourceFormat;
  adapter: "plain-text" | "markdown" | "html-export" | "chat-export" | "transcript" | "pdf" | "docx" | "browser-ocr";
  processorVersion: string;
  contentHash: string;
  fragments: KnowledgeSourceFragment[];
  externalMediaRefs?: KnowledgeSourceExternalMedia[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const locatorTypes = new Set<KnowledgeSourceLocator["type"]>(["page", "paragraph", "section", "message", "timestamp"]);
const fragmentKinds = new Set<KnowledgeSourceFragmentKind>(["heading", "paragraph", "list-item", "quote", "code", "message"]);
const sourceFormats = new Set<KnowledgeSourceFormat>(["text", "markdown", "html", "json-chat", "markdown-chat", "pdf", "docx", "image", "transcript"]);
const adapters = new Set<KnowledgeSourceMetadata["adapter"]>(["plain-text", "markdown", "html-export", "chat-export", "transcript", "pdf", "docx", "browser-ocr"]);

export const isKnowledgeSourceFragment = (value: unknown): value is KnowledgeSourceFragment => isRecord(value)
  && typeof value.id === "string"
  && typeof value.index === "number"
  && typeof value.kind === "string" && fragmentKinds.has(value.kind as KnowledgeSourceFragmentKind)
  && typeof value.content === "string"
  && typeof value.contentHash === "string"
  && isRecord(value.locator)
  && typeof value.locator.type === "string" && locatorTypes.has(value.locator.type as KnowledgeSourceLocator["type"])
  && typeof value.locator.label === "string"
  && (value.role === undefined || value.role === "user" || value.role === "assistant" || value.role === "system" || value.role === "tool")
  && (value.headingPath === undefined || Array.isArray(value.headingPath) && value.headingPath.every((item) => typeof item === "string"));

export const isKnowledgeSourceMetadata = (value: unknown): value is KnowledgeSourceMetadata => isRecord(value)
  && value.schemaVersion === KNOWLEDGE_SOURCE_SCHEMA_VERSION
  && (value.sourceKind === "document" || value.sourceKind === "conversation" || value.sourceKind === "image" || value.sourceKind === "web" || value.sourceKind === "video")
  && typeof value.sourceFormat === "string" && sourceFormats.has(value.sourceFormat as KnowledgeSourceFormat)
  && typeof value.adapter === "string" && adapters.has(value.adapter as KnowledgeSourceMetadata["adapter"])
  && typeof value.processorVersion === "string"
  && typeof value.contentHash === "string"
  && Array.isArray(value.fragments) && value.fragments.every(isKnowledgeSourceFragment)
  && (value.externalMediaRefs === undefined || Array.isArray(value.externalMediaRefs) && value.externalMediaRefs.every((item) => isRecord(item)
    && typeof item.id === "string" && item.kind === "image" && typeof item.url === "string" && typeof item.altText === "string"
    && item.status === "reference-only" && isRecord(item.locator) && typeof item.locator.label === "string"));

