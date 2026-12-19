import type { KnowledgeCardContent } from "./conversation-digestion";
import type { KnowledgeNode } from "./knowledge-graph-domain";

const SHARE_CODE_PREFIX = "ZJ1";
const SHARE_FORMAT = "zhijing-knowledge-graph-share";
const SHARE_VERSION = 1;
const MAX_SHARE_CODE_LENGTH = 250_000;
const MAX_DECOMPRESSED_BYTES = 2_000_000;
const MAX_NODES = 1_000;
const MAX_CARD_TEXT_LENGTH = 100_000;

export type ShareableKnowledgeGraph = {
  name: string;
  description: string;
  knowledgeNodes: KnowledgeNode[];
  importantNodeIds: string[];
  collapsedNodeIds: string[];
  knowledgeDocuments: Record<string, KnowledgeCardContent>;
};

export type KnowledgeGraphShareEnvelope = {
  format: typeof SHARE_FORMAT;
  version: typeof SHARE_VERSION;
  createdAt: string;
  graph: ShareableKnowledgeGraph;
};

export class KnowledgeGraphShareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeGraphShareError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const copyText = (value: unknown, label: string, maximum = MAX_CARD_TEXT_LENGTH) => {
  if (typeof value !== "string") throw new KnowledgeGraphShareError(`${label}格式不正确。`);
  if (value.length > maximum) throw new KnowledgeGraphShareError(`${label}内容过长。`);
  return value;
};

const sanitizeNode = (value: unknown): KnowledgeNode => {
  if (!isRecord(value)) throw new KnowledgeGraphShareError("知识点格式不正确。");
  const id = copyText(value.id, "知识点标识", 200).trim();
  const title = copyText(value.title, "知识点名称", 500).trim();
  if (!id || !title || !Array.isArray(value.additionalParentIds) || !isRecord(value.position)) {
    throw new KnowledgeGraphShareError("知识点缺少必要信息。");
  }
  if (!value.additionalParentIds.every((parentId) => typeof parentId === "string" && parentId.length <= 200)) {
    throw new KnowledgeGraphShareError("知识点关系格式不正确。");
  }
  if (!isFiniteNumber(value.depth) || !Number.isInteger(value.depth) || value.depth < 0 || value.depth > 100
    || !isFiniteNumber(value.position.x) || Math.abs(value.position.x) > 1_000_000
    || !isFiniteNumber(value.position.y) || Math.abs(value.position.y) > 1_000_000) {
    throw new KnowledgeGraphShareError("知识点位置格式不正确。");
  }
  if (value.primaryParentId !== undefined && value.primaryParentId !== null && typeof value.primaryParentId !== "string") {
    throw new KnowledgeGraphShareError("知识点父级格式不正确。");
  }
  return {
    id,
    title,
    ...(typeof value.primaryParentId === "string" && value.primaryParentId ? { primaryParentId: value.primaryParentId } : {}),
    additionalParentIds: [...value.additionalParentIds],
    depth: value.depth,
    position: { x: value.position.x, y: value.position.y },
    ...(value.detached === true ? { detached: true } : {}),
  };
};

const sanitizeCard = (value: unknown): KnowledgeCardContent => {
  if (!isRecord(value) || !Array.isArray(value.sections) || !Array.isArray(value.keyPoints)) {
    throw new KnowledgeGraphShareError("知识卡片格式不正确。");
  }
  if (!value.sections.every((section) => isRecord(section) && typeof section.title === "string" && typeof section.body === "string")) {
    throw new KnowledgeGraphShareError("知识卡片章节格式不正确。");
  }
  if (!value.keyPoints.every((point) => typeof point === "string")) {
    throw new KnowledgeGraphShareError("知识卡片要点格式不正确。");
  }
  return {
    ...(typeof value.summary === "string" ? { summary: copyText(value.summary, "知识卡片摘要") } : {}),
    sections: value.sections.map((section) => ({
      title: copyText(section.title, "知识卡片章节标题", 1_000),
      body: copyText(section.body, "知识卡片章节内容"),
    })),
    keyPoints: value.keyPoints.map((point) => copyText(point, "知识卡片要点", 5_000)),
  };
};

const sanitizeGraph = (value: unknown): ShareableKnowledgeGraph => {
  if (!isRecord(value) || !Array.isArray(value.knowledgeNodes) || !Array.isArray(value.importantNodeIds)
    || !Array.isArray(value.collapsedNodeIds) || !isRecord(value.knowledgeDocuments)) {
    throw new KnowledgeGraphShareError("分享码中没有完整的知识图谱。");
  }
  if (value.knowledgeNodes.length > MAX_NODES) throw new KnowledgeGraphShareError(`单次最多分享 ${MAX_NODES} 个知识点。`);
  const knowledgeNodes = value.knowledgeNodes.map(sanitizeNode);
  const nodeIds = new Set(knowledgeNodes.map((node) => node.id));
  if (nodeIds.size !== knowledgeNodes.length) throw new KnowledgeGraphShareError("知识点标识重复，无法导入。");
  const normalizedNodes = knowledgeNodes.map((node) => {
    const primaryParentId = node.primaryParentId && node.primaryParentId !== node.id && nodeIds.has(node.primaryParentId) ? node.primaryParentId : undefined;
    const additionalParentIds = Array.from(new Set(node.additionalParentIds.filter((parentId) => parentId !== node.id && parentId !== primaryParentId && nodeIds.has(parentId))));
    const normalized: KnowledgeNode = { ...node, additionalParentIds };
    if (primaryParentId) normalized.primaryParentId = primaryParentId;
    else delete normalized.primaryParentId;
    return normalized;
  });
  const idList = (items: unknown[], label: string) => {
    if (!items.every((item) => typeof item === "string")) throw new KnowledgeGraphShareError(`${label}格式不正确。`);
    return Array.from(new Set(items.filter((item): item is string => typeof item === "string" && nodeIds.has(item))));
  };
  const knowledgeDocuments = Object.fromEntries(Object.entries(value.knowledgeDocuments)
    .filter(([nodeId]) => nodeIds.has(nodeId))
    .map(([nodeId, card]) => [nodeId, sanitizeCard(card)]));
  return {
    name: copyText(value.name, "知识图谱名称", 200).trim() || "未命名知识图谱",
    description: copyText(value.description, "知识图谱简介", 2_000).trim(),
    knowledgeNodes: normalizedNodes,
    importantNodeIds: idList(value.importantNodeIds, "重点知识点"),
    collapsedNodeIds: idList(value.collapsedNodeIds, "折叠知识点"),
    knowledgeDocuments,
  };
};

const bytesToBase64Url = (bytes: Uint8Array) => {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
};

const base64UrlToBytes = (value: string) => {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) throw new KnowledgeGraphShareError("分享码包含无效字符。");
  try {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
  } catch {
    throw new KnowledgeGraphShareError("分享码内容无法读取，请检查是否复制完整。");
  }
};

const sha256 = async (bytes: Uint8Array) => {
  const input = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  return Array.from(digest.subarray(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

const compress = async (bytes: Uint8Array) => {
  if (typeof CompressionStream === "undefined") throw new KnowledgeGraphShareError("当前浏览器不支持生成分享码，请升级后重试。");
  const input = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const response = new Response(new Blob([input]).stream().pipeThrough(new CompressionStream("gzip")));
  return new Uint8Array(await response.arrayBuffer());
};

const decompress = async (bytes: Uint8Array) => {
  if (typeof DecompressionStream === "undefined") throw new KnowledgeGraphShareError("当前浏览器不支持解析分享码，请升级后重试。");
  const input = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const reader = new Blob([input]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DECOMPRESSED_BYTES) {
        await reader.cancel();
        throw new KnowledgeGraphShareError("分享码内容过大，无法安全导入。");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof KnowledgeGraphShareError) throw error;
    throw new KnowledgeGraphShareError("分享码已损坏或复制不完整。");
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
};

export const createKnowledgeGraphShareCode = async (graph: ShareableKnowledgeGraph) => {
  const envelope: KnowledgeGraphShareEnvelope = {
    format: SHARE_FORMAT,
    version: SHARE_VERSION,
    createdAt: new Date().toISOString(),
    graph: sanitizeGraph(graph),
  };
  const compressed = await compress(new TextEncoder().encode(JSON.stringify(envelope)));
  const checksum = await sha256(compressed);
  const code = `${SHARE_CODE_PREFIX}.${checksum}.${bytesToBase64Url(compressed)}`;
  if (code.length > MAX_SHARE_CODE_LENGTH) throw new KnowledgeGraphShareError("知识图谱内容过多，暂时无法生成分享码。");
  return code;
};

export const parseKnowledgeGraphShareCode = async (rawCode: string): Promise<KnowledgeGraphShareEnvelope> => {
  const code = rawCode.replace(/\s+/gu, "");
  if (!code) throw new KnowledgeGraphShareError("请输入分享码。");
  if (code.length > MAX_SHARE_CODE_LENGTH) throw new KnowledgeGraphShareError("分享码过长，无法安全导入。");
  const parts = code.split(".");
  if (parts.length !== 3 || parts[0] !== SHARE_CODE_PREFIX || !/^[0-9a-f]{16}$/u.test(parts[1])) {
    throw new KnowledgeGraphShareError("这不是有效的知径知识图谱分享码。");
  }
  const compressed = base64UrlToBytes(parts[2]);
  if (await sha256(compressed) !== parts[1]) throw new KnowledgeGraphShareError("分享码校验失败，请重新复制完整分享码。");
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await decompress(compressed)));
  } catch (error) {
    if (error instanceof KnowledgeGraphShareError) throw error;
    throw new KnowledgeGraphShareError("分享码内容无法解析。");
  }
  if (!isRecord(parsed) || parsed.format !== SHARE_FORMAT || parsed.version !== SHARE_VERSION || typeof parsed.createdAt !== "string") {
    throw new KnowledgeGraphShareError("分享码版本不受支持，请让分享者重新生成。");
  }
  return { format: SHARE_FORMAT, version: SHARE_VERSION, createdAt: parsed.createdAt, graph: sanitizeGraph(parsed.graph) };
};

