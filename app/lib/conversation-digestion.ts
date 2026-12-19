import { arrangeMindMapPositions, refreshDepths, type KnowledgeNode } from "./knowledge-graph-domain.ts";
import { cloneKnowledgeCard, mergeKnowledgeCards, migrateKnowledgeCardToV2, type KnowledgeCardContent } from "./knowledge-assets.ts";

export type { KnowledgeCardContent } from "./knowledge-assets.ts";

export type DigestMessage = {
  conversationId: string;
  messageId: string;
  role: "user" | "assistant";
  text: string;
  time?: string;
  sourceType?: "conversation" | "document";
  documentId?: string;
  documentName?: string;
  blockId?: string;
  originalMessageId?: string;
  sourceStart?: number;
  sourceEnd?: number;
};

export type DigestConversation = {
  id: string;
  title: string;
  messages: DigestMessage[];
};

export type EvidenceSpan = {
  conversationId: string;
  messageId: string;
  role: "user" | "assistant";
  quote: string;
  start: number;
  end: number;
  fingerprint: string;
  sourceType?: "conversation" | "document";
  documentId?: string;
  documentName?: string;
};

// A deliberately small operational ontology for learning maps. It is not a
// universal world ontology: these types exist to constrain candidate retrieval
// and relation directions before a graph mutation can be proposed.
export type KnowledgeOntologyType =
  | "topic"
  | "concept"
  | "method"
  | "mechanism"
  | "system"
  | "component"
  | "task"
  | "metric"
  | "tool"
  | "artifact"
  | "unknown";

export type ExtractedConcept = {
  ref: string;
  title: string;
  summary: string;
  keyPoints: string[];
  aliases: string[];
  confidence: number;
  evidence: EvidenceSpan[];
  importance?: "core" | "supporting";
  importanceReason?: string;
  rootCandidate?: boolean;
  ontologyType?: KnowledgeOntologyType;
};

export type DigestRelationType = "part_of" | "is_a" | "prerequisite" | "related_to" | "applies_to" | "contrasts_with";

export type ExtractedRelation = {
  sourceRef: string;
  targetRef: string;
  type: DigestRelationType;
  description: string;
  confidence: number;
  evidence: EvidenceSpan[];
};

export type DigestExtraction = {
  concepts: ExtractedConcept[];
  relations: ExtractedRelation[];
  corrections?: ExtractedCorrection[];
};

export type ExtractedCorrectionOperation = "delete_node" | "remove_relation" | "merge_node";

export type ExtractedCorrection = {
  operation: ExtractedCorrectionOperation;
  targetNodeId: string;
  relatedNodeId?: string;
  mergeIntoNodeId?: string;
  reason: string;
  confidence: number;
  evidence: EvidenceSpan[];
};

export type DigestCandidateOperation = "create_node" | "update_document" | "add_relation" | "move_node" | ExtractedCorrectionOperation;
export type DigestCandidateRisk = "low" | "medium" | "high";

export type DigestCandidateImpact = {
  childCount: number;
  relationCount: number;
  knowledgeCardCount: number;
};

export type DigestCandidate = {
  id: string;
  operation: DigestCandidateOperation;
  title: string;
  nodeTitle?: string;
  targetNodeId?: string;
  temporaryNodeId?: string;
  parentNodeId?: string;
  relatedNodeId?: string;
  mergeIntoNodeId?: string;
  relationKind?: "primary" | "related";
  relationType?: DigestRelationType;
  summary?: string;
  keyPoints: string[];
  confidence: number;
  risk: DigestCandidateRisk;
  defaultSelected: boolean;
  match?: { nodeId: string; score: number; method: "exact" | "alias" | "fuzzy" };
  evidence: EvidenceSpan[];
  reason: string;
  impact?: DigestCandidateImpact;
};

export type DigestPlan = {
  candidates: DigestCandidate[];
  warnings: string[];
  stats: { extractedConcepts: number; extractedRelations: number; matchedExisting: number; rejectedWithoutEvidence: number };
};

export type DigestChunk = {
  id: string;
  messages: DigestMessage[];
  estimatedTokens: number;
  content: string;
};

export type DigestContextBudget = {
  contextWindowTokens: number;
  systemAndSchemaTokens: number;
  outputTokens: number;
  sourceChunkTokens: number;
  rollingContextTokens: number;
  graphContextTokens: number;
  safetyTokens: number;
};

export type DigestRetryKind = "input_overflow" | "output_overflow" | "validation" | "none";

export type DigestAdaptiveAttempt = {
  depth: number;
  contextCompressionLevel: number;
  attempt: number;
};

export type DigestAdaptiveResult<T> = {
  results: T[];
  chunks: DigestChunk[];
  retries: number;
  contextCompressionRetries: number;
  splitRetries: number;
  inputOverflowRetries: number;
  outputOverflowRetries: number;
};

type ExistingKnowledge = {
  nodes: KnowledgeNode[];
  documents?: Record<string, KnowledgeCardContent>;
  aliases?: Record<string, string[]>;
};

const compactText = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim();

export const normalizeKnowledgeLabel = (value: string) => compactText(value)
  .toLocaleLowerCase("zh-CN")
  .replace(/[\p{P}\p{S}\s]/gu, "");

// Attribute headings describe one facet of a concept and belong in its card.
// Treating them as concepts creates shallow branches such as “X 目标 / X 优势”.
const looksLikeAttributeHeading = (value: string) => {
  const normalized = normalizeKnowledgeLabel(value);
  return normalized.length >= 4 && /(?:目标|目的|作用|优势|收益|原因|局限|挑战|总结)$/u.test(normalized);
};

const stableHash = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
};

const bigrams = (value: string) => {
  const normalized = normalizeKnowledgeLabel(value);
  if (normalized.length < 2) return normalized ? [normalized] : [];
  return Array.from({ length: normalized.length - 1 }, (_, index) => normalized.slice(index, index + 2));
};

export const labelSimilarity = (left: string, right: string) => {
  const a = normalizeKnowledgeLabel(left);
  const b = normalizeKnowledgeLabel(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const leftPairs = bigrams(a);
  const rightCounts = new Map<string, number>();
  bigrams(b).forEach((pair) => rightCounts.set(pair, (rightCounts.get(pair) ?? 0) + 1));
  let overlap = 0;
  leftPairs.forEach((pair) => {
    const count = rightCounts.get(pair) ?? 0;
    if (count > 0) {
      overlap += 1;
      rightCounts.set(pair, count - 1);
    }
  });
  return (2 * overlap) / (leftPairs.length + bigrams(b).length);
};

export const estimateDigestTokens = (value: string) => Math.max(1, Math.ceil(Array.from(value).reduce((total, character) => total + (/\p{Script=Han}/u.test(character) ? 1 : 0.34), 0)));

export function createDigestContextBudget(contextWindowTokens = 8_192, measuredSystemAndSchemaTokens = 1_100): DigestContextBudget {
  // This is a request envelope learned or conservatively selected by the product,
  // not a claim about the provider model's advertised context window.
  const contextWindow = Math.max(4_096, Math.min(32_768, Math.floor(contextWindowTokens)));
  const outputTokens = Math.max(900, Math.min(4_000, Math.floor(contextWindow * 0.25)));
  const safetyTokens = Math.max(256, Math.floor(contextWindow * 0.06));
  const systemAndSchemaTokens = Math.max(900, Math.min(Math.floor(contextWindow * 0.4), Math.ceil(measuredSystemAndSchemaTokens)));
  const remaining = Math.max(900, contextWindow - outputTokens - safetyTokens - systemAndSchemaTokens - 64);
  const sourceChunkTokens = Math.max(700, Math.min(3_200, Math.floor(remaining * 0.62)));
  const rollingContextTokens = Math.max(80, Math.min(700, Math.floor(remaining * 0.13)));
  const graphContextTokens = Math.max(80, Math.min(1_000, remaining - sourceChunkTokens - rollingContextTokens));
  return { contextWindowTokens: contextWindow, systemAndSchemaTokens, outputTokens, sourceChunkTokens, rollingContextTokens, graphContextTokens, safetyTokens };
}

const serializeMessage = (message: DigestMessage) => `[${message.conversationId}:${message.messageId}] ${message.role}: ${compactText(message.text)}`;

const hardSplitText = (text: string, maxEstimatedTokens: number) => {
  const parts: { text: string; start: number; end: number }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + Math.max(120, Math.floor(maxEstimatedTokens * 1.8)));
    while (end > start + 80 && estimateDigestTokens(text.slice(start, end)) > maxEstimatedTokens) end -= 20;
    if (end <= start) end = Math.min(text.length, start + 80);
    const value = text.slice(start, end).trim();
    if (value) parts.push({ text: value, start, end });
    start = end;
  }
  return parts;
};

const splitTextSemantically = (text: string, maxEstimatedTokens: number) => {
  if (estimateDigestTokens(text) <= maxEstimatedTokens) return [{ text: text.trim(), start: 0, end: text.length }];
  const units: { text: string; start: number; end: number }[] = [];
  const matcher = /[^\n。！？!?；;]+(?:[。！？!?；;]+|\n+|$)/gu;
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(text))) {
    const value = match[0].trim();
    if (value) units.push({ text: value, start: match.index, end: match.index + match[0].length });
  }
  if (!units.length) return hardSplitText(text, maxEstimatedTokens);
  const parts: { text: string; start: number; end: number }[] = [];
  let current: { text: string; start: number; end: number } | undefined;
  const flush = () => { if (current?.text.trim()) parts.push({ ...current, text: current.text.trim() }); current = undefined; };
  units.forEach((unit) => {
    if (estimateDigestTokens(unit.text) > maxEstimatedTokens) {
      flush();
      hardSplitText(unit.text, maxEstimatedTokens).forEach((part) => parts.push({ text: part.text, start: unit.start + part.start, end: unit.start + part.end }));
      return;
    }
    const joined = current ? `${current.text}\n${unit.text}` : unit.text;
    if (current && estimateDigestTokens(joined) > maxEstimatedTokens) flush();
    current = current ? { text: `${current.text}\n${unit.text}`, start: current.start, end: unit.end } : { ...unit };
  });
  flush();
  return parts;
};

const splitOversizedMessage = (message: DigestMessage, maxEstimatedTokens: number): DigestMessage[] => {
  const serializedOverhead = estimateDigestTokens(`[${message.conversationId}:${message.messageId}] ${message.role}: `);
  const textBudget = Math.max(240, maxEstimatedTokens - serializedOverhead);
  const parts = splitTextSemantically(message.text, textBudget);
  if (parts.length === 1) return [message];
  const originalMessageId = message.originalMessageId ?? message.messageId;
  const baseStart = message.sourceStart ?? 0;
  const fragmentPrefix = message.originalMessageId ? message.messageId : originalMessageId;
  return parts.map((part, index) => ({
    ...message,
    messageId: `${fragmentPrefix}#part-${index + 1}`,
    originalMessageId,
    blockId: `${message.blockId ?? `${message.conversationId}:${message.messageId}`}#part-${index + 1}`,
    text: part.text,
    sourceStart: baseStart + part.start,
    sourceEnd: baseStart + part.end,
  }));
};

export function splitDigestConversations(
  conversations: DigestConversation[],
  options: { maxEstimatedTokens?: number; maxMessages?: number; overlapMessages?: number } = {},
): DigestChunk[] {
  const maxEstimatedTokens = Math.max(300, options.maxEstimatedTokens ?? 2600);
  const maxMessages = Math.max(2, options.maxMessages ?? 18);
  const overlapMessages = Math.max(0, Math.min(options.overlapMessages ?? 2, maxMessages - 1));
  const chunks: DigestChunk[] = [];
  // Never mix two conversations/documents in one extraction window. A flat
  // concatenation makes unrelated entities look co-located and is a major
  // source of fabricated cross-topic edges.
  conversations.forEach((conversation) => {
    const sourceMessages = conversation.messages.filter((message) => compactText(message.text) && message.text.length <= 60_000);
    const messages: DigestMessage[] = [];
    for (let index = 0; index < sourceMessages.length; index += 1) {
      const current = sourceMessages[index];
      const next = sourceMessages[index + 1];
      if (current.role === "user" && next?.role === "assistant") {
        const userParts = splitOversizedMessage(current, maxEstimatedTokens);
        messages.push(...userParts);
        const lastUserPart = userParts.at(-1);
        const remainingForAnswer = Math.max(300, maxEstimatedTokens - estimateDigestTokens(serializeMessage(lastUserPart ?? current)));
        messages.push(...splitOversizedMessage(next, remainingForAnswer));
        index += 1;
        continue;
      }
      messages.push(...splitOversizedMessage(current, maxEstimatedTokens));
    }
    let cursor = 0;
    while (cursor < messages.length) {
      const batch: DigestMessage[] = [];
      let tokens = 0;
      while (cursor < messages.length && batch.length < maxMessages) {
        const message = messages[cursor];
        const messageTokens = estimateDigestTokens(serializeMessage(message));
        if (batch.length && tokens + messageTokens > maxEstimatedTokens) break;
        batch.push(message);
        tokens += messageTokens;
        cursor += 1;
      }
      if (!batch.length) {
        batch.push(messages[cursor]);
        tokens = estimateDigestTokens(serializeMessage(messages[cursor]));
        cursor += 1;
      }
      const content = batch.map(serializeMessage).join("\n");
      chunks.push({ id: `chunk-${chunks.length + 1}-${stableHash(`${conversation.id}\0${content}`)}`, messages: batch, estimatedTokens: tokens, content });
      if (cursor < messages.length && overlapMessages) cursor = Math.max(0, cursor - Math.min(overlapMessages, batch.length - 1));
    }
  });
  return chunks;
}

export async function processDigestChunkAdaptively<T>(
  chunk: DigestChunk,
  priorResults: T[],
  processor: (chunk: DigestChunk, priorResults: T[], attempt: DigestAdaptiveAttempt) => Promise<T>,
  options: {
    shouldRetry?: (error: unknown) => boolean;
    classifyRetry?: (error: unknown) => DigestRetryKind;
    maxDepth?: number;
    depth?: number;
    maxContextCompressionSteps?: number;
    contextCompressionLevel?: number;
    attempt?: number;
  } = {},
): Promise<DigestAdaptiveResult<T>> {
  const depth = options.depth ?? 0;
  const contextCompressionLevel = options.contextCompressionLevel ?? 0;
  const attempt = options.attempt ?? 0;
  try {
    return {
      results: [await processor(chunk, priorResults, { depth, contextCompressionLevel, attempt })],
      chunks: [chunk],
      retries: 0,
      contextCompressionRetries: 0,
      splitRetries: 0,
      inputOverflowRetries: 0,
      outputOverflowRetries: 0,
    };
  } catch (error) {
    const retryKind = options.classifyRetry?.(error)
      ?? (options.shouldRetry?.(error) ? "validation" : "none");
    if (retryKind === "none") throw error;
    const maxCompressionSteps = Math.max(0, options.maxContextCompressionSteps ?? 3);
    if (retryKind === "input_overflow" && contextCompressionLevel < maxCompressionSteps) {
      const retried = await processDigestChunkAdaptively(chunk, priorResults, processor, {
        ...options,
        contextCompressionLevel: contextCompressionLevel + 1,
        attempt: attempt + 1,
      });
      return {
        ...retried,
        retries: retried.retries + 1,
        contextCompressionRetries: retried.contextCompressionRetries + 1,
        inputOverflowRetries: retried.inputOverflowRetries + 1,
      };
    }
    if (depth >= (options.maxDepth ?? 3)) throw error;
    const smallerBudget = Math.max(300, Math.floor(chunk.estimatedTokens * 0.52));
    const subchunks = splitDigestConversations([{ id: chunk.id, title: chunk.id, messages: chunk.messages }], { maxEstimatedTokens: smallerBudget, maxMessages: 8, overlapMessages: 1 });
    if (subchunks.length < 2 || subchunks.every((item) => item.estimatedTokens >= chunk.estimatedTokens)) throw error;
    const results: T[] = [];
    const processedChunks: DigestChunk[] = [];
    let retries = 1;
    let contextCompressionRetries = 0;
    let splitRetries = 1;
    let inputOverflowRetries = retryKind === "input_overflow" ? 1 : 0;
    let outputOverflowRetries = retryKind === "output_overflow" ? 1 : 0;
    for (const subchunk of subchunks) {
      const subresult = await processDigestChunkAdaptively(subchunk, [...priorResults, ...results], processor, {
        ...options,
        depth: depth + 1,
        contextCompressionLevel: 0,
        attempt: attempt + 1,
      });
      results.push(...subresult.results);
      processedChunks.push(...subresult.chunks);
      retries += subresult.retries;
      contextCompressionRetries += subresult.contextCompressionRetries;
      splitRetries += subresult.splitRetries;
      inputOverflowRetries += subresult.inputOverflowRetries;
      outputOverflowRetries += subresult.outputOverflowRetries;
    }
    return { results, chunks: processedChunks, retries, contextCompressionRetries, splitRetries, inputOverflowRetries, outputOverflowRetries };
  }
}

export function createVerifiedEvidence(
  messages: DigestMessage[],
  input: { conversationId?: unknown; messageId?: unknown; quote?: unknown },
): EvidenceSpan | null {
  if (typeof input.quote !== "string") return null;
  const requestedQuote = compactText(input.quote).slice(0, 280);
  if (!requestedQuote) return null;
  const normalizePunctuation = (value: string) => value.normalize("NFKC")
    .replace(/[‘’]/gu, "'")
    .replace(/[“”]/gu, '"')
    .replace(/[，、]/gu, ",")
    .replace(/。/gu, ".")
    .replace(/；/gu, ";")
    .replace(/：/gu, ":")
    .replace(/[！？]/gu, (character) => character === "！" ? "!" : "?");
  const canonicalQuote = normalizePunctuation(requestedQuote).replace(/\s+/gu, " ").trim();
  const findSpan = (message: DigestMessage, requireUnique: boolean) => {
    let canonicalMessage = "";
    const sourceStarts: number[] = [];
    const sourceEnds: number[] = [];
    let sourceOffset = 0;
    for (const character of message.text) {
      const sourceStart = sourceOffset;
      sourceOffset += character.length;
      for (const normalizedCharacter of normalizePunctuation(character)) {
        const append = /\s/u.test(normalizedCharacter) ? " " : normalizedCharacter;
        if (append === " " && canonicalMessage.endsWith(" ")) continue;
        canonicalMessage += append;
        sourceStarts.push(sourceStart);
        sourceEnds.push(sourceOffset);
      }
    }
    const canonicalStart = canonicalMessage.indexOf(canonicalQuote);
    if (canonicalStart < 0 || (requireUnique && canonicalMessage.indexOf(canonicalQuote, canonicalStart + 1) >= 0)) return null;
    const canonicalEnd = canonicalStart + canonicalQuote.length - 1;
    const rawStart = sourceStarts[canonicalStart];
    const rawEnd = sourceEnds[canonicalEnd];
    return rawStart === undefined || rawEnd === undefined ? null : { message, rawStart, rawEnd };
  };
  const referenced = typeof input.conversationId === "string" && (typeof input.messageId === "string" || typeof input.messageId === "number")
    ? messages.find((item) => item.conversationId === input.conversationId && item.messageId === String(input.messageId))
    : undefined;
  const referencedMatch = referenced ? findSpan(referenced, false) : null;
  const fallbackMatches = referencedMatch ? [] : messages.flatMap((message) => {
    const match = findSpan(message, true);
    return match ? [match] : [];
  });
  const match = referencedMatch ?? (fallbackMatches.length === 1 ? fallbackMatches[0] : null);
  if (!match) return null;
  const { message, rawStart, rawEnd } = match;
  const quote = message.text.slice(rawStart, rawEnd);
  return {
    conversationId: message.conversationId,
    messageId: message.originalMessageId ?? message.messageId,
    role: message.role,
    quote,
    start: (message.sourceStart ?? 0) + rawStart,
    end: (message.sourceStart ?? 0) + rawEnd,
    fingerprint: stableHash(`${message.conversationId}\0${message.originalMessageId ?? message.messageId}\0${(message.sourceStart ?? 0) + rawStart}\0${quote}`),
    sourceType: message.sourceType ?? "conversation",
    documentId: message.documentId,
    documentName: message.documentName,
  };
}

const truncateToTokenBudget = (value: string, maxEstimatedTokens: number) => {
  if (estimateDigestTokens(value) <= maxEstimatedTokens) return value;
  const characters = Array.from(value);
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (estimateDigestTokens(characters.slice(0, middle).join("")) <= maxEstimatedTokens) low = middle;
    else high = middle - 1;
  }
  return characters.slice(0, low).join("").trimEnd();
};

export function buildDigestContextDigest(extractions: DigestExtraction[], maxEstimatedTokens = 600) {
  if (!extractions.length) return "";
  const merged = mergeDigestExtractions(extractions);
  const conceptNames = merged.concepts.slice(-40).map((concept) => ({
    ref: concept.ref,
    name: concept.title,
    aliases: concept.aliases.slice(0, 3),
    importance: concept.importance ?? "supporting",
  }));
  const titleByRef = new Map(merged.concepts.map((concept) => [concept.ref, concept.title]));
  const relations = merged.relations.slice(-50).map((relation) => ({
    source: titleByRef.get(relation.sourceRef) ?? relation.sourceRef,
    type: relation.type,
    target: titleByRef.get(relation.targetRef) ?? relation.targetRef,
  }));
  return truncateToTokenBudget(JSON.stringify({
    purpose: "cross_chunk_coreference_only_not_evidence",
    activeEntities: conceptNames,
    establishedRelations: relations,
  }), maxEstimatedTokens);
}

export function compressedContextBudget(baseTokens: number, compressionLevel: number) {
  const factors = [1, 0.62, 0.32, 0];
  const factor = factors[Math.max(0, Math.min(factors.length - 1, compressionLevel))];
  return factor === 0 ? 0 : Math.max(120, Math.floor(baseTokens * factor));
}

const containmentScore = (needle: string, haystack: string) => {
  const normalizedNeedle = normalizeKnowledgeLabel(needle);
  const normalizedHaystack = normalizeKnowledgeLabel(haystack);
  if (!normalizedNeedle || !normalizedHaystack) return 0;
  if (normalizedHaystack.includes(normalizedNeedle)) return 1;
  const pairs = bigrams(normalizedNeedle);
  if (!pairs.length) return 0;
  return pairs.filter((pair) => normalizedHaystack.includes(pair)).length / pairs.length;
};

const ontologyTypes = new Set<KnowledgeOntologyType>([
  "topic", "concept", "method", "mechanism", "system", "component", "task", "metric", "tool", "artifact", "unknown",
]);

export const normalizeOntologyType = (value: unknown): KnowledgeOntologyType => (
  typeof value === "string" && ontologyTypes.has(value as KnowledgeOntologyType)
    ? value as KnowledgeOntologyType
    : "unknown"
);

export function inferKnowledgeOntologyType(title: string, summary = "", depth?: number): KnowledgeOntologyType {
  const text = compactText(`${title} ${summary}`);
  if (depth === 0 || /(?:主题|领域|技术栈|知识体系|基础设施)$/u.test(title)) return "topic";
  if (/(?:指标|延迟|吞吐|精度|召回率|错误率|利用率|成功率|成本)$/iu.test(text)) return "metric";
  if (/(?:任务|问题|场景|目标|问答|识别|分类|预测)$/u.test(title)) return "task";
  if (/(?:文档|报告|数据集|配置|镜像|模型文件)$/u.test(title)) return "artifact";
  if (/(?:SDK|CLI|工具|套件|客户端|编译器)$/iu.test(title)) return "tool";
  if (/(?:组件|模块|网关|队列|缓存|适配器|连接器|调度器|服务层)$/u.test(title)) return "component";
  if (/(?:系统|服务|引擎|平台|框架|数据库|集群|运行时)$/u.test(title)) return "system";
  if (/(?:机制|注意力|路由|批处理|并行|复用|管理机制)$/u.test(title)) return "mechanism";
  if (/(?:方法|算法|策略|优化|训练|推理|解码|检索|调度|量化|蒸馏)$/u.test(title)) return "method";
  return "concept";
}

export function validateOntologyRelation(
  type: DigestRelationType,
  sourceType: KnowledgeOntologyType | undefined,
  targetType: KnowledgeOntologyType | undefined,
) {
  const source = normalizeOntologyType(sourceType);
  const target = normalizeOntologyType(targetType);
  if (source === "unknown" || target === "unknown" || source === "concept" || target === "concept" || type === "related_to") {
    return { allowed: true, reason: "类型未知或关系允许开放端点" };
  }
  if (type === "is_a") {
    const allowed = source === target
      || (["method", "mechanism", "system", "component", "tool", "task", "metric", "artifact"] as KnowledgeOntologyType[]).includes(source)
        && target === "topic"
      || source === "mechanism" && target === "method"
      || source === "component" && (["system", "method"] as KnowledgeOntologyType[]).includes(target)
      || source === "tool" && (["system", "method"] as KnowledgeOntologyType[]).includes(target);
    return { allowed, reason: allowed ? "符合类型继承方向" : `${source} 不能作为 ${target} 的类型子项` };
  }
  if (type === "part_of") {
    const allowedSource = !(["topic", "task"] as KnowledgeOntologyType[]).includes(source);
    const allowedTarget = (["topic", "system", "method", "mechanism", "component"] as KnowledgeOntologyType[]).includes(target);
    const allowed = allowedSource && allowedTarget;
    return { allowed, reason: allowed ? "符合组成关系的领域和值域" : `${source} → ${target} 不符合组成关系方向` };
  }
  if (type === "applies_to") {
    const allowed = (["method", "mechanism", "system", "tool", "component"] as KnowledgeOntologyType[]).includes(source)
      && (["topic", "task", "system"] as KnowledgeOntologyType[]).includes(target);
    return { allowed, reason: allowed ? "符合应用关系的领域和值域" : `${source} → ${target} 不符合应用关系方向` };
  }
  if (type === "contrasts_with") {
    const compatible = source === target
      || ([source, target].every((item) => (["method", "mechanism"] as KnowledgeOntologyType[]).includes(item)))
      || ([source, target].every((item) => (["system", "tool"] as KnowledgeOntologyType[]).includes(item)));
    return { allowed: compatible, reason: compatible ? "对比项处于兼容类型层" : `${source} 与 ${target} 不在可比较的类型层` };
  }
  if (type === "prerequisite") {
    const allowed = !(["metric", "artifact"] as KnowledgeOntologyType[]).includes(source)
      && !(["metric", "artifact"] as KnowledgeOntologyType[]).includes(target);
    return { allowed, reason: allowed ? "符合前置关系的类型约束" : `${source} → ${target} 不适合作为前置关系` };
  }
  return { allowed: true, reason: "未施加额外类型约束" };
}

export function buildLocalKnowledgeContext(
  chunk: DigestChunk,
  knowledge: ExistingKnowledge,
  options: { maxNodes?: number; maxEstimatedTokens?: number } = {},
) {
  const maxNodes = Math.max(1, Math.min(30, options.maxNodes ?? 12));
  const maxEstimatedTokens = Math.max(160, options.maxEstimatedTokens ?? 800);
  const scored = knowledge.nodes.map((node) => {
    const aliases = knowledge.aliases?.[node.id] ?? [];
    const labels = [node.title, ...aliases];
    const document = knowledge.documents?.[node.id];
    const labelScore = Math.max(...labels.map((label) => containmentScore(label, chunk.content)));
    const cardTerms = [document?.summary ?? "", ...(document?.keyPoints ?? [])].filter(Boolean);
    const cardScore = cardTerms.length ? Math.max(...cardTerms.map((term) => containmentScore(term, chunk.content))) : 0;
    const score = Math.min(1, Math.max(labelScore * 0.82 + cardScore * 0.18, cardScore * 0.68));
    return { node, score, labelScore, cardScore };
  }).filter((item) => item.score >= 0.32 || item.labelScore >= 0.45)
    .sort((left, right) => right.score - left.score || right.node.depth - left.node.depth);
  const selectedIds = new Set<string>();
  const retrievalMeta = new Map<string, { score: number; reason: "seed" | "parent" | "child" | "related_parent" | "root" }>();
  const addCandidate = (nodeId: string | undefined, score: number, reason: "seed" | "parent" | "child" | "related_parent" | "root") => {
    if (!nodeId || selectedIds.size >= maxNodes) return;
    selectedIds.add(nodeId);
    const previous = retrievalMeta.get(nodeId);
    if (!previous || score > previous.score) retrievalMeta.set(nodeId, { score, reason });
  };
  scored.slice(0, Math.max(1, Math.ceil(maxNodes * 0.55))).forEach(({ node, score }) => {
    addCandidate(node.id, score, "seed");
  });
  [...selectedIds].forEach((nodeId) => {
    const node = knowledge.nodes.find((candidate) => candidate.id === nodeId);
    const seedScore = retrievalMeta.get(nodeId)?.score ?? 0;
    addCandidate(node?.primaryParentId, seedScore * 0.92, "parent");
    node?.additionalParentIds.forEach((parentId) => addCandidate(parentId, seedScore * 0.86, "related_parent"));
    knowledge.nodes.filter((candidate) => candidate.primaryParentId === nodeId)
      .sort((left, right) => left.title.localeCompare(right.title, "zh-CN"))
      .slice(0, 3)
      .forEach((child) => addCandidate(child.id, seedScore * 0.72, "child"));
  });
  scored.slice(0, maxNodes).forEach(({ node, score }) => {
    addCandidate(node.id, score, "seed");
  });
  if (!selectedIds.size) {
    const root = knowledge.nodes.find((node) => !node.primaryParentId && !node.detached);
    if (root) addCandidate(root.id, 0, "root");
  }
  const rows = knowledge.nodes.filter((node) => selectedIds.has(node.id))
    .sort((left, right) => (retrievalMeta.get(right.id)?.score ?? 0) - (retrievalMeta.get(left.id)?.score ?? 0) || left.depth - right.depth)
    .slice(0, maxNodes).map((node) => ({
      id: node.id,
      title: node.title,
      parentId: node.primaryParentId,
      aliases: (knowledge.aliases?.[node.id] ?? []).slice(0, 4),
      summary: compactText(knowledge.documents?.[node.id]?.summary ?? "").slice(0, 180),
      ontologyType: inferKnowledgeOntologyType(node.title, knowledge.documents?.[node.id]?.summary ?? "", node.depth),
      retrieval: retrievalMeta.get(node.id),
    }));
  const serializeSubgraph = (boundedRows: typeof rows) => {
    const rowIds = new Set(boundedRows.map((row) => row.id));
    const existingRelations = boundedRows.flatMap((row) => {
      const node = knowledge.nodes.find((candidate) => candidate.id === row.id);
      const relations: { sourceId: string; targetId: string; type: "part_of" | "related_to" }[] = [];
      if (node?.primaryParentId && rowIds.has(node.primaryParentId)) relations.push({ sourceId: node.id, targetId: node.primaryParentId, type: "part_of" });
      node?.additionalParentIds.filter((parentId) => rowIds.has(parentId)).forEach((parentId) => relations.push({ sourceId: node.id, targetId: parentId, type: "related_to" }));
      return relations;
    });
    return JSON.stringify({ schema: "learning-map-local-subgraph-v1", nodes: boundedRows, existingRelations });
  };
  let boundedRows = rows;
  let serialized = serializeSubgraph(boundedRows);
  while (boundedRows.length > 1 && estimateDigestTokens(serialized) > maxEstimatedTokens) {
    boundedRows = boundedRows.slice(0, -1);
    serialized = serializeSubgraph(boundedRows);
  }
  // Keep the envelope parseable even under the smallest retry budget. The
  // prompt schema carries relation semantics, so summaries are the first field
  // sacrificed when a single candidate is still too large.
  if (estimateDigestTokens(serialized) > maxEstimatedTokens) {
    serialized = JSON.stringify({
      schema: "learning-map-local-subgraph-v1",
      nodes: boundedRows.slice(0, 1).map(({ id, title, parentId, ontologyType, retrieval }) => ({ id, title, parentId, ontologyType, retrieval })),
      existingRelations: [],
    });
  }
  return serialized;
}

const uniqueEvidence = (items: EvidenceSpan[]) => Array.from(new Map(items.map((item) => [`${item.conversationId}:${item.messageId}:${item.start}:${item.end}`, item])).values());
const uniqueText = (items: string[], limit: number) => Array.from(new Set(items.map(compactText).filter(Boolean))).slice(0, limit);
const clampConfidence = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

const evidenceOrigin = (evidence: EvidenceSpan) => evidence.sourceType === "document"
  ? `document:${evidence.documentId ?? evidence.conversationId}`
  : `conversation:${evidence.conversationId}`;
const evidenceUnit = (evidence: EvidenceSpan) => `${evidenceOrigin(evidence)}:${evidence.messageId}`;

// Confidence is accumulated from independent evidence units instead of taking
// the largest model score. Repeated overlap from the same message is counted
// once; another message helps modestly, and another conversation/document helps
// more. A single strong definition remains sufficient, while repeated medium
// evidence can cross the commit threshold only after genuine corroboration.
export function aggregateEvidenceConfidence(observations: { confidence: number; evidence: EvidenceSpan[] }[]) {
  const bestByUnit = new Map<string, { confidence: number; origin: string }>();
  observations.forEach((observation) => observation.evidence.forEach((evidence) => {
    const key = evidenceUnit(evidence);
    const confidence = clampConfidence(observation.confidence);
    const previous = bestByUnit.get(key);
    if (!previous || confidence > previous.confidence) bestByUnit.set(key, { confidence, origin: evidenceOrigin(evidence) });
  }));
  const units = [...bestByUnit.values()].sort((left, right) => right.confidence - left.confidence);
  if (!units.length) return Math.max(0, ...observations.map((item) => clampConfidence(item.confidence)));
  let support = units[0].confidence;
  const seenOrigins = new Set([units[0].origin]);
  units.slice(1).forEach((unit) => {
    const weight = seenOrigins.has(unit.origin) ? 0.28 : 0.46;
    support = 1 - (1 - support) * (1 - unit.confidence * weight);
    seenOrigins.add(unit.origin);
  });
  return Math.min(0.995, support);
}

export function mergeDigestExtractions(extractions: DigestExtraction[]): DigestExtraction {
  const concepts = new Map<string, ExtractedConcept>();
  const conceptObservations = new Map<string, { confidence: number; evidence: EvidenceSpan[] }[]>();
  const scopedRefAliases = extractions.map(() => new Map<string, string>());
  extractions.forEach((extraction, extractionIndex) => {
    extraction.concepts.forEach((concept) => {
      const key = normalizeKnowledgeLabel(concept.title);
      if (!key || !concept.evidence.length) return;
      const current = concepts.get(key);
      conceptObservations.set(key, [...(conceptObservations.get(key) ?? []), { confidence: concept.confidence, evidence: concept.evidence }]);
      if (!current) {
        concepts.set(key, {
          ...concept,
          ref: `concept-${stableHash(key)}`,
          title: compactText(concept.title),
          aliases: uniqueText(concept.aliases, 8),
          keyPoints: uniqueText(concept.keyPoints, 8),
          evidence: uniqueEvidence(concept.evidence),
          confidence: clampConfidence(concept.confidence),
          importance: concept.importance === "core" ? "core" : "supporting",
          importanceReason: compactText(concept.importanceReason ?? "").slice(0, 300),
          rootCandidate: concept.rootCandidate === true,
          ontologyType: normalizeOntologyType(concept.ontologyType) === "unknown"
            ? inferKnowledgeOntologyType(concept.title, concept.summary)
            : normalizeOntologyType(concept.ontologyType),
        });
      } else {
        current.summary = current.summary.length >= concept.summary.length ? current.summary : concept.summary;
        current.aliases = uniqueText([...current.aliases, ...concept.aliases], 8);
        current.keyPoints = uniqueText([...current.keyPoints, ...concept.keyPoints], 8);
        current.evidence = uniqueEvidence([...current.evidence, ...concept.evidence]);
        current.confidence = aggregateEvidenceConfidence(conceptObservations.get(key) ?? []);
        if (current.ontologyType === "unknown" && normalizeOntologyType(concept.ontologyType) !== "unknown") current.ontologyType = normalizeOntologyType(concept.ontologyType);
        if (concept.importance === "core") current.importance = "core";
        if ((concept.importanceReason ?? "").length > (current.importanceReason ?? "").length) current.importanceReason = compactText(concept.importanceReason ?? "").slice(0, 300);
        current.rootCandidate = current.rootCandidate === true || concept.rootCandidate === true;
      }
      scopedRefAliases[extractionIndex].set(concept.ref, key);
    });
  });
  concepts.forEach((concept, key) => { concept.confidence = aggregateEvidenceConfidence(conceptObservations.get(key) ?? []); });

  const relations = new Map<string, ExtractedRelation>();
  const relationObservations = new Map<string, { confidence: number; evidence: EvidenceSpan[] }[]>();
  extractions.forEach((extraction, extractionIndex) => {
    const refAliases = scopedRefAliases[extractionIndex];
    extraction.relations.forEach((relation) => {
      const sourceKey = refAliases.get(relation.sourceRef) ?? normalizeKnowledgeLabel(relation.sourceRef);
      const targetKey = refAliases.get(relation.targetRef) ?? normalizeKnowledgeLabel(relation.targetRef);
      if (!concepts.has(sourceKey) || !concepts.has(targetKey) || sourceKey === targetKey || !relation.evidence.length) return;
      const key = `${sourceKey}\0${relation.type}\0${targetKey}`;
      relationObservations.set(key, [...(relationObservations.get(key) ?? []), { confidence: relation.confidence, evidence: relation.evidence }]);
      const current = relations.get(key);
      if (!current) relations.set(key, { ...relation, sourceRef: concepts.get(sourceKey)!.ref, targetRef: concepts.get(targetKey)!.ref, evidence: uniqueEvidence(relation.evidence), confidence: clampConfidence(relation.confidence) });
      else {
        current.evidence = uniqueEvidence([...current.evidence, ...relation.evidence]);
        current.confidence = aggregateEvidenceConfidence(relationObservations.get(key) ?? []);
      }
    });
  });
  relations.forEach((relation, key) => { relation.confidence = aggregateEvidenceConfidence(relationObservations.get(key) ?? []); });
  const corrections = new Map<string, ExtractedCorrection>();
  extractions.flatMap((item) => item.corrections ?? []).forEach((correction) => {
    if (!correction.targetNodeId || !correction.evidence.length) return;
    const key = `${correction.operation}\0${correction.targetNodeId}\0${correction.relatedNodeId ?? ""}\0${correction.mergeIntoNodeId ?? ""}`;
    const current = corrections.get(key);
    if (!current) corrections.set(key, { ...correction, evidence: uniqueEvidence(correction.evidence), confidence: clampConfidence(correction.confidence) });
    else {
      current.evidence = uniqueEvidence([...current.evidence, ...correction.evidence]);
      current.confidence = Math.max(current.confidence, clampConfidence(correction.confidence));
      if (correction.reason.length > current.reason.length) current.reason = correction.reason;
    }
  });
  return { concepts: Array.from(concepts.values()), relations: Array.from(relations.values()), corrections: Array.from(corrections.values()) };
}

const findBestMatch = (concept: ExtractedConcept, knowledge: ExistingKnowledge) => {
  const conceptLabels = [concept.title, ...concept.aliases];
  let best: { nodeId: string; score: number; method: "exact" | "alias" | "fuzzy" } | undefined;
  knowledge.nodes.forEach((node) => {
    const nodeAliases = knowledge.aliases?.[node.id] ?? [];
    conceptLabels.forEach((conceptLabel) => [node.title, ...nodeAliases].forEach((nodeLabel, nodeLabelIndex) => {
      const score = labelSimilarity(conceptLabel, nodeLabel);
      const method = score === 1 ? (nodeLabelIndex === 0 ? "exact" : "alias") : "fuzzy";
      if (!best || score > best.score) best = { nodeId: node.id, score, method };
    }));
  });
  return best && best.score >= 0.86 ? best : undefined;
};

const relationAlreadyExists = (nodes: KnowledgeNode[], parentId: string, childId: string) => {
  const child = nodes.find((node) => node.id === childId);
  return Boolean(child && (child.primaryParentId === parentId || child.additionalParentIds.includes(parentId)));
};

const wouldCreatePrimaryCycle = (nodes: KnowledgeNode[], childId: string, parentId: string) => {
  let current = nodes.find((node) => node.id === parentId);
  const visited = new Set<string>();
  while (current) {
    if (current.id === childId) return true;
    if (!current.primaryParentId || visited.has(current.id)) return false;
    visited.add(current.id);
    current = nodes.find((node) => node.id === current?.primaryParentId);
  }
  return false;
};

const explicitCorrectionPatterns: Record<ExtractedCorrectionOperation, RegExp> = {
  delete_node: /(?:删除|删掉|移除|撤回|废弃|不再保留|不应(?:该)?存在|错误节点|remove|delete|retract|obsolete)/iu,
  remove_relation: /(?:(?:删除|移除|取消).{0,8}(?:关系|关联|连线)|(?:关系|关联|连线).{0,8}(?:错误|不成立|无效)|不(?:属于|依赖|相关于)|remove.{0,12}(?:relation|edge)|not.{0,12}(?:related|part of|depend))/iu,
  merge_node: /(?:合并|同义|重复节点|同一(?:个)?概念|其实是同一|merge|duplicate|same concept|alias)/iu,
};

const hasExplicitCorrectionEvidence = (correction: ExtractedCorrection) => correction.evidence.some((span) => explicitCorrectionPatterns[correction.operation].test(span.quote));
const MIN_NEW_NODE_CONFIDENCE = 0.96;
const MIN_STRUCTURED_CHILD_CONFIDENCE = 0.95;
const MIN_EXISTING_CARD_UPDATE_CONFIDENCE = 0.9;
const MIN_HIERARCHICAL_RELATION_CONFIDENCE = 0.95;
const MIN_EXISTING_STRUCTURE_CONFIDENCE = 0.97;
const MIN_ROOT_BRANCH_CONFIDENCE = 0.96;
const MIN_SEMANTIC_RELATION_CONFIDENCE = 0.92;
const MAX_SEMANTIC_RELATIONS_PER_PLAN = 2;

const distinctEvidenceSources = (items: EvidenceSpan[]) => new Set(items.map((item) => item.sourceType === "document"
  ? `document:${item.documentId ?? item.conversationId}`
  : `conversation:${item.conversationId}:${item.messageId}`)).size;

const hasSubstantiveHierarchyReason = (description: string) => {
  const reason = compactText(description);
  if (reason.length < 6) return false;
  return !/^(?:属于|包含|组成|相关|有关|上下位|父子|is[_ -]?a|part[_ -]?of)$/iu.test(reason);
};

const hasExplicitPlacementEvidence = (relation: ExtractedRelation) => relation.evidence.some((item) => /(?:应(?:该)?放在.+(?:下|下面|之下)|请.{0,12}(?:放|移).{0,24}(?:下|下面|之下)|归入|作为.{0,20}(?:子节点|下级)|属于|是一种|是.{0,20}(?:类型|类别|组成部分|核心机制))/u.test(item.quote));

const hierarchyDecisionScore = (
  relation: ExtractedRelation,
  targetNodeId: string,
  knowledge: ExistingKnowledge,
) => {
  const targetNode = knowledge.nodes.find((node) => node.id === targetNodeId);
  const confidence = clampConfidence(relation.confidence);
  const explicitPlacementBoost = hasExplicitPlacementEvidence(relation) ? 0.035 : 0;
  const evidenceDiversityBoost = Math.min(0.02, Math.max(0, distinctEvidenceSources(relation.evidence) - 1) * 0.01);
  const specificityBoost = targetNode ? Math.min(0.035, targetNode.depth * 0.012) : 0.018;
  const isRoot = Boolean(targetNode && !targetNode.primaryParentId && !targetNode.detached);
  const rootPenalty = isRoot ? 0.045 : 0;
  const childCount = targetNode ? knowledge.nodes.filter((node) => node.primaryParentId === targetNode.id).length : 0;
  const branchLoadPenalty = Math.min(0.025, Math.max(0, childCount - 6) * 0.004);
  return confidence + explicitPlacementBoost + evidenceDiversityBoost + specificityBoost - rootPenalty - branchLoadPenalty;
};

const nodeImpact = (knowledge: ExistingKnowledge, nodeId: string): DigestCandidateImpact => ({
  childCount: knowledge.nodes.filter((node) => node.primaryParentId === nodeId).length,
  relationCount: knowledge.nodes.reduce((count, node) => count + (node.primaryParentId === nodeId ? 1 : 0) + (node.additionalParentIds.includes(nodeId) ? 1 : 0), 0)
    + (knowledge.nodes.find((node) => node.id === nodeId)?.additionalParentIds.length ?? 0)
    + (knowledge.nodes.find((node) => node.id === nodeId)?.primaryParentId ? 1 : 0),
  knowledgeCardCount: knowledge.documents?.[nodeId] ? 1 : 0,
});

const relationshipBetween = (nodes: KnowledgeNode[], firstId: string, secondId: string) => {
  const first = nodes.find((node) => node.id === firstId);
  const second = nodes.find((node) => node.id === secondId);
  if (first?.primaryParentId === secondId) return { childId: firstId, parentId: secondId, kind: "primary" as const };
  if (second?.primaryParentId === firstId) return { childId: secondId, parentId: firstId, kind: "primary" as const };
  if (first?.additionalParentIds.includes(secondId)) return { childId: firstId, parentId: secondId, kind: "related" as const };
  if (second?.additionalParentIds.includes(firstId)) return { childId: secondId, parentId: firstId, kind: "related" as const };
  return undefined;
};

export function buildDigestPlan(extraction: DigestExtraction, knowledge: ExistingKnowledge): DigestPlan {
  const candidates: DigestCandidate[] = [];
  const warnings: string[] = [];
  const conceptTargets = new Map<string, { nodeId: string; existing: boolean; match?: DigestCandidate["match"] }>();
  let rejectedWithoutEvidence = 0;
  let matchedExisting = 0;
  const root = knowledge.nodes.find((node) => !node.primaryParentId && !node.detached);
  const hierarchicalChildRefs = new Set(extraction.relations
    .filter((relation) => relation.type === "part_of" || relation.type === "is_a")
    .map((relation) => normalizeKnowledgeLabel(relation.sourceRef)));
  const relationEvidenceByRef = new Map<string, EvidenceSpan[]>();
  extraction.relations.forEach((relation) => {
    [relation.sourceRef, relation.targetRef].forEach((ref) => {
      const key = normalizeKnowledgeLabel(ref);
      relationEvidenceByRef.set(key, uniqueEvidence([...(relationEvidenceByRef.get(key) ?? []), ...relation.evidence]));
    });
  });
  extraction.concepts.slice(0, 40).forEach((concept) => {
    if (!concept.evidence.length) { rejectedWithoutEvidence += 1; return; }
    const match = findBestMatch(concept, knowledge);
    const normalizedRef = normalizeKnowledgeLabel(concept.ref);
    if (match) {
      matchedExisting += 1;
      conceptTargets.set(normalizedRef, { nodeId: match.nodeId, existing: true, match });
      const document = knowledge.documents?.[match.nodeId];
      const knownText = `${document?.summary ?? ""} ${document?.sections.map((section) => section.body).join(" ") ?? ""} ${document?.keyPoints.join(" ") ?? ""}`;
      const newPoints = concept.keyPoints.filter((point) => !normalizeKnowledgeLabel(knownText).includes(normalizeKnowledgeLabel(point)));
      const relationEvidence = relationEvidenceByRef.get(normalizedRef) ?? [];
      const onlySupportsExtractedRelations = relationEvidence.length > 0 && concept.evidence.every((item) => relationEvidence.some((relationSpan) => (
        relationSpan.conversationId === item.conversationId
        && relationSpan.messageId === item.messageId
        && relationSpan.start < item.end
        && item.start < relationSpan.end
      )));
      if ((concept.summary || newPoints.length) && !onlySupportsExtractedRelations && clampConfidence(concept.confidence) >= MIN_EXISTING_CARD_UPDATE_CONFIDENCE) candidates.push({
        id: `update-${match.nodeId}-${stableHash(`${concept.summary}\0${newPoints.join("\0")}`)}`,
        operation: "update_document", title: `补充「${knowledge.nodes.find((node) => node.id === match.nodeId)?.title ?? concept.title}」`, targetNodeId: match.nodeId,
        summary: compactText(concept.summary).slice(0, 600), keyPoints: uniqueText(newPoints, 8), confidence: clampConfidence(concept.confidence), risk: "low", defaultSelected: concept.confidence >= 0.92,
        match, evidence: uniqueEvidence(concept.evidence), reason: match.method === "fuzzy" ? `与已有节点相似度 ${Math.round(match.score * 100)}%，且新内容达到高置信度，建议补充而非重复新建。` : "与已有节点名称或别名一致，且新内容达到高置信度，建议补充到原节点。",
      });
      else if ((concept.summary || newPoints.length) && !onlySupportsExtractedRelations && clampConfidence(concept.confidence) < MIN_EXISTING_CARD_UPDATE_CONFIDENCE) warnings.push(`已忽略置信度不足的已有知识补充：${compactText(concept.title).slice(0, 80)}（${Math.round(clampConfidence(concept.confidence) * 100)}%）。`);
      return;
    }
    if (looksLikeAttributeHeading(concept.title)) {
      warnings.push(`已阻止属性型标题成为新节点；其内容应并入上级知识卡片：${compactText(concept.title).slice(0, 80)}。`);
      return;
    }
    const explicitlyNamedCoreMechanism = concept.evidence.some((item) => normalizeKnowledgeLabel(item.quote).includes(normalizeKnowledgeLabel(concept.title)) && /核心机制/u.test(item.quote));
    const qualifiesAsStructuredChild = hierarchicalChildRefs.has(normalizedRef)
      && concept.keyPoints.length > 0
      && (concept.importance === "core" || explicitlyNamedCoreMechanism);
    const requiredConfidence = qualifiesAsStructuredChild ? MIN_STRUCTURED_CHILD_CONFIDENCE : MIN_NEW_NODE_CONFIDENCE;
    if (clampConfidence(concept.confidence) < requiredConfidence) {
      warnings.push(`已忽略置信度不足的新节点建议：${compactText(concept.title).slice(0, 80)}（${Math.round(clampConfidence(concept.confidence) * 100)}%）。`);
      return;
    }
    const temporaryNodeId = `digest-${stableHash(`${concept.title}\0${concept.evidence[0].fingerprint}`)}`;
    conceptTargets.set(normalizedRef, { nodeId: temporaryNodeId, existing: false });
    candidates.push({
      id: `create-${temporaryNodeId}`, operation: "create_node", title: `新建知识点：${compactText(concept.title).slice(0, 80)}`, temporaryNodeId,
      nodeTitle: compactText(concept.title).slice(0, 80),
      parentNodeId: root?.id, summary: compactText(concept.summary).slice(0, 600), keyPoints: uniqueText(concept.keyPoints, 8), confidence: clampConfidence(concept.confidence), risk: "low",
      defaultSelected: concept.confidence >= 0.96, evidence: uniqueEvidence(concept.evidence), reason: root ? "节点已通过概念阈值，正在等待高置信度的语义父级或独立分支判定。" : "未匹配到已有节点，且置信度达到新增阈值，建议作为首个知识节点。",
    });
  });

  const conceptByRef = new Map(extraction.concepts.map((concept) => [normalizeKnowledgeLabel(concept.ref), concept]));
  let semanticRelationCount = 0;
  const hierarchyScoreByNode = new Map<string, number>();
  const semanticallyPlacedNodeIds = new Set<string>();
  const wouldCreateTemporaryCycle = (childId: string, parentId: string) => {
    let cursor = parentId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      if (cursor === childId) return true;
      seen.add(cursor);
      cursor = candidates.find((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId === cursor)?.parentNodeId ?? "";
    }
    return false;
  };
  [...extraction.relations]
    .sort((first, second) => {
      const firstHierarchical = first.type === "part_of" || first.type === "is_a";
      const secondHierarchical = second.type === "part_of" || second.type === "is_a";
      if (firstHierarchical !== secondHierarchical) return firstHierarchical ? -1 : 1;
      return clampConfidence(second.confidence) - clampConfidence(first.confidence);
    })
    .slice(0, 80).forEach((relation) => {
    if (!relation.evidence.length) { rejectedWithoutEvidence += 1; return; }
    const source = conceptTargets.get(normalizeKnowledgeLabel(relation.sourceRef));
    const target = conceptTargets.get(normalizeKnowledgeLabel(relation.targetRef));
    if (!source || !target || source.nodeId === target.nodeId) return;
    const hierarchical = relation.type === "part_of" || relation.type === "is_a";
    const sourceConcept = conceptByRef.get(normalizeKnowledgeLabel(relation.sourceRef));
    const targetConcept = conceptByRef.get(normalizeKnowledgeLabel(relation.targetRef));
    const sourceNode = knowledge.nodes.find((node) => node.id === source.nodeId);
    const targetNode = knowledge.nodes.find((node) => node.id === target.nodeId);
    const sourceOntologyType = normalizeOntologyType(sourceConcept?.ontologyType) === "unknown"
      ? inferKnowledgeOntologyType(sourceConcept?.title ?? sourceNode?.title ?? "", sourceConcept?.summary ?? knowledge.documents?.[source.nodeId]?.summary ?? "", sourceNode?.depth)
      : normalizeOntologyType(sourceConcept?.ontologyType);
    const targetOntologyType = normalizeOntologyType(targetConcept?.ontologyType) === "unknown"
      ? inferKnowledgeOntologyType(targetConcept?.title ?? targetNode?.title ?? "", targetConcept?.summary ?? knowledge.documents?.[target.nodeId]?.summary ?? "", targetNode?.depth)
      : normalizeOntologyType(targetConcept?.ontologyType);
    const ontologyValidation = validateOntologyRelation(relation.type, sourceOntologyType, targetOntologyType);
    if (!ontologyValidation.allowed) {
      warnings.push(`已按本体约束拒绝关系：${sourceConcept?.title ?? sourceNode?.title ?? source.nodeId} → ${targetConcept?.title ?? targetNode?.title ?? target.nodeId}（${ontologyValidation.reason}）。`);
      return;
    }
    if (hierarchical && (clampConfidence(relation.confidence) < MIN_HIERARCHICAL_RELATION_CONFIDENCE || !hasSubstantiveHierarchyReason(relation.description))) {
      warnings.push(`已拒绝语义依据或置信度不足的层级建议：${sourceConcept?.title ?? source.nodeId} → ${targetConcept?.title ?? targetNode?.title ?? target.nodeId}。`);
      return;
    }
    if (hierarchical && source.existing && target.existing) {
      const existingStructureThresholdMet = clampConfidence(relation.confidence) >= MIN_EXISTING_STRUCTURE_CONFIDENCE
        || (clampConfidence(relation.confidence) >= MIN_HIERARCHICAL_RELATION_CONFIDENCE && hasExplicitPlacementEvidence(relation));
      if (!existingStructureThresholdMet) {
        warnings.push(`已暂缓修改原有层级：${sourceConcept?.title ?? source.nodeId} → ${targetConcept?.title ?? targetNode?.title ?? target.nodeId}。已有结构需要至少 ${Math.round(MIN_EXISTING_STRUCTURE_CONFIDENCE * 100)}% 置信度。`);
        return;
      }
      if (relationAlreadyExists(knowledge.nodes, target.nodeId, source.nodeId)) return;
      if (wouldCreatePrimaryCycle(knowledge.nodes, source.nodeId, target.nodeId)) {
        warnings.push(`已拒绝会形成循环的层级建议：${source.nodeId} → ${target.nodeId}`);
        return;
      }
      candidates.push({
        id: `move-${source.nodeId}-${target.nodeId}`, operation: "move_node", title: `调整「${conceptByRef.get(normalizeKnowledgeLabel(relation.sourceRef))?.title ?? source.nodeId}」的主要父级`, targetNodeId: source.nodeId, parentNodeId: target.nodeId,
        relationType: relation.type, keyPoints: [], confidence: clampConfidence(relation.confidence), risk: "high", defaultSelected: false, evidence: uniqueEvidence(relation.evidence), reason: `模型给出了高置信度的语义归属：${compactText(relation.description)}。层级调整仍必须由用户明确确认。`,
      });
      return;
    }
    if (hierarchical && !source.existing) {
      const createCandidate = candidates.find((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId === source.nodeId);
      if (createCandidate && wouldCreateTemporaryCycle(source.nodeId, target.nodeId)) {
        warnings.push(`已拒绝会形成循环的新节点层级：${source.nodeId} → ${target.nodeId}`);
        return;
      }
      const decisionScore = hierarchyDecisionScore(relation, target.nodeId, knowledge);
      if (createCandidate && decisionScore > (hierarchyScoreByNode.get(source.nodeId) ?? -1)) {
        createCandidate.parentNodeId = target.nodeId;
        createCandidate.reason = `系统综合语义置信度、证据强度、父级具体度与分支负载后选择该父级：${compactText(relation.description)}。不是因同段出现而建立，仍需用户审核。`;
        createCandidate.risk = target.existing ? "low" : "medium";
        hierarchyScoreByNode.set(source.nodeId, decisionScore);
        semanticallyPlacedNodeIds.add(source.nodeId);
      }
      return;
    }
    if (hierarchical) {
      warnings.push(`已保留新知识点但未自动调整已有分支：${conceptByRef.get(normalizeKnowledgeLabel(relation.sourceRef))?.title ?? source.nodeId} → ${conceptByRef.get(normalizeKnowledgeLabel(relation.targetRef))?.title ?? target.nodeId}。`);
      return;
    }
    const sourceCreate = candidates.find((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId === source.nodeId);
    const targetCreate = candidates.find((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId === target.nodeId);
    if (sourceCreate?.parentNodeId === target.nodeId || targetCreate?.parentNodeId === source.nodeId) {
      warnings.push(`已忽略与父子层级重复的语义关联：${conceptByRef.get(normalizeKnowledgeLabel(relation.sourceRef))?.title ?? source.nodeId} → ${conceptByRef.get(normalizeKnowledgeLabel(relation.targetRef))?.title ?? target.nodeId}。`);
      return;
    }
    if (source.existing && target.existing && relationAlreadyExists(knowledge.nodes, source.nodeId, target.nodeId)) return;
    const explicitSemanticEvidence = relation.evidence.some((item) => /(?:明确|直接)?(?:关联|相关|依赖|前置|应用于|用于|对比|区别|不同于|协同|耦合)/u.test(item.quote));
    const semanticThreshold = relation.type === "related_to" ? Math.max(0.95, MIN_SEMANTIC_RELATION_CONFIDENCE) : MIN_SEMANTIC_RELATION_CONFIDENCE;
    if (clampConfidence(relation.confidence) < semanticThreshold
      || (relation.type === "related_to" && distinctEvidenceSources(relation.evidence) < 2 && !explicitSemanticEvidence)) {
      warnings.push(`已忽略证据强度不足的非层级关联：${conceptByRef.get(normalizeKnowledgeLabel(relation.sourceRef))?.title ?? source.nodeId} → ${conceptByRef.get(normalizeKnowledgeLabel(relation.targetRef))?.title ?? target.nodeId}。`);
      return;
    }
    if (semanticRelationCount >= MAX_SEMANTIC_RELATIONS_PER_PLAN) {
      warnings.push("已限制非层级关联数量，避免知识图谱被橙色关系线淹没。");
      return;
    }
    semanticRelationCount += 1;
    candidates.push({
      id: `relation-${source.nodeId}-${target.nodeId}-${relation.type}`, operation: "add_relation", title: `新增关联：${conceptByRef.get(normalizeKnowledgeLabel(relation.sourceRef))?.title ?? source.nodeId} → ${conceptByRef.get(normalizeKnowledgeLabel(relation.targetRef))?.title ?? target.nodeId}`,
      targetNodeId: source.nodeId, relatedNodeId: target.nodeId, relationType: relation.type, summary: compactText(relation.description).slice(0, 400), keyPoints: [], confidence: clampConfidence(relation.confidence), risk: "medium", defaultSelected: false,
      evidence: uniqueEvidence(relation.evidence), reason: "语义关系只作为橙色关联候选，不自动改变主要层级。",
    });
  });

  if (root) {
    candidates.filter((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId && !semanticallyPlacedNodeIds.has(candidate.temporaryNodeId)).forEach((candidate) => {
      const conceptEntry = [...conceptTargets.entries()].find(([, target]) => target.nodeId === candidate.temporaryNodeId);
      const concept = conceptEntry ? conceptByRef.get(conceptEntry[0]) : undefined;
      if (!concept) return;
      const importantEnough = concept.importance === "core" || distinctEvidenceSources(concept.evidence) >= 2;
      const qualifiesAsRootBranch = concept.rootCandidate === true
        && clampConfidence(concept.confidence) >= MIN_ROOT_BRANCH_CONFIDENCE
        && importantEnough;
      if (!qualifiesAsRootBranch) return;
      candidate.parentNodeId = root.id;
      candidate.risk = "medium";
      candidate.defaultSelected = false;
      candidate.reason = `未找到更具体且可信的父级；该概念${concept.importance === "core" ? "被判定为核心知识点" : "在多个独立来源位置被反复提及"}，建议作为「${root.title}」下的新主分支。${concept.importanceReason ? ` ${compactText(concept.importanceReason)}` : ""}`;
      if (candidate.temporaryNodeId) semanticallyPlacedNodeIds.add(candidate.temporaryNodeId);
    });
    const rejectedNodeIds = new Set(candidates
      .filter((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId && !semanticallyPlacedNodeIds.has(candidate.temporaryNodeId))
      .map((candidate) => candidate.temporaryNodeId!));
    let expanded = true;
    while (expanded) {
      expanded = false;
      candidates.filter((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId)
        .forEach((candidate) => {
          if (!rejectedNodeIds.has(candidate.temporaryNodeId!) && candidate.parentNodeId && rejectedNodeIds.has(candidate.parentNodeId)) {
            rejectedNodeIds.add(candidate.temporaryNodeId!);
            expanded = true;
          }
        });
    }
    if (rejectedNodeIds.size) {
      const rejectedTitles = candidates
        .filter((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId && rejectedNodeIds.has(candidate.temporaryNodeId))
        .map((candidate) => candidate.nodeTitle)
        .filter(Boolean);
      for (let index = candidates.length - 1; index >= 0; index -= 1) {
        const candidate = candidates[index];
        const referencesRejectedNode = (candidate.temporaryNodeId && rejectedNodeIds.has(candidate.temporaryNodeId))
          || (candidate.targetNodeId && rejectedNodeIds.has(candidate.targetNodeId))
          || (candidate.relatedNodeId && rejectedNodeIds.has(candidate.relatedNodeId))
          || (candidate.parentNodeId && rejectedNodeIds.has(candidate.parentNodeId));
        if (referencesRejectedNode) candidates.splice(index, 1);
      }
      warnings.push(`已暂缓缺少可靠语义父级、且未达到独立主分支门槛的新节点：${rejectedTitles.join("、")}。这些内容不会因同段出现而被强行挂载。`);
    }
  } else {
    const topLevelCandidates = candidates
      .filter((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId && !candidate.parentNodeId)
      .sort((first, second) => second.confidence - first.confidence);
    const anchor = topLevelCandidates.find((candidate) => candidates.some((item) => item.operation === "create_node" && item.parentNodeId === candidate.temporaryNodeId))
      ?? topLevelCandidates[0];
    if (anchor?.temporaryNodeId) semanticallyPlacedNodeIds.add(anchor.temporaryNodeId);
    const rejectedNodeIds = new Set(topLevelCandidates
      .filter((candidate) => candidate.temporaryNodeId && candidate.temporaryNodeId !== anchor?.temporaryNodeId)
      .map((candidate) => candidate.temporaryNodeId!));
    if (rejectedNodeIds.size) {
      const rejectedTitles = candidates.filter((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId && rejectedNodeIds.has(candidate.temporaryNodeId)).map((candidate) => candidate.nodeTitle).filter(Boolean);
      for (let index = candidates.length - 1; index >= 0; index -= 1) {
        const candidate = candidates[index];
        if ((candidate.temporaryNodeId && rejectedNodeIds.has(candidate.temporaryNodeId))
          || (candidate.targetNodeId && rejectedNodeIds.has(candidate.targetNodeId))
          || (candidate.relatedNodeId && rejectedNodeIds.has(candidate.relatedNodeId))
          || (candidate.parentNodeId && rejectedNodeIds.has(candidate.parentNodeId))) candidates.splice(index, 1);
      }
      warnings.push(`空图谱只保留一个最可信的中心知识点，已暂缓并列解释性节点：${rejectedTitles.join("、")}。`);
    }
  }

  (extraction.corrections ?? []).slice(0, 24).forEach((correction) => {
    if (!correction.evidence.length || !hasExplicitCorrectionEvidence(correction)) {
      rejectedWithoutEvidence += 1;
      warnings.push(`已拒绝缺少明确纠正或撤回证据的 ${correction.operation} 建议。`);
      return;
    }
    const target = knowledge.nodes.find((node) => node.id === correction.targetNodeId);
    if (!target) {
      warnings.push(`已拒绝目标节点不存在的 ${correction.operation} 建议。`);
      return;
    }

    if (correction.operation === "delete_node") {
      if (!target.primaryParentId && !target.detached) {
        warnings.push(`已拒绝删除中心主题“${target.title}”的建议。`);
        return;
      }
      const impact = nodeImpact(knowledge, target.id);
      candidates.push({
        id: `delete-${target.id}-${stableHash(correction.evidence[0].fingerprint)}`,
        operation: "delete_node", title: `删除知识点：${target.title}`, targetNodeId: target.id,
        keyPoints: [], confidence: clampConfidence(correction.confidence), risk: "high", defaultSelected: false,
        evidence: uniqueEvidence(correction.evidence), reason: `${compactText(correction.reason).slice(0, 260) || "来源明确要求撤回该知识点。"} 删除时只移除当前节点，下级会安全上移，不会连带删除整个分支。`, impact,
      });
      return;
    }

    if (correction.operation === "remove_relation") {
      const related = knowledge.nodes.find((node) => node.id === correction.relatedNodeId);
      const relationship = related ? relationshipBetween(knowledge.nodes, target.id, related.id) : undefined;
      if (!related || !relationship) {
        warnings.push(`已拒绝不存在的关系移除建议：${target.title}。`);
        return;
      }
      const child = knowledge.nodes.find((node) => node.id === relationship.childId)!;
      const parent = knowledge.nodes.find((node) => node.id === relationship.parentId)!;
      candidates.push({
        id: `remove-relation-${child.id}-${parent.id}`,
        operation: "remove_relation", title: `移除关系：${parent.title} → ${child.title}`, targetNodeId: child.id, relatedNodeId: parent.id, relationKind: relationship.kind,
        keyPoints: [], confidence: clampConfidence(correction.confidence), risk: "high", defaultSelected: false,
        evidence: uniqueEvidence(correction.evidence), reason: compactText(correction.reason).slice(0, 300) || "来源明确纠正了这条关系。",
        impact: { childCount: 0, relationCount: 1, knowledgeCardCount: 0 },
      });
      return;
    }

    const mergeTarget = knowledge.nodes.find((node) => node.id === correction.mergeIntoNodeId);
    if (!mergeTarget || mergeTarget.id === target.id || reachesNode(knowledge.nodes, target.id, mergeTarget.id) || reachesNode(knowledge.nodes, mergeTarget.id, target.id)) {
      warnings.push(`已拒绝目标无效或存在层级依赖的节点合并建议：${target.title}。`);
      return;
    }
    const impact = nodeImpact(knowledge, target.id);
    candidates.push({
      id: `merge-${target.id}-${mergeTarget.id}`,
      operation: "merge_node", title: `合并节点：${target.title} → ${mergeTarget.title}`, targetNodeId: target.id, mergeIntoNodeId: mergeTarget.id,
      keyPoints: [], confidence: clampConfidence(correction.confidence), risk: "high", defaultSelected: false,
      evidence: uniqueEvidence(correction.evidence), reason: `${compactText(correction.reason).slice(0, 260) || "来源明确说明两个节点表示同一概念。"} 将保留“${mergeTarget.title}”并迁移知识卡片、关系与来源。`, impact,
    });
  });

  return {
    candidates: Array.from(new Map(candidates.map((candidate) => [candidate.id, candidate])).values()).slice(0, 100),
    warnings: uniqueText(warnings, 20),
    stats: { extractedConcepts: extraction.concepts.length, extractedRelations: extraction.relations.length, matchedExisting, rejectedWithoutEvidence },
  };
}

export type DigestApplyInput = {
  nodes: KnowledgeNode[];
  documents: Record<string, KnowledgeCardContent>;
  conversationTags: Record<string, string[]>;
  importantNodeIds?: string[];
  collapsedNodeIds?: string[];
  candidates: DigestCandidate[];
  decisions: Record<string, "accept" | "edit" | "reject">;
  editedSummaries?: Record<string, string>;
  editedNodeTitles?: Record<string, string>;
};

export type DigestApplyResult = {
  nodes: KnowledgeNode[];
  documents: DigestApplyInput["documents"];
  conversationTags: Record<string, string[]>;
  importantNodeIds: string[];
  collapsedNodeIds: string[];
  appliedCandidateIds: string[];
};

const resolvesTo = (id: string | undefined, temporaryIds: Map<string, string>) => id ? temporaryIds.get(id) ?? id : undefined;

const reachesNode = (nodes: KnowledgeNode[], startId: string, targetId: string) => {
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

export function applyDigestCandidates(input: DigestApplyInput): DigestApplyResult {
  const accepted = input.candidates.filter((candidate) => input.decisions[candidate.id] === "accept" || input.decisions[candidate.id] === "edit");
  let nodes = input.nodes.map((node) => ({ ...node, additionalParentIds: [...node.additionalParentIds], position: { ...node.position } }));
  const documents = Object.fromEntries(Object.entries(input.documents).map(([id, document]) => [id, cloneKnowledgeCard(document)]));
  const conversationTags = Object.fromEntries(Object.entries(input.conversationTags).map(([id, tags]) => [id, [...tags]]));
  let importantNodeIds = [...(input.importantNodeIds ?? [])];
  let collapsedNodeIds = [...(input.collapsedNodeIds ?? [])];
  const temporaryIds = new Map<string, string>();

  accepted.filter((candidate) => candidate.operation === "create_node").forEach((candidate) => {
    const editedNodeTitle = input.decisions[candidate.id] === "edit" ? compactText(input.editedNodeTitles?.[candidate.id] ?? "") : "";
    const nodeTitle = editedNodeTitle || candidate.nodeTitle?.trim() || "";
    if (!candidate.temporaryNodeId || !nodeTitle || !candidate.evidence.length) throw new Error(`INVALID_CREATE_CANDIDATE:${candidate.id}`);
    const existing = nodes.find((node) => normalizeKnowledgeLabel(node.title) === normalizeKnowledgeLabel(nodeTitle));
    const nodeId = existing?.id ?? candidate.temporaryNodeId;
    temporaryIds.set(candidate.temporaryNodeId, nodeId);
    if (!existing) nodes.push({ id: nodeId, title: nodeTitle, additionalParentIds: [], depth: 0, position: { x: 0, y: 0 }, detached: true });
  });

  accepted.filter((candidate) => candidate.operation === "update_document" && input.decisions[candidate.id] === "edit").forEach((candidate) => {
    const editedNodeTitle = compactText(input.editedNodeTitles?.[candidate.id] ?? "");
    if (!candidate.targetNodeId || !editedNodeTitle) return;
    const duplicate = nodes.find((node) => node.id !== candidate.targetNodeId && normalizeKnowledgeLabel(node.title) === normalizeKnowledgeLabel(editedNodeTitle));
    if (duplicate) throw new Error(`DUPLICATE_EDITED_NODE_TITLE:${candidate.id}`);
    nodes = nodes.map((node) => node.id === candidate.targetNodeId ? { ...node, title: editedNodeTitle } : node);
  });

  accepted.filter((candidate) => candidate.operation === "create_node").forEach((candidate) => {
    const nodeId = resolvesTo(candidate.temporaryNodeId, temporaryIds);
    if (!nodeId) return;
    const parentId = resolvesTo(candidate.parentNodeId, temporaryIds);
    if (parentId && parentId !== nodeId && nodes.some((node) => node.id === parentId) && !reachesNode(nodes, nodeId, parentId)) {
      nodes = nodes.map((node) => node.id === nodeId ? { ...node, primaryParentId: parentId, detached: false } : node);
    }
  });

  accepted.filter((candidate) => candidate.operation !== "delete_node" && candidate.operation !== "remove_relation" && candidate.operation !== "merge_node").forEach((candidate) => {
    const targetNodeId = resolvesTo(candidate.targetNodeId ?? candidate.temporaryNodeId, temporaryIds);
    if (!targetNodeId || !nodes.some((node) => node.id === targetNodeId) || !candidate.evidence.length) throw new Error(`INVALID_DIGEST_TARGET:${candidate.id}`);
    const editedSummary = input.decisions[candidate.id] === "edit" ? compactText(input.editedSummaries?.[candidate.id] ?? "") : "";
    const summary = editedSummary || candidate.summary || "";

    if (candidate.operation === "update_document" || candidate.operation === "create_node") {
      const current = migrateKnowledgeCardToV2(documents[targetNodeId] ?? { sections: [], keyPoints: [] });
      const sectionExists = summary && current.sections.some((section) => normalizeKnowledgeLabel(section.body) === normalizeKnowledgeLabel(summary));
      const sourceDocumentIds = candidate.evidence.flatMap((span) => span.documentId ? [span.documentId] : []);
      documents[targetNodeId] = {
        ...current,
        summary: summary || current.summary,
        sections: sectionExists || !summary ? current.sections : [...current.sections, { title: "来源消化", body: summary }],
        keyPoints: uniqueText([...current.keyPoints, ...candidate.keyPoints], 30),
        sourceDocumentIds: Array.from(new Set([...(current.sourceDocumentIds ?? []), ...sourceDocumentIds])),
        blocks: summary && !sectionExists
          ? [...(current.blocks ?? []), { id: `digest-${candidate.id}`, type: "paragraph", title: "来源消化", text: summary }]
          : current.blocks,
      };
    }

    if (candidate.operation === "move_node") {
      const parentId = resolvesTo(candidate.parentNodeId, temporaryIds);
      if (!parentId || parentId === targetNodeId || !nodes.some((node) => node.id === parentId) || reachesNode(nodes, targetNodeId, parentId)) throw new Error(`DIGEST_RELATION_CYCLE:${candidate.id}`);
      nodes = nodes.map((node) => node.id === targetNodeId ? { ...node, primaryParentId: parentId, additionalParentIds: node.additionalParentIds.filter((id) => id !== parentId), detached: false } : node);
    }

    if (candidate.operation === "add_relation") {
      const relatedNodeId = resolvesTo(candidate.relatedNodeId, temporaryIds);
      if (!relatedNodeId || relatedNodeId === targetNodeId || !nodes.some((node) => node.id === relatedNodeId) || reachesNode(nodes, targetNodeId, relatedNodeId)) throw new Error(`DIGEST_RELATION_CYCLE:${candidate.id}`);
      nodes = nodes.map((node) => node.id === targetNodeId && node.primaryParentId !== relatedNodeId && !node.additionalParentIds.includes(relatedNodeId)
        ? { ...node, additionalParentIds: [...node.additionalParentIds, relatedNodeId] }
        : node);
    }

    const tagNodeId = targetNodeId;
    uniqueEvidence(candidate.evidence).forEach((span) => {
      if (span.sourceType === "document") return;
      conversationTags[span.conversationId] = Array.from(new Set([...(conversationTags[span.conversationId] ?? []), tagNodeId]));
    });
  });

  accepted.filter((candidate) => candidate.operation === "remove_relation").forEach((candidate) => {
    const childId = resolvesTo(candidate.targetNodeId, temporaryIds);
    const parentId = resolvesTo(candidate.relatedNodeId, temporaryIds);
    const child = nodes.find((node) => node.id === childId);
    if (!child || !parentId || !candidate.evidence.length) throw new Error(`INVALID_REMOVE_RELATION:${candidate.id}`);
    if (child.primaryParentId === parentId) {
      const promotedParent = child.additionalParentIds.find((id) => id !== parentId && nodes.some((node) => node.id === id));
      nodes = nodes.map((node) => node.id === child.id ? {
        ...node,
        primaryParentId: promotedParent,
        additionalParentIds: node.additionalParentIds.filter((id) => id !== parentId && id !== promotedParent),
        detached: !promotedParent,
      } : node);
    } else if (child.additionalParentIds.includes(parentId)) {
      nodes = nodes.map((node) => node.id === child.id ? { ...node, additionalParentIds: node.additionalParentIds.filter((id) => id !== parentId) } : node);
    } else throw new Error(`RELATION_NOT_FOUND:${candidate.id}`);
  });

  accepted.filter((candidate) => candidate.operation === "merge_node").forEach((candidate) => {
    const sourceId = resolvesTo(candidate.targetNodeId, temporaryIds);
    const destinationId = resolvesTo(candidate.mergeIntoNodeId, temporaryIds);
    const source = nodes.find((node) => node.id === sourceId);
    const destination = nodes.find((node) => node.id === destinationId);
    if (!source || !destination || source.id === destination.id || !candidate.evidence.length) throw new Error(`INVALID_MERGE_CANDIDATE:${candidate.id}`);
    if (reachesNode(nodes, source.id, destination.id) || reachesNode(nodes, destination.id, source.id)) throw new Error(`DIGEST_MERGE_RELATED_NODES:${candidate.id}`);

    const sourceDocument = documents[source.id];
    const destinationDocument = documents[destination.id] ?? { sections: [], keyPoints: [] };
    if (sourceDocument) {
      documents[destination.id] = mergeKnowledgeCards(destinationDocument, sourceDocument);
      delete documents[source.id];
    }

    const transferableParentIds = [source.primaryParentId, ...source.additionalParentIds].filter((id): id is string => typeof id === "string" && Boolean(id)
      && id !== destination.id
      && nodes.some((node) => node.id === id)
      && !reachesNode(nodes, destination.id, id));
    nodes = nodes.filter((node) => node.id !== source.id).map((node) => {
      const primaryParentId = node.primaryParentId === source.id ? destination.id : node.primaryParentId;
      const inheritedParents = node.id === destination.id ? transferableParentIds : [];
      const additionalParentIds = Array.from(new Set([...node.additionalParentIds.map((id) => id === source.id ? destination.id : id), ...inheritedParents]))
        .filter((id) => id !== node.id && id !== primaryParentId);
      return { ...node, primaryParentId, additionalParentIds };
    });
    importantNodeIds = Array.from(new Set(importantNodeIds.map((id) => id === source.id ? destination.id : id)));
    collapsedNodeIds = Array.from(new Set(collapsedNodeIds.map((id) => id === source.id ? destination.id : id)));
    Object.keys(conversationTags).forEach((conversationId) => {
      conversationTags[conversationId] = Array.from(new Set(conversationTags[conversationId].map((id) => id === source.id ? destination.id : id)));
    });
    uniqueEvidence(candidate.evidence).forEach((span) => {
      if (span.sourceType !== "document") conversationTags[span.conversationId] = Array.from(new Set([...(conversationTags[span.conversationId] ?? []), destination.id]));
    });
  });

  accepted.filter((candidate) => candidate.operation === "delete_node").forEach((candidate) => {
    const targetId = resolvesTo(candidate.targetNodeId, temporaryIds);
    const target = nodes.find((node) => node.id === targetId);
    if (!target || (!target.primaryParentId && !target.detached) || !candidate.evidence.length) throw new Error(`INVALID_DELETE_CANDIDATE:${candidate.id}`);
    const replacementParentId = target.primaryParentId && nodes.some((node) => node.id === target.primaryParentId) ? target.primaryParentId : undefined;
    nodes = nodes.filter((node) => node.id !== target.id).map((node) => {
      const wasPrimaryChild = node.primaryParentId === target.id;
      const primaryParentId = wasPrimaryChild ? replacementParentId : node.primaryParentId;
      const additionalParentIds = node.additionalParentIds.filter((id) => id !== target.id && id !== primaryParentId);
      return { ...node, primaryParentId, additionalParentIds, detached: wasPrimaryChild && !primaryParentId ? true : node.detached };
    });
    delete documents[target.id];
    importantNodeIds = importantNodeIds.filter((id) => id !== target.id);
    collapsedNodeIds = collapsedNodeIds.filter((id) => id !== target.id);
    Object.keys(conversationTags).forEach((conversationId) => {
      conversationTags[conversationId] = conversationTags[conversationId].filter((id) => id !== target.id);
    });
  });

  nodes = arrangeMindMapPositions(refreshDepths(nodes));
  return { nodes, documents, conversationTags, importantNodeIds, collapsedNodeIds, appliedCandidateIds: accepted.map((candidate) => candidate.id) };
}
