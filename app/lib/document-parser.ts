import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import {
  KNOWLEDGE_SOURCE_PROCESSOR_VERSION,
  KNOWLEDGE_SOURCE_SCHEMA_VERSION,
  type KnowledgeSourceExternalMedia,
  type KnowledgeSourceFormat,
  type KnowledgeSourceFragment,
  type KnowledgeSourceFragmentKind,
  type KnowledgeSourceMetadata,
} from "./knowledge-source.ts";

export type SourceDocumentKind = "text" | "markdown" | "html" | "chat-export" | "transcript" | "pdf" | "docx";

export type ParsedDocumentImage = {
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  byteSize: number;
  dataBase64: string;
  locatorLabel: string;
  altText?: string;
};

export type ParsedSourceDocument = KnowledgeSourceMetadata & {
  content: string;
  kind: SourceDocumentKind;
  mimeType: string;
  truncated: boolean;
  pageCount?: number;
  paragraphCount?: number;
  embeddedImages?: ParsedDocumentImage[];
  skippedEmbeddedImageCount?: number;
  warnings: string[];
};

export class DocumentParseError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 422) {
    super(message);
    this.name = "DocumentParseError";
    this.code = code;
    this.status = status;
  }
}

const TEXT_FILE_LIMIT = 1_000_000;
const BINARY_FILE_LIMIT = 8_000_000;
const CONTENT_LIMIT = 60_000;
const PDF_PAGE_LIMIT = 80;
const PARSE_TIMEOUT_MS = 20_000;
const DOCX_ENTRY_LIMIT = 2_000;
const DOCX_UNCOMPRESSED_LIMIT = 40_000_000;
const DOCX_SINGLE_ENTRY_LIMIT = 12_000_000;
const DOCX_MAX_COMPRESSION_RATIO = 180;
const DOCX_IMAGE_LIMIT = 6;
const DOCX_IMAGE_BYTES_LIMIT = 2_000_000;
const DOCX_IMAGE_TOTAL_BYTES_LIMIT = 4_000_000;
const textExtensions = /\.(txt|md|markdown|csv|tsv|json|html|xml|yaml|yml|srt|vtt)$/i;

const hashText = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
  .map((byte) => byte.toString(16).padStart(2, "0"))
  .join("");

type FragmentDraft = Omit<KnowledgeSourceFragment, "id" | "index" | "contentHash">;

const createSourceMetadata = async ({ content, sourceFormat, adapter, sourceKind = "document", fragments, externalMediaRefs }: {
  content: string;
  sourceFormat: KnowledgeSourceFormat;
  adapter: KnowledgeSourceMetadata["adapter"];
  sourceKind?: KnowledgeSourceMetadata["sourceKind"];
  fragments: FragmentDraft[];
  externalMediaRefs?: KnowledgeSourceExternalMedia[];
}): Promise<KnowledgeSourceMetadata> => {
  const normalizedFragments = await Promise.all(fragments.map(async (fragment, index) => ({
    ...fragment,
    id: `fragment-${index + 1}`,
    index,
    contentHash: await hashText(fragment.content),
  })));
  return {
    schemaVersion: KNOWLEDGE_SOURCE_SCHEMA_VERSION,
    sourceKind,
    sourceFormat,
    adapter,
    processorVersion: KNOWLEDGE_SOURCE_PROCESSOR_VERSION,
    contentHash: await hashText(content),
    fragments: normalizedFragments,
    ...(externalMediaRefs?.length ? { externalMediaRefs } : {}),
  };
};

export function inspectDocxArchive(buffer: Buffer) {
  const minimumEocdSize = 22;
  const searchStart = Math.max(0, buffer.length - 65_557);
  let eocdOffset = -1;
  for (let offset = buffer.length - minimumEocdSize; offset >= searchStart; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) throw new DocumentParseError("DOCUMENT_ARCHIVE_INVALID", "这份 DOCX 的压缩结构无效，请重新导出后上传。");
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectorySize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (entryCount === 0xffff || centralDirectorySize === 0xffffffff || centralDirectoryOffset === 0xffffffff) {
    throw new DocumentParseError("DOCUMENT_ARCHIVE_UNSUPPORTED", "这份 DOCX 使用了超大压缩格式，请拆分或重新导出后上传。", 413);
  }
  if (entryCount > DOCX_ENTRY_LIMIT || centralDirectoryOffset + centralDirectorySize > buffer.length) {
    throw new DocumentParseError("DOCUMENT_ARCHIVE_LIMIT", `DOCX 压缩内容超过安全范围，请控制在 ${DOCX_ENTRY_LIMIT} 个文件以内。`, 413);
  }
  let cursor = centralDirectoryOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new DocumentParseError("DOCUMENT_ARCHIVE_INVALID", "这份 DOCX 的压缩目录损坏，请重新导出后上传。");
    }
    const compressed = buffer.readUInt32LE(cursor + 20);
    const uncompressed = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    totalUncompressed += uncompressed;
    if (uncompressed > DOCX_SINGLE_ENTRY_LIMIT || totalUncompressed > DOCX_UNCOMPRESSED_LIMIT) {
      throw new DocumentParseError("DOCUMENT_ARCHIVE_LIMIT", "DOCX 解压后的内容超过安全范围，请拆分文档后上传。", 413);
    }
    if (uncompressed > 5_000_000 && compressed > 0 && uncompressed / compressed > DOCX_MAX_COMPRESSION_RATIO) {
      throw new DocumentParseError("DOCUMENT_ARCHIVE_RATIO", "DOCX 压缩比异常，已停止解析以保护设备资源。", 413);
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return { entryCount, totalUncompressed };
}

const withTimeout = async <T>(promise: Promise<T>, message: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new DocumentParseError("DOCUMENT_PARSE_TIMEOUT", message, 408)), PARSE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const cleanText = (value: string) => value
  .replace(/\0/g, "")
  .replace(/\r\n?/g, "\n")
  .replace(/[ \t]+\n/g, "\n")
  .replace(/\n{4,}/g, "\n\n\n")
  .trim();

const joinLabeledSegments = (segments: { label: string; content: string }[]) => {
  let content = "";
  let truncated = false;
  for (const segment of segments) {
    const block = `[${segment.label}]\n${segment.content}`;
    const separator = content ? "\n\n" : "";
    const remaining = CONTENT_LIMIT - content.length - separator.length;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    content += separator + block.slice(0, remaining);
    if (block.length > remaining) {
      truncated = true;
      break;
    }
  }
  return { content, truncated };
};

const boundedFragments = (fragments: FragmentDraft[]) => {
  let used = 0;
  return fragments.filter((fragment) => {
    if (!fragment.content.trim() || used >= CONTENT_LIMIT) return false;
    used += fragment.content.length;
    return used <= CONTENT_LIMIT;
  });
};

const paragraphDrafts = (paragraphs: string[]): FragmentDraft[] => boundedFragments(paragraphs.map((content, index) => ({
  kind: "paragraph",
  content,
  locator: { type: "paragraph", label: `第 ${index + 1} 段`, value: index + 1 },
})));

const decodeHtmlEntities = (value: string) => value.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/giu, (entity, code: string) => {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
  if (code[0] !== "#") return named[code.toLowerCase()] ?? entity;
  const numeric = code[1]?.toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
  return Number.isFinite(numeric) && numeric > 0 && numeric <= 0x10ffff ? String.fromCodePoint(numeric) : entity;
});

const htmlText = (value: string) => cleanText(decodeHtmlEntities(value
  .replace(/<br\s*\/?\s*>/giu, "\n")
  .replace(/<[^>]+>/gu, " ")))
  .replace(/[ \t]{2,}/gu, " ");

const safeExternalMediaUrl = (raw: string) => {
  try {
    const url = new URL(decodeHtmlEntities(raw));
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.username = "";
    url.password = "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/token|secret|signature|credential|auth|api[-_]?key/iu.test(key)) url.searchParams.set(key, "[redacted]");
    }
    return url.toString().slice(0, 1_000);
  } catch {
    return null;
  }
};

const parseMarkdownSource = async (raw: string): Promise<ParsedSourceDocument> => {
  const lines = raw.replace(/\r\n?/gu, "\n").split("\n");
  const drafts: FragmentDraft[] = [];
  const headingPath: string[] = [];
  let paragraph: string[] = [];
  let code: string[] | null = null;
  const flushParagraph = () => {
    const content = cleanText(paragraph.join("\n"));
    paragraph = [];
    if (content) drafts.push({ kind: "paragraph", content, headingPath: [...headingPath], locator: { type: "section", label: headingPath.at(-1) ?? `正文 ${drafts.length + 1}` } });
  };
  for (const line of lines) {
    if (/^\s*```/u.test(line)) {
      if (code) {
        drafts.push({ kind: "code", content: cleanText(code.join("\n")), headingPath: [...headingPath], locator: { type: "section", label: headingPath.at(-1) ?? "代码块" } });
        code = null;
      } else {
        flushParagraph();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*$/u);
    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      const title = cleanText(heading[2]);
      headingPath.splice(level - 1);
      headingPath[level - 1] = title;
      drafts.push({ kind: "heading", content: title, headingPath: [...headingPath], locator: { type: "section", label: title } });
      continue;
    }
    const list = line.match(/^\s*(?:[-*+] |\d+[.)] )(.+)$/u);
    if (list) {
      flushParagraph();
      drafts.push({ kind: "list-item", content: cleanText(list[1]), headingPath: [...headingPath], locator: { type: "section", label: headingPath.at(-1) ?? "列表" } });
      continue;
    }
    const quote = line.match(/^\s*>\s?(.*)$/u);
    if (quote) {
      flushParagraph();
      if (quote[1].trim()) drafts.push({ kind: "quote", content: cleanText(quote[1]), headingPath: [...headingPath], locator: { type: "section", label: headingPath.at(-1) ?? "引用" } });
      continue;
    }
    if (!line.trim()) flushParagraph();
    else paragraph.push(line);
  }
  if (code) drafts.push({ kind: "code", content: cleanText(code.join("\n")), headingPath: [...headingPath], locator: { type: "section", label: headingPath.at(-1) ?? "代码块" } });
  flushParagraph();
  const fragments = boundedFragments(drafts);
  if (!fragments.length) throw new DocumentParseError("DOCUMENT_EMPTY", "这份 Markdown 没有可读取的正文。");
  const joined = joinLabeledSegments(fragments.map((fragment) => ({ label: fragment.locator.label, content: fragment.content })));
  return {
    ...joined,
    ...(await createSourceMetadata({ content: joined.content, sourceFormat: "markdown", adapter: "markdown", fragments })),
    kind: "markdown",
    mimeType: "text/markdown",
    paragraphCount: fragments.length,
    warnings: joined.truncated ? ["正文超过 6 万字，仅保留了前部内容。"] : [],
  };
};

const markdownRole = (value: string): ChatMessageDraft["role"] | null => {
  const normalized = value.normalize("NFKC").replace(/[：:]+$/u, "").trim().toLocaleLowerCase("zh-CN");
  if (["user", "human", "用户", "提问者", "我"].includes(normalized)) return "user";
  if (["assistant", "ai", "bot", "助手", "智能体", "chatgpt", "claude", "deepseek", "qwen"].includes(normalized)) return "assistant";
  if (["system", "系统"].includes(normalized)) return "system";
  if (["tool", "工具"].includes(normalized)) return "tool";
  return null;
};

const parseMarkdownChatSource = async (raw: string): Promise<ParsedSourceDocument | null> => {
  const messages: ChatMessageDraft[] = [];
  let current: ChatMessageDraft | null = null;
  const flush = () => {
    if (current?.content.trim()) messages.push({ ...current, content: cleanText(current.content) });
    current = null;
  };
  for (const line of raw.replace(/\r\n?/gu, "\n").split("\n")) {
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/u);
    const bold = line.match(/^\s*\*\*([^*]{1,30}?)[：:]\*\*\s*(.*)$/u);
    const plain = line.match(/^\s*(User|Human|Assistant|AI|Bot|用户|助手|智能体|系统|System)[：:]\s*(.*)$/iu);
    const label = heading?.[1] ?? bold?.[1] ?? plain?.[1];
    const role = label ? markdownRole(label) : null;
    if (role) {
      flush();
      current = { role, content: bold?.[2] ?? plain?.[2] ?? "" };
    } else if (current) current.content += `${current.content ? "\n" : ""}${line}`;
  }
  flush();
  if (messages.length < 2 || !messages.some((message) => message.role === "user") || !messages.some((message) => message.role === "assistant")) return null;
  const fragments = boundedFragments(messages.slice(0, 500).map((message, index) => ({
    kind: "message" as const,
    content: message.content,
    role: message.role,
    locator: { type: "message" as const, label: `消息 ${index + 1} · ${message.role === "assistant" ? "助手" : message.role === "user" ? "用户" : message.role}`, value: index + 1 },
  })));
  const joined = joinLabeledSegments(fragments.map((fragment) => ({ label: fragment.locator.label, content: fragment.content })));
  return {
    ...joined,
    ...(await createSourceMetadata({ content: joined.content, sourceFormat: "markdown-chat", adapter: "chat-export", sourceKind: "conversation", fragments })),
    kind: "chat-export",
    mimeType: "text/markdown",
    paragraphCount: fragments.length,
    warnings: messages.length > fragments.length || joined.truncated ? ["对话导出内容较长，仅保留了前 6 万字。"] : [],
  };
};

const parseHtmlSource = async (raw: string): Promise<ParsedSourceDocument> => {
  const safe = raw
    .replace(/<!--[\s\S]*?-->/gu, " ")
    .replace(/<(script|style|noscript|iframe|object|embed|svg|canvas|form)\b[\s\S]*?<\/\1\s*>/giu, " ");
  const drafts: FragmentDraft[] = [];
  const headingPath: string[] = [];
  let paragraphIndex = 0;
  for (const match of safe.matchAll(/<(h[1-6]|p|li|blockquote|pre)\b[^>]*>([\s\S]*?)<\/\1\s*>/giu)) {
    const tag = match[1].toLowerCase();
    const content = htmlText(match[2]);
    if (!content) continue;
    if (tag[0] === "h") {
      const level = Number(tag[1]);
      headingPath.splice(level - 1);
      headingPath[level - 1] = content;
      drafts.push({ kind: "heading", content, headingPath: [...headingPath], locator: { type: "section", label: content } });
    } else {
      paragraphIndex += 1;
      const kind: KnowledgeSourceFragmentKind = tag === "li" ? "list-item" : tag === "blockquote" ? "quote" : tag === "pre" ? "code" : "paragraph";
      drafts.push({ kind, content, headingPath: [...headingPath], locator: { type: "paragraph", label: headingPath.at(-1) ? `${headingPath.at(-1)} · 段落 ${paragraphIndex}` : `正文段落 ${paragraphIndex}`, value: paragraphIndex } });
    }
  }
  if (!drafts.length) {
    const fallback = htmlText(safe);
    if (fallback) drafts.push({ kind: "paragraph", content: fallback, locator: { type: "paragraph", label: "正文段落 1", value: 1 } });
  }
  const fragments = boundedFragments(drafts);
  if (!fragments.length) throw new DocumentParseError("DOCUMENT_EMPTY", "这份 HTML 没有可读取的正文。");
  const joined = joinLabeledSegments(fragments.map((fragment) => ({ label: fragment.locator.label, content: fragment.content })));
  const externalMediaRefs: KnowledgeSourceExternalMedia[] = [];
  const embeddedImages: ParsedDocumentImage[] = [];
  let skippedEmbeddedImageCount = 0;
  let embeddedBytes = 0;
  for (const [index, match] of [...safe.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/giu)].slice(0, 18).entries()) {
    const alt = match[0].match(/\balt\s*=\s*["']([^"']*)["']/iu)?.[1] ?? "";
    const dataImage = match[1].match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/\s]+={0,2})$/iu);
    if (dataImage) {
      try {
        const base64 = dataImage[2].replace(/\s+/gu, "");
        const bytes = Buffer.from(base64, "base64");
        if (!bytes.length || bytes.length > DOCX_IMAGE_BYTES_LIMIT || embeddedImages.length >= DOCX_IMAGE_LIMIT || embeddedBytes + bytes.length > DOCX_IMAGE_TOTAL_BYTES_LIMIT) {
          skippedEmbeddedImageCount += 1;
          continue;
        }
        embeddedBytes += bytes.length;
        embeddedImages.push({ mimeType: dataImage[1].toLowerCase() as ParsedDocumentImage["mimeType"], byteSize: bytes.length, dataBase64: bytes.toString("base64"), locatorLabel: `网页图片 ${index + 1}`, altText: htmlText(alt).slice(0, 240) || undefined });
      } catch {
        skippedEmbeddedImageCount += 1;
      }
      continue;
    }
    const url = safeExternalMediaUrl(match[1]);
    if (!url) {
      skippedEmbeddedImageCount += 1;
      continue;
    }
    externalMediaRefs.push({ id: `external-image-${index + 1}`, kind: "image", url, altText: htmlText(alt).slice(0, 240), locator: { type: "section", label: `网页图片 ${index + 1}` }, status: "reference-only" });
  }
  const warnings = [
    ...(joined.truncated ? ["正文超过 6 万字，仅保留了前部内容。"] : []),
    ...(externalMediaRefs.length ? [`发现 ${externalMediaRefs.length} 张外部图片，仅保留引用；出于隐私与稳定性考虑不会自动联网下载。`] : []),
    ...(embeddedImages.length ? [`发现 ${embeddedImages.length} 张内嵌图片，等待用户审核后归档。`] : []),
    ...(skippedEmbeddedImageCount ? [`${skippedEmbeddedImageCount} 张相对路径、超限或无效图片未导入。`] : []),
  ];
  return {
    ...joined,
    ...(await createSourceMetadata({ content: joined.content, sourceFormat: "html", adapter: "html-export", fragments, externalMediaRefs })),
    kind: "html",
    mimeType: "text/html",
    paragraphCount: fragments.length,
    embeddedImages,
    skippedEmbeddedImageCount,
    warnings,
  };
};

type ChatMessageDraft = { role: "user" | "assistant" | "system" | "tool"; content: string; timestamp?: number };

const normalizeChatRole = (value: unknown): ChatMessageDraft["role"] | null => value === "user" || value === "assistant" || value === "system" || value === "tool"
  ? value
  : value === "ai" || value === "bot" || value === "model" ? "assistant" : value === "human" ? "user" : null;

const chatMessageContent = (value: unknown): string => {
  if (typeof value === "string") return cleanText(value);
  if (Array.isArray(value)) return cleanText(value.flatMap((item) => typeof item === "string" ? [item] : item && typeof item === "object" && "text" in item && typeof item.text === "string" ? [item.text] : []).join("\n"));
  if (value && typeof value === "object" && "parts" in value && Array.isArray(value.parts)) return cleanText(value.parts.filter((part): part is string => typeof part === "string").join("\n"));
  return "";
};

const extractChatMessages = (value: unknown): ChatMessageDraft[] => {
  if (Array.isArray(value)) return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const candidate = item as Record<string, unknown>;
    const role = normalizeChatRole(candidate.role ?? (candidate.author && typeof candidate.author === "object" ? (candidate.author as Record<string, unknown>).role : undefined));
    const content = chatMessageContent(candidate.content ?? candidate.text ?? candidate.message);
    return role && content ? [{ role, content, timestamp: typeof candidate.create_time === "number" ? candidate.create_time : undefined }] : [];
  });
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  for (const key of ["messages", "chat_messages", "conversation"]) {
    const extracted = extractChatMessages(record[key]);
    if (extracted.length) return extracted;
  }
  if (record.mapping && typeof record.mapping === "object") {
    return Object.values(record.mapping as Record<string, unknown>).flatMap((node) => {
      if (!node || typeof node !== "object") return [];
      const message = (node as Record<string, unknown>).message;
      return extractChatMessages(message ? [message] : []);
    }).sort((left, right) => (left.timestamp ?? 0) - (right.timestamp ?? 0));
  }
  return [];
};

const parseJsonSource = async (raw: string): Promise<ParsedSourceDocument | null> => {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const messages = extractChatMessages(parsed).slice(0, 500);
  if (!messages.length) return null;
  const fragments = boundedFragments(messages.map((message, index) => ({
    kind: "message" as const,
    content: message.content,
    role: message.role,
    locator: { type: "message" as const, label: `消息 ${index + 1} · ${message.role === "assistant" ? "助手" : message.role === "user" ? "用户" : message.role}`, value: index + 1 },
  })));
  const joined = joinLabeledSegments(fragments.map((fragment) => ({ label: fragment.locator.label, content: fragment.content })));
  return {
    ...joined,
    ...(await createSourceMetadata({ content: joined.content, sourceFormat: "json-chat", adapter: "chat-export", sourceKind: "conversation", fragments })),
    kind: "chat-export",
    mimeType: "application/json",
    paragraphCount: fragments.length,
    warnings: messages.length > fragments.length || joined.truncated ? ["对话导出内容较长，仅保留了前 6 万字。"] : [],
  };
};

const normalizeTimestamp = (value: string) => value.trim().replace(",", ".");

const parseTranscriptSource = async (raw: string, mimeType: string): Promise<ParsedSourceDocument> => {
  const normalized = raw.replace(/^\uFEFF/u, "").replace(/^WEBVTT[^\n]*\n+/iu, "").replace(/\r\n?/gu, "\n");
  const blocks = normalized.split(/\n{2,}/gu);
  const drafts: FragmentDraft[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    const timingIndex = lines.findIndex((line) => /\d{1,2}:\d{2}(?::\d{2})?[,.]\d{3}\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?[,.]\d{3}/u.test(line));
    if (timingIndex < 0) continue;
    const timing = lines[timingIndex].match(/(\d{1,2}:\d{2}(?::\d{2})?[,.]\d{3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[,.]\d{3})/u);
    if (!timing) continue;
    const content = htmlText(lines.slice(timingIndex + 1).join("\n"));
    if (!content) continue;
    const start = normalizeTimestamp(timing[1]);
    const end = normalizeTimestamp(timing[2]);
    drafts.push({ kind: "paragraph", content, locator: { type: "timestamp", label: `${start}–${end}`, value: start } });
  }
  const fragments = boundedFragments(drafts);
  if (!fragments.length) throw new DocumentParseError("DOCUMENT_TRANSCRIPT_INVALID", "没有识别到有效的 SRT/VTT 时间码和字幕正文，请检查导出格式。");
  const joined = joinLabeledSegments(fragments.map((fragment) => ({ label: fragment.locator.label, content: fragment.content })));
  return {
    ...joined,
    ...(await createSourceMetadata({ content: joined.content, sourceFormat: "transcript", adapter: "transcript", sourceKind: "video", fragments })),
    kind: "transcript",
    mimeType,
    paragraphCount: fragments.length,
    warnings: joined.truncated ? ["字幕超过 6 万字，仅保留了前部内容。"] : [],
  };
};

const documentKind = (file: File): SourceDocumentKind | null => {
  const lowerName = file.name.toLowerCase();
  if (file.type === "application/pdf" || lowerName.endsWith(".pdf")) return "pdf";
  if (file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || lowerName.endsWith(".docx")) return "docx";
  if (file.type === "text/vtt" || lowerName.endsWith(".vtt") || lowerName.endsWith(".srt")) return "transcript";
  if (file.type === "text/html" || lowerName.endsWith(".html") || lowerName.endsWith(".htm")) return "html";
  if (file.type === "text/markdown" || lowerName.endsWith(".md") || lowerName.endsWith(".markdown")) return "markdown";
  if (file.type.startsWith("text/") || file.type === "application/json" || textExtensions.test(lowerName)) return "text";
  return null;
};

const parsePdf = async (file: File): Promise<ParsedSourceDocument> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    pdf = await withTimeout(
      getDocumentProxy(bytes, { maxImageSize: 16_777_216 }),
      "PDF 解析时间过长，请拆分文档后重试。",
    );
    if (pdf.numPages > PDF_PAGE_LIMIT) {
      throw new DocumentParseError("DOCUMENT_TOO_MANY_PAGES", `PDF 共 ${pdf.numPages} 页，当前最多支持 ${PDF_PAGE_LIMIT} 页，请拆分后上传。`, 413);
    }
    const result = await withTimeout(extractText(pdf, { mergePages: false }), "PDF 文本提取超时，请拆分文档后重试。");
    const pages = (Array.isArray(result.text) ? result.text : [result.text])
      .map((content, index) => ({ label: `第 ${index + 1} 页`, content: cleanText(content) }))
      .filter((page) => page.content);
    if (!pages.length || pages.reduce((total, page) => total + page.content.length, 0) < 12) {
      throw new DocumentParseError("DOCUMENT_OCR_REQUIRED", "这份 PDF 没有可提取的文字，可能是扫描件。当前请上传文字版 PDF；OCR 将在后续版本提供。");
    }
    const joined = joinLabeledSegments(pages);
    const fragments = boundedFragments(pages.map((page, index) => ({
      kind: "paragraph" as const,
      content: page.content,
      locator: { type: "page" as const, label: page.label, value: index + 1 },
    })));
    return {
      ...joined,
      ...(await createSourceMetadata({ content: joined.content, sourceFormat: "pdf", adapter: "pdf", fragments })),
      kind: "pdf",
      mimeType: "application/pdf",
      pageCount: result.totalPages,
      warnings: joined.truncated ? ["正文超过 6 万字，仅保留了前部内容。"] : [],
    };
  } catch (error) {
    if (error instanceof DocumentParseError) throw error;
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("password") || message.includes("encrypted")) {
      throw new DocumentParseError("DOCUMENT_PASSWORD_PROTECTED", "这份 PDF 受密码保护，请解除密码后重新上传。");
    }
    throw new DocumentParseError("DOCUMENT_PARSE_FAILED", "无法读取这份 PDF，请确认文件未损坏并重新上传。");
  } finally {
    const destroy = (pdf as { destroy?: () => Promise<void> } | undefined)?.destroy;
    if (destroy) await destroy.call(pdf).catch(() => undefined);
  }
};

const parseDocx = async (file: File): Promise<ParsedSourceDocument> => {
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    inspectDocxArchive(buffer);
    const result = await withTimeout(mammoth.extractRawText({ buffer }), "DOCX 解析时间过长，请拆分文档后重试。");
    const paragraphs = cleanText(result.value).split(/\n{2,}/).map(cleanText).filter(Boolean);
    const extractedImages: { marker: string; mimeType: ParsedDocumentImage["mimeType"]; byteSize: number; dataBase64: string; altText?: string }[] = [];
    let skippedEmbeddedImageCount = 0;
    let extractedImageBytes = 0;
    let imageSequence = 0;
    const imageResult = await withTimeout(mammoth.convertToHtml({ buffer }, {
      externalFileAccess: false,
      convertImage: mammoth.images.imgElement(async (image) => {
        imageSequence += 1;
        const marker = `zhijing-document-image-${imageSequence}`;
        const mimeType = image.contentType === "image/png" || image.contentType === "image/jpeg" || image.contentType === "image/webp" ? image.contentType : null;
        if (!mimeType || extractedImages.length >= DOCX_IMAGE_LIMIT) {
          skippedEmbeddedImageCount += 1;
          return { src: `${marker}-skipped` };
        }
        const bytes = await image.readAsBuffer();
        if (!bytes.length || bytes.length > DOCX_IMAGE_BYTES_LIMIT || extractedImageBytes + bytes.length > DOCX_IMAGE_TOTAL_BYTES_LIMIT) {
          skippedEmbeddedImageCount += 1;
          return { src: `${marker}-skipped` };
        }
        extractedImageBytes += bytes.length;
        const altText = (image as typeof image & { altText?: string }).altText?.trim().slice(0, 240);
        extractedImages.push({ marker, mimeType, byteSize: bytes.length, dataBase64: bytes.toString("base64"), altText: altText || undefined });
        return { src: marker };
      }),
    }), "DOCX 图片提取时间过长，已停止读取内嵌图片。");
    const embeddedImages = extractedImages.map((image) => {
      const markerOffset = imageResult.value.indexOf(`src="${image.marker}"`);
      const precedingHtml = markerOffset >= 0 ? imageResult.value.slice(0, markerOffset) : "";
      const paragraphIndex = Math.max(1, Array.from(precedingHtml.matchAll(/<(?:p|li)(?:\s|>)/giu)).length);
      return { mimeType: image.mimeType, byteSize: image.byteSize, dataBase64: image.dataBase64, locatorLabel: `第 ${paragraphIndex} 段附近`, altText: image.altText };
    });
    if (!paragraphs.length && !embeddedImages.length) throw new DocumentParseError("DOCUMENT_EMPTY", "这份 DOCX 没有可读取的正文或图片。");
    const contentSegments = paragraphs.length ? paragraphs : ["[内嵌图片：等待用户审核归档]"];
    const joined = joinLabeledSegments(contentSegments.map((content, index) => ({ label: `第 ${index + 1} 段`, content })));
    const warnings = [...result.messages, ...imageResult.messages].map((message) => message.message).filter(Boolean).slice(0, 3);
    if (joined.truncated) warnings.unshift("正文超过 6 万字，仅保留了前部内容。");
    if (skippedEmbeddedImageCount) warnings.push(`${skippedEmbeddedImageCount} 张内嵌图片因格式、数量或大小限制未导入。`);
    const fragments = paragraphDrafts(contentSegments);
    return {
      ...joined,
      ...(await createSourceMetadata({ content: joined.content, sourceFormat: "docx", adapter: "docx", fragments })),
      kind: "docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      paragraphCount: contentSegments.length,
      embeddedImages,
      skippedEmbeddedImageCount,
      warnings,
    };
  } catch (error) {
    if (error instanceof DocumentParseError) throw error;
    throw new DocumentParseError("DOCUMENT_PARSE_FAILED", "无法读取这份 DOCX，请确认它是有效的 Word 文档并重新上传。");
  }
};

const parseText = async (file: File): Promise<ParsedSourceDocument> => {
  const raw = cleanText(await file.text());
  if (!raw) throw new DocumentParseError("DOCUMENT_EMPTY", "这份文件没有可读取的正文。");
  if (file.type === "application/json" || file.name.toLowerCase().endsWith(".json")) {
    const chat = await parseJsonSource(raw);
    if (chat) return chat;
  }
  const content = raw.slice(0, CONTENT_LIMIT);
  const fragments = paragraphDrafts(content.split(/\n{2,}/gu).map(cleanText).filter(Boolean));
  return {
    content,
    ...(await createSourceMetadata({ content, sourceFormat: "text", adapter: "plain-text", fragments })),
    kind: "text",
    mimeType: file.type || "text/plain",
    truncated: raw.length > CONTENT_LIMIT,
    warnings: raw.length > CONTENT_LIMIT ? ["正文超过 6 万字，仅保留了前部内容。"] : [],
  };
};

export async function parseSourceDocument(file: File): Promise<ParsedSourceDocument> {
  const kind = documentKind(file);
  if (!kind) throw new DocumentParseError("DOCUMENT_TYPE_UNSUPPORTED", "暂不支持这种文件格式。请上传 PDF、DOCX、TXT、Markdown、CSV、JSON、HTML、XML 或 YAML。", 415);
  const limit = kind === "text" ? TEXT_FILE_LIMIT : BINARY_FILE_LIMIT;
  if (file.size > limit) {
    throw new DocumentParseError("DOCUMENT_TOO_LARGE", `${kind === "text" ? "文本文件" : kind.toUpperCase()} 最大支持 ${limit / 1_000_000} MB，请压缩或拆分后上传。`, 413);
  }
  if (file.size === 0) throw new DocumentParseError("DOCUMENT_EMPTY", "文件内容为空。");
  if (kind === "pdf") return parsePdf(file);
  if (kind === "docx") return parseDocx(file);
  if (kind === "transcript") return parseTranscriptSource(await file.text(), file.type || (file.name.toLowerCase().endsWith(".vtt") ? "text/vtt" : "application/x-subrip"));
  if (kind === "markdown") {
    const raw = await file.text();
    return await parseMarkdownChatSource(raw) ?? parseMarkdownSource(raw);
  }
  if (kind === "html") return parseHtmlSource(await file.text());
  return parseText(file);
}
