"use client";

import {
  Archive,
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowRight,
  ArrowsOut,
  BookOpenText,
  CaretDown,
  CaretRight,
  Check,
  CheckCircle,
  ChatCircleDots,
  DotsThree,
  DownloadSimple,
  Eye,
  EyeSlash,
  FileText,
  GearSix,
  Graph,
  HardDrives,
  ImageSquare,
  Key,
  LinkSimple,
  MagnifyingGlass,
  Minus,
  Paperclip,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  PushPin,
  ShareNetwork,
  ShieldCheck,
  Sparkle,
  Star,
  Stop,
  Trash,
  TreeStructure,
  UploadSimple,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { Background, BackgroundVariant, ConnectionMode, Handle, MiniMap, Position, ReactFlow, type Connection, type Edge, type Node, type NodeProps, type ReactFlowInstance, useNodesState } from "@xyflow/react";
import { type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BrandLogo } from "./components/BrandLogo";
import { ArchiveNavIcon, ConversationHistoryIcon, CopyActionIcon, KnowledgeGraphNavIcon, KnowledgeLibraryIcon, KnowledgeQaNavIcon, ListViewIcon, NewItemIcon, RegenerateActionIcon, SettingsNavIcon, TrashNavIcon } from "./components/WorkbenchNavIcons";
import { clientErrorMessage } from "./lib/chat-errors";
import { mergeInterruptedChatContinuation } from "./lib/chat-stream";
import { CHAT_PROVIDERS, DEFAULT_CHAT_MODEL, DEFAULT_CHAT_PROVIDER, type ChatProviderAvailability, type ChatProviderId } from "./lib/chat-models";
import { type DigestApplyResult, type DigestCandidate, type KnowledgeCardContent } from "./lib/conversation-digestion";
import { isKnowledgeCardContent, migrateKnowledgeCardToV2 } from "./lib/knowledge-assets";
import { createPortableMediaAssets, deleteOrphanedMediaAssets, getMediaAsset, listAccountMediaAssetRecords, listMediaAssets, parsePortableMediaAssets, planMediaAssetRetention, replaceAccountMediaAssets, saveMediaAsset, setMediaAssetOrphaned, type PortableMediaAsset } from "./lib/media-asset-store";
import { canUndoDigestAudit, isDigestAuditRecord, restoreDigestAudit, type DigestAuditRecord } from "./lib/digest-audit";
import { canResumeDigestJob, interruptRunningDigestJobs, isDigestJobRecord, latestRecoverableDigestJob, type DigestJobRecord, type DigestOrchestrationSummary } from "./lib/digest-job";
import { documentEvidenceLocator, parseDocumentEvidenceSegments } from "./lib/document-evidence";
import { isKnowledgeSourceMetadata, type KnowledgeSourceMetadata } from "./lib/knowledge-source";
import { arrangeMindMapPositions, getAllDescendants, getAncestors, getDescendants, knowledgeNodeWidth, orderKnowledgeNodes, refreshDepths, type KnowledgeNode } from "./lib/knowledge-graph-domain";
import type { KnowledgeGraphShareEnvelope } from "./lib/knowledge-graph-share";
import { formatLearningMapTitle } from "./lib/learning-map-title.js";
import { createAccountStorageKeys, currentLocalUserStorageKey, migrateLegacyAccountStorage, readCurrentLocalAccount } from "./lib/local-account";
import { usePersistentHistoryState } from "./lib/use-persistent-history-state";
import { shouldExtractVisualRelations, type VisualKnowledgeAnalysis } from "./lib/visual-knowledge-analysis";
import { applyVisualKnowledgeReviewCandidates, createVisualKnowledgeReviewCandidates, type VisualKnowledgeReviewCandidate, type VisualKnowledgeReviewDecision } from "./lib/visual-knowledge-review";
import { applyVisualRelationCandidates, deriveVisualTextEvidencePairs, planVisualRelationFusion, type VisualRelationCandidate } from "./lib/visual-relation-fusion";
import { createBackupIntegrity, localDataPressure, serializedByteLength, verifyBackupIntegrity, type BackupIntegrity } from "./lib/workbench-backup";

type Message = { id: number; role: "user" | "ai"; text: string; time: string; status?: "streaming" | "stopped" | "error"; providerId?: ChatProviderId; modelId?: string; durationMs?: number; errorCode?: string; reasoning?: string };
type Conversation = { id: string; title: string; titleMode?: "auto" | "manual"; updatedAt: string; tags: string[]; messages: Message[]; documentIds?: string[]; providerId?: ChatProviderId; modelId?: string; archived?: boolean; pinned?: boolean; trashedAt?: string; archivedBeforeTrash?: boolean };
type SourceDocumentImage = { assetId: string; locatorLabel: string; altText: string; width: number; height: number; byteSize: number; status: "pending-review" | "attached" | "rejected" };
type ParsedEmbeddedDocumentImage = { mimeType: "image/png" | "image/jpeg" | "image/webp"; byteSize: number; dataBase64: string; locatorLabel: string; altText?: string };
type SourceDocument = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  content: string;
  uploadedAt: string;
  truncated?: boolean;
  kind?: "text" | "markdown" | "html" | "chat-export" | "transcript" | "pdf" | "docx";
  pageCount?: number;
  paragraphCount?: number;
  warnings?: string[];
  ocr?: boolean;
  ocrPageCount?: number;
  embeddedImages?: SourceDocumentImage[];
  skippedEmbeddedImageCount?: number;
  retainedInLibrary?: boolean;
} & Partial<KnowledgeSourceMetadata>;
const sourceDocumentSummary = (document: SourceDocument) => {
  const structure = document.kind === "pdf" && document.pageCount
    ? document.ocr
      ? `${document.ocrPageCount ?? document.pageCount}/${document.pageCount} 页 · 快速 OCR`
      : `${document.pageCount} 页 PDF`
    : document.kind === "docx" && document.paragraphCount
      ? `${document.paragraphCount} 段 DOCX`
      : document.kind === "html"
        ? `${document.fragments?.length ?? document.paragraphCount ?? 1} 个片段 · 网页归档`
        : document.kind === "markdown"
          ? `${document.fragments?.length ?? document.paragraphCount ?? 1} 个片段 · Markdown`
          : document.kind === "chat-export"
            ? `${document.fragments?.length ?? document.paragraphCount ?? 1} 条消息 · 对话导出`
            : document.kind === "transcript"
              ? `${document.fragments?.length ?? document.paragraphCount ?? 1} 个片段 · 字幕转写`
      : `${Math.max(1, Math.round(document.size / 1024))} KB`;
  const pendingImageCount = document.embeddedImages?.filter((image) => image.status === "pending-review").length ?? 0;
  const reviewedImageCount = (document.embeddedImages?.length ?? 0) - pendingImageCount;
  const images = pendingImageCount
    ? ` · ${pendingImageCount} 张图片待归档`
    : reviewedImageCount
      ? ` · ${reviewedImageCount} 张图片已审核`
      : "";
  return `${structure}${document.truncated ? " · 已保留前 6 万字" : ""}${images}`;
};
const sourceKindLabel = (document: SourceDocument) => document.sourceKind === "conversation" || document.kind === "chat-export"
  ? "智能体对话"
  : document.sourceKind === "video" || document.kind === "transcript"
    ? "视频字幕"
    : document.kind === "html"
      ? "网页归档"
      : "文档";
const sourceKindFilter = (document: SourceDocument): Exclude<SourceCenterFilter, "all"> => document.sourceKind === "conversation" || document.kind === "chat-export"
  ? "conversation"
  : document.sourceKind === "video" || document.kind === "transcript"
    ? "video"
    : "document";
const parsedDocumentImageBlob = (image: ParsedEmbeddedDocumentImage) => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(image.dataBase64) || image.dataBase64.length % 4 === 1) throw new Error("DOCUMENT_IMAGE_BASE64_INVALID");
  const bytes = Uint8Array.from(atob(image.dataBase64), (character) => character.charCodeAt(0));
  if (bytes.byteLength !== image.byteSize) throw new Error("DOCUMENT_IMAGE_SIZE_MISMATCH");
  return new Blob([bytes], { type: image.mimeType });
};
const parsedSourceMetadata = (value: unknown): KnowledgeSourceMetadata | Record<string, never> => {
  if (!isKnowledgeSourceMetadata(value)) return {};
  return {
    schemaVersion: value.schemaVersion,
    sourceKind: value.sourceKind,
    sourceFormat: value.sourceFormat,
    adapter: value.adapter,
    processorVersion: value.processorVersion,
    contentHash: value.contentHash,
    fragments: value.fragments,
    ...(value.externalMediaRefs?.length ? { externalMediaRefs: value.externalMediaRefs } : {}),
  };
};
type KnowledgeQaMessage = {
  id: number;
  role: "user" | "ai";
  text: string;
  sources?: string[];
  sourceDetails?: { id: string; nodeId: string; title: string; kind: "knowledge-card" | "archived-conversation" | "source-document" | "image"; documentId?: string; locatorLabel?: string; excerpt?: string; assetId?: string }[];
  grounding?: { claimCount: number; citedClaimCount: number; citationCoverage: number; invalidCitationIndexes: number[]; status: "covered" | "caution" };
  status?: "loading" | "error";
};
type DigestDecision = "accept" | "edit" | "reject";
type DigestPreviewStatus = "idle" | "extracting" | "ready" | "error";
type DigestCandidateFilter = "all" | "create_node" | "update_node" | "add_relation" | "update_relation" | "destructive";
type DigestGraphReview = { auditId: string; nodeIds: string[]; edgeIds: string[]; appliedCount: number };
type DocumentEvidenceViewerState = { documentId: string; locatorLabel?: string; quote?: string };
type DocumentImageReviewDecision = { assetId: string; decision: "attach" | "reject"; nodeId?: string };
const retryableDigestPreviewCodes = new Set(["RATE_LIMIT", "PROVIDER_TIMEOUT", "PROVIDER_UNAVAILABLE", "NETWORK_ERROR", "WORKFLOW_FAILED", "MODEL_OUTPUT_REPAIR_FAILED", "MODEL_OUTPUT_INVALID", "EVIDENCE_VALIDATION_FAILED", "NO_VERIFIED_EXTRACTION"]);
type SourceCenterFilter = "all" | "document" | "conversation" | "video";
type MediaStorageSummary = { status: "idle" | "loading" | "ready" | "error"; total: number; active: number; protected: number; eligible: number; untracked: number; byteSize: number; message?: string };
const emptyMediaStorageSummary = (): MediaStorageSummary => ({ status: "idle", total: 0, active: 0, protected: 0, eligible: 0, untracked: 0, byteSize: 0 });
const readMediaStorageSummary = async (accountId: string, libraryId: string, referencedAssetIds: Iterable<string>): Promise<MediaStorageSummary> => {
  const referenced = new Set(referencedAssetIds);
  const assets = await listMediaAssets(accountId, libraryId);
  const actions = planMediaAssetRetention(assets, referenced);
  const actionById = new Map(actions.map((action) => [action.assetId, action.action]));
  return {
    status: "ready",
    total: assets.length,
    active: assets.filter((asset) => referenced.has(asset.id)).length,
    protected: assets.filter((asset) => !referenced.has(asset.id) && Boolean(asset.orphanedAt) && actionById.get(asset.id) !== "delete").length,
    eligible: actions.filter((action) => action.action === "delete").length,
    untracked: actions.filter((action) => action.action === "mark").length,
    byteSize: assets.reduce((total, asset) => total + asset.byteSize, 0),
  };
};
const readableBytes = (byteSize: number) => byteSize >= 1024 * 1024 ? `${(byteSize / 1024 / 1024).toFixed(1)} MB` : `${Math.max(0, Math.round(byteSize / 1024))} KB`;
type Overlay = "digest" | "archive" | "sources" | "settings" | "profile" | "graph" | "detail" | "libraries" | null;
type InlineNodeEditor = { mode: "rename" | "child"; nodeId: string } | null;
type KnowledgeContextMenu = { nodeId: string; x: number; y: number } | null;
type ConversationContextMenu = { conversationId: string; x: number; y: number } | null;
type ConversationRename = { conversationId: string; draft: string } | null;
type ConversationRemoval = { mode: "permanent" | "empty-trash"; conversationId?: string } | null;
type ChatStatus = "idle" | "submitting" | "streaming" | "error";
type ChatErrorInfo = { message: string; code: string; retryable: boolean; requestId?: string };
type OnlineCatalogState = { status: "loading" | "ready" | "error"; models: { id: string; name: string }[]; total: number; message: string };
type ConnectionCheck = { providerId: ChatProviderId; modelId: string; status: "checking" | "ready" | "error"; message: string };
type ProviderCatalogStatus = "loading" | "ready" | "stale" | "error";
type GraphGenerationStatus = "idle" | "generating" | "error";
type LibraryEntryReason = "graph" | "qa" | "conversation" | null;
type LibraryManagerMode = "list" | "create";
type ShareCodeStatus = "idle" | "generating" | "ready" | "error";
type ShareImportStatus = "idle" | "parsing" | "ready" | "error";
type ProviderCredentialMode = "admin" | "personal";
type GeneratedKnowledgeGraph = {
  title: string;
  description: string;
  provider: string;
  modelId: string;
  nodes: { id: string; title: string; parentId: string | null; relatedIds?: string[]; description: string; keyPoints: string[] }[];
  relations?: { sourceId: string; targetId: string; kind: "hierarchy" | "related"; label: string }[];
};
type ColorTheme = "violet" | "ocean" | "teal";
type UserProviderConfig = { apiKey: string; selectedModelIds: string[]; modelNames?: Record<string, string>; storage: "session" | "device"; updatedAt: string };
type UserProviderConfigs = Partial<Record<ChatProviderId, UserProviderConfig>>;
type ProviderCredentialModes = Partial<Record<ChatProviderId, ProviderCredentialMode>>;
type DigestModelPreference = { providerId: ChatProviderId; modelId: string };
type VisionModelConfiguration = { providerId: ChatProviderId; providerName: string; modelId: string; modelName: string; apiKey?: string };

const graphGenerationStages = [
  { title: "正在连接 AI 服务", detail: "确认管理员配置和当前模型可以用于生成。", progress: 18 },
  { title: "正在理解学习主题", detail: "分析主题边界、学习目标和适合的起步层级。", progress: 40 },
  { title: "正在提取知识节点", detail: "识别可独立解释的概念、技术、组件与方法。", progress: 68 },
  { title: "正在校验节点关系", detail: "去除重复与泛化节点，检查主干和跨分支关系。", progress: 88 },
] as const;

const digestExtractionStages = [
  { title: "正在整理知识来源", detail: "读取消息与关联文档，并建立可追溯的来源编号。" },
  { title: "正在抽取知识点与关系", detail: "识别可以独立解释的概念、方法、组件与它们的关系。" },
  { title: "正在对照现有知识图谱", detail: "匹配已有节点、去除重复概念，并判断新增或更新。" },
  { title: "正在校验证据并生成审核项", detail: "核对原文引用与关系方向，所有修改仍需你最终确认。" },
] as const;

const digestExtractionProgress = (elapsedMilliseconds: number) => elapsedMilliseconds <= 12_000
  ? Math.min(72, elapsedMilliseconds / 12_000 * 72)
  : Math.min(94, 72 + (elapsedMilliseconds - 12_000) / 18_000 * 18);
const digestExtractionStageIndex = (progress: number) => progress < 25 ? 0 : progress < 50 ? 1 : progress < 75 ? 2 : 3;
const subscribeToHydration = () => () => {};
const getClientHydrationSnapshot = () => true;
const getServerHydrationSnapshot = () => false;

const digestCandidateMatchesFilter = (candidate: DigestCandidate, filter: DigestCandidateFilter) => {
  if (filter === "all") return true;
  if (filter === "create_node") return candidate.operation === "create_node";
  if (filter === "update_node") return candidate.operation === "update_document";
  if (filter === "add_relation") return candidate.operation === "add_relation";
  if (filter === "update_relation") return candidate.operation === "move_node" || candidate.operation === "remove_relation";
  return candidate.operation === "delete_node" || candidate.operation === "merge_node";
};

const presetKnowledgeGraph: GeneratedKnowledgeGraph = {
  title: "AI Infra 学习地图",
  description: "开发验证通过的预制示例：从推理、训练与系统基础设施建立 AI Infra 的完整学习框架。",
  provider: "知径预制内容",
  modelId: "preset-ai-infra-v1",
  nodes: [
    { id: "ai", title: "AI Infra", parentId: null, description: "支撑 AI 模型训练、部署与稳定运行的基础设施体系。", keyPoints: ["理解端到端技术栈", "建立性能与成本视角"] },
    { id: "inference", title: "推理服务", parentId: "ai", description: "将模型能力转化为低延迟、高吞吐的在线服务。", keyPoints: ["区分延迟与吞吐", "理解批处理策略"] },
    { id: "training", title: "训练基础设施", parentId: "ai", description: "支撑大规模模型训练的数据、计算与容错系统。", keyPoints: ["理解并行策略", "识别训练瓶颈"] },
    { id: "system", title: "系统与调度", parentId: "ai", description: "管理 GPU、网络与集群资源的系统能力。", keyPoints: ["理解资源隔离", "掌握调度目标"] },
    { id: "framework", title: "推理框架", parentId: "inference", description: "组织模型执行、算子调度与请求批处理。", keyPoints: ["比较主流框架", "定位运行时开销"] },
    { id: "kv", title: "KV Cache 优化", parentId: "inference", description: "通过缓存复用和分页管理降低生成式推理成本。", keyPoints: ["理解 PagedAttention", "分析显存碎片"] },
    { id: "scheduling", title: "服务化调度", parentId: "inference", relatedIds: ["system"], description: "协调连续批处理、优先级与抢占以满足服务目标。", keyPoints: ["设计调度策略", "平衡公平与吞吐"] },
    { id: "communication", title: "集合通信", parentId: "training", relatedIds: ["system"], description: "用 AllReduce 等通信原语同步分布式训练状态。", keyPoints: ["理解 NCCL 拓扑", "分析通信计算重叠"] },
    { id: "data-pipeline", title: "训练数据管线", parentId: "training", description: "稳定地完成数据读取、预处理、混洗与供给。", keyPoints: ["避免数据饥饿", "设计可恢复管线"] },
    { id: "gpu-virtualization", title: "GPU 资源隔离", parentId: "system", description: "通过切分、配额与调度提升 GPU 集群利用率。", keyPoints: ["理解隔离边界", "评估共享开销"] },
    { id: "paged", title: "分页注意力（PagedAttention）", parentId: "kv", description: "将 KV Cache 划分为固定大小的块并按需分配，避免为请求预留连续显存。", keyPoints: ["分页管理 KV Cache", "降低连续显存分配造成的碎片"] },
    { id: "block-table", title: "块表管理", parentId: "paged", description: "维护逻辑缓存块到物理缓存块的映射，是分页注意力的核心机制。", keyPoints: ["理解逻辑块与物理块映射", "支持缓存块按需分配与回收"] },
    { id: "continuous-batching", title: "连续批处理", parentId: "scheduling", description: "在每个解码步移除已完成序列并补入新请求，提高设备利用率。", keyPoints: ["动态补入新请求", "减少等待最长序列造成的空转"] },
  ],
};

const multimodalArchitecturePreset: GeneratedKnowledgeGraph = {
  title: "多模态大模型技术架构演化学习地图",
  description: "从双塔对齐、查询桥接、视觉投影到原生多模态，理解代表模型与关键连接机制的架构演进。",
  provider: "知径预制内容",
  modelId: "preset-multimodal-architecture-v1",
  nodes: [
    { id: "mm-root", title: "多模态大模型架构", parentId: null, description: "联合理解与生成文本、图像、语音等多种模态的大模型技术体系。", keyPoints: ["理解架构演进主线", "区分模态连接方式"] },
    { id: "mm-dual", title: "双塔对齐架构", parentId: "mm-root", description: "分别编码视觉与文本，并在共享表征空间中完成跨模态对齐。", keyPoints: ["对比学习", "共享向量空间"] },
    { id: "mm-clip", title: "CLIP", parentId: "mm-dual", description: "使用大规模图文对比学习获得可迁移的视觉语言表征。", keyPoints: ["图文对比预训练", "零样本迁移"] },
    { id: "mm-bridge", title: "查询桥接架构", parentId: "mm-root", relatedIds: ["mm-dual"], description: "用少量可学习查询连接冻结的视觉编码器与语言模型。", keyPoints: ["压缩视觉信息", "降低对齐成本"] },
    { id: "mm-qformer", title: "Q-Former", parentId: "mm-bridge", description: "以可学习查询从视觉特征中提取语言模型需要的信息。", keyPoints: ["查询令牌", "跨注意力桥接"] },
    { id: "mm-projection", title: "视觉投影架构", parentId: "mm-root", relatedIds: ["mm-bridge"], description: "通过轻量投影层把视觉特征映射为语言模型可以接收的令牌。", keyPoints: ["特征投影", "视觉指令微调"] },
    { id: "mm-llava", title: "LLaVA", parentId: "mm-projection", description: "以视觉编码器、投影连接器和语言模型组成通用视觉对话架构。", keyPoints: ["视觉指令数据", "端到端对话"] },
    { id: "mm-native", title: "原生多模态架构", parentId: "mm-root", relatedIds: ["mm-projection"], description: "在统一模型中共同训练多种模态的理解、推理与生成能力。", keyPoints: ["统一建模", "跨模态推理"] },
    { id: "mm-token", title: "统一多模态令牌", parentId: "mm-native", description: "将不同模态表示组织到统一的序列空间中进行联合计算。", keyPoints: ["统一序列表示", "混合模态上下文"] },
    { id: "mm-omni", title: "端到端全模态", parentId: "mm-native", description: "直接处理并生成文本、视觉和语音信息，减少级联系统造成的信息损失。", keyPoints: ["实时语音视觉", "端到端生成"] },
  ],
};

const presetKnowledgeGraphs = [presetKnowledgeGraph, multimodalArchitecturePreset] as const;

const presetRelatedParents = new Map(presetKnowledgeGraph.nodes.filter((node) => node.relatedIds?.length).map((node) => [node.id, node.relatedIds ?? []]));

const addPresetRelationships = (nodes: KnowledgeNode[]) => {
  if (!presetKnowledgeGraph.nodes.every((presetNode) => nodes.some((node) => node.id === presetNode.id))) return { nodes, changed: false };
  let changed = false;
  const nextNodes = nodes.map((node) => {
    const relatedIds = presetRelatedParents.get(node.id);
    if (!relatedIds?.length) return node;
    const additionalParentIds = Array.from(new Set([...node.additionalParentIds, ...relatedIds])).filter((id) => id !== node.primaryParentId);
    if (additionalParentIds.length === node.additionalParentIds.length) return node;
    changed = true;
    return { ...node, additionalParentIds };
  });
  return { nodes: nextNodes, changed };
};

const graphGenerationStageIndex = (seconds: number) => seconds < 3 ? 0 : seconds < 8 ? 1 : seconds < 16 ? 2 : 3;
const providerCatalogCacheKey = "zhijing-provider-catalog-v1";
const providerCatalogCacheMaxAgeMs = 24 * 60 * 60 * 1_000;

function readCachedProviderCatalog() {
  try {
    const payload = JSON.parse(window.localStorage.getItem(providerCatalogCacheKey) || "null") as { savedAt?: unknown; providers?: unknown } | null;
    if (!payload || typeof payload.savedAt !== "number" || Date.now() - payload.savedAt > providerCatalogCacheMaxAgeMs || !Array.isArray(payload.providers)) return undefined;
    const knownProviderIds = new Set(CHAT_PROVIDERS.map((provider) => provider.id));
    const providers = payload.providers.filter((provider): provider is ChatProviderAvailability => Boolean(provider
      && typeof provider === "object"
      && knownProviderIds.has((provider as ChatProviderAvailability).id)
      && Array.isArray((provider as ChatProviderAvailability).models)));
    return providers.length ? providers : undefined;
  } catch {
    return undefined;
  }
}

function cacheProviderCatalog(providers: ChatProviderAvailability[]) {
  try {
    window.localStorage.setItem(providerCatalogCacheKey, JSON.stringify({ savedAt: Date.now(), providers }));
  } catch {
    // Catalog caching is an availability enhancement; private browsing may reject storage.
  }
}

async function requestProviderCatalog() {
  const response = await fetch("/api/chat/models", { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error("模型目录读取失败");
  const payload = await response.json() as { providers?: ChatProviderAvailability[] };
  if (!Array.isArray(payload.providers)) throw new Error("模型目录格式错误");
  return payload.providers;
}

function AdministratorProviderOption({ provider, catalogStatus, active, continueAfterSelection, onActivate, onPersonalSetup, onRetry }: {
  provider: ChatProviderAvailability;
  catalogStatus: ProviderCatalogStatus;
  active: boolean;
  continueAfterSelection: boolean;
  onActivate: () => void;
  onPersonalSetup: () => void;
  onRetry: () => void;
}) {
  const model = provider.models[0];
  const available = provider.configured && Boolean(model) && provider.sharedTest?.available !== false;
  const stale = catalogStatus === "stale";
  const checking = !available && catalogStatus === "loading";
  const unreadable = !available && catalogStatus === "error";
  const detail = available
    ? `${model.name} · ${stale ? "已保留上次确认结果，联网后自动复查" : active ? "已设为当前模型" : provider.sharedTest?.enabled ? "共享管理员服务可用" : "管理员服务可用"}`
    : checking ? "正在读取服务端配置…"
      : unreadable ? "暂时无法读取服务状态，不代表管理员未配置"
        : "管理员尚未开放此服务，可使用个人 API Key";
  const badge = available ? stale ? "等待联网" : active ? "正在使用" : "可直接使用" : checking ? "检查中" : unreadable ? "状态未知" : "个人配置";

  return <article className={available ? active ? "active" : "" : unreadable ? "status-error" : "unavailable"} aria-label={`${provider.name} 管理员配置`}>
    <span>{available ? active ? <CheckCircle size={20} weight="fill" /> : <Sparkle size={20} weight="fill" /> : checking ? <ArrowClockwise className="spin" size={20} /> : unreadable ? <ArrowClockwise size={20} /> : <WarningCircle size={20} weight="fill" />}</span>
    <div><strong>{provider.name}</strong><small>{detail}</small></div>
    <b>{badge}</b>
    <button className={available ? "primary-button" : "secondary-button"} onClick={available ? onActivate : unreadable ? onRetry : onPersonalSetup} disabled={checking}>
      {available ? active ? <CheckCircle size={15} weight="fill" /> : <Check size={15} weight="bold" /> : unreadable ? <ArrowClockwise size={15} /> : <Key size={15} />}
      {available ? active ? continueAfterSelection ? "确认并继续" : "正在使用" : continueAfterSelection ? "使用并继续" : "使用管理员配置" : unreadable ? "重新检查" : checking ? "检查中…" : "配置个人 API Key"}
    </button>
  </article>;
}

const getChatClientId = (storageKey: string) => {
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.localStorage.setItem(storageKey, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
};
const chatErrorTitle = (code: string) => ({
  PROVIDER_UNCONFIGURED: "需要配置模型",
  AUTH_ERROR: "模型凭据不可用",
  QUOTA_EXHAUSTED: "模型额度已用完",
  SHARED_QUOTA_EXHAUSTED: "共享测试已停止",
  SHARED_DAILY_LIMIT: "共享额度今日已用完",
  SHARED_CLIENT_LIMIT: "今日测试次数已用完",
  SHARED_CONCURRENCY_LIMIT: "共享模型正在使用",
  RATE_LIMIT: "请求暂时受限",
  CONTEXT_TOO_LONG: "对话内容过长",
  CONTENT_FILTERED: "内容需要调整",
  MODEL_NOT_AVAILABLE: "模型当前不可用",
  PROVIDER_TIMEOUT: "模型响应超时",
  PROVIDER_CONNECT_TIMEOUT: "连接模型超时",
  PROVIDER_FIRST_TOKEN_TIMEOUT: "模型迟迟未开始回答",
  PROVIDER_TOTAL_TIMEOUT: "生成时间超过上限",
  PROVIDER_UNAVAILABLE: "供应商暂时不可用",
  NETWORK_ERROR: "服务器连接失败",
  CLIENT_NETWORK_ERROR: "本地服务连接中断",
  CLIENT_NETWORK_INTERRUPTED: "网络连接已中断",
  UPSTREAM_STREAM_ERROR: "输出传输中断",
  UPSTREAM_STREAM_INCOMPLETE: "回答传输未完成",
  OUTPUT_TRUNCATED: "回答达到输出上限",
}[code] ?? "回答没有完成");
const continuableChatErrorCodes = new Set(["CLIENT_NETWORK_ERROR", "CLIENT_NETWORK_INTERRUPTED", "CLIENT_STREAM_ERROR", "UPSTREAM_STREAM_ERROR", "UPSTREAM_STREAM_INCOMPLETE", "PROVIDER_STREAM_ERROR", "PROVIDER_TIMEOUT", "PROVIDER_CONNECT_TIMEOUT", "PROVIDER_FIRST_TOKEN_TIMEOUT", "PROVIDER_TOTAL_TIMEOUT", "OUTPUT_TRUNCATED"]);
const failedChatResponsePlaceholder = "本次回答未能完成。";
const canContinueChatMessage = (message?: Message) => Boolean(message?.status === "error"
  && message.text.trim()
  && message.text !== failedChatResponsePlaceholder
  && continuableChatErrorCodes.has(message.errorCode ?? ""));
const chatMessageErrorLabel = (message: Message) => canContinueChatMessage(message) ? "网络或模型连接中断 · 已保留当前内容" : "回答未完成，可重新生成";
const emptyProviderConfig = (): UserProviderConfig => ({ apiKey: "", selectedModelIds: [], storage: "session", updatedAt: "" });
const readProviderConfigStorage = (storage: Storage, key: string): UserProviderConfigs => {
  try {
    const value = JSON.parse(storage.getItem(key) || "{}") as UserProviderConfigs;
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(Object.entries(value).filter(([, config]) => config && typeof config.apiKey === "string" && Array.isArray(config.selectedModelIds))) as UserProviderConfigs;
  } catch {
    return {};
  }
};
const readProviderCredentialModes = (storageKey: string): ProviderCredentialModes => {
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey) || "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(value).filter(([, mode]) => mode === "admin" || mode === "personal")) as ProviderCredentialModes;
  } catch {
    return {};
  }
};

const readConversationDraft = (storageKey: string, id: string) => {
  if (!id) return "";
  try {
    const drafts = JSON.parse(window.localStorage.getItem(storageKey) || "{}") as Record<string, string>;
    return typeof drafts[id] === "string" ? drafts[id] : "";
  } catch {
    return "";
  }
};
const writeConversationDraft = (storageKey: string, id: string, value: string) => {
  try {
    const drafts = JSON.parse(window.localStorage.getItem(storageKey) || "{}") as Record<string, string>;
    if (value) drafts[id] = value;
    else delete drafts[id];
    window.localStorage.setItem(storageKey, JSON.stringify(drafts));
  } catch {
    // Drafts remain usable in the current tab if browser storage is unavailable.
  }
};

const colorThemeOptions: { id: ColorTheme; name: string; description: string }[] = [
  { id: "violet", name: "星夜蓝金", description: "深海蓝 · 星光金" },
  { id: "ocean", name: "澄澈海蓝", description: "群青 · 冰川青" },
  { id: "teal", name: "生长青", description: "青绿 · 琥珀金" },
];

const seedConversations: Conversation[] = [];

const initialKnowledgeQaMessages: KnowledgeQaMessage[] = [{
  id: 1,
  role: "ai",
  text: "你可以基于当前知识库提问。回答只会使用知识卡片和已归档对话，并附上可查看的来源。",
}];

const seedKnowledge: KnowledgeNode[] = [];

const knowledgeDescriptions: Record<string, string> = {};

type KnowledgeDocumentContent = KnowledgeCardContent;

const knowledgeDocuments: Record<string, KnowledgeDocumentContent> = {};

type KnowledgeLibrarySnapshot = {
  conversations: Conversation[];
  knowledgeNodes: KnowledgeNode[];
  importantNodeIds: string[];
  collapsedNodeIds: string[];
  knowledgeDocuments: Record<string, KnowledgeDocumentContent>;
  sourceDocuments?: SourceDocument[];
  knowledgeQaMessages?: KnowledgeQaMessage[];
  knowledgeRevision?: number;
  digestAudits?: DigestAuditRecord[];
  digestJobs?: DigestJobRecord[];
};

type KnowledgeLibrary = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  snapshot: KnowledgeLibrarySnapshot;
};

type WorkbenchData = {
  conversations: Conversation[];
  knowledgeNodes: KnowledgeNode[];
  importantNodeIds: string[];
  collapsedNodeIds: string[];
  knowledgeDocuments: Record<string, KnowledgeDocumentContent>;
  sourceDocuments?: SourceDocument[];
  knowledgeQaMessages?: KnowledgeQaMessage[];
  panelWidths: { knowledge: number; history: number };
  chatDefaults?: { providerId: ChatProviderId; modelId: string };
  knowledgeLibraries?: KnowledgeLibrary[];
  activeKnowledgeLibraryId?: string;
  knowledgeRevision?: number;
  digestAudits?: DigestAuditRecord[];
  digestJobs?: DigestJobRecord[];
};

type WorkbenchBackup = {
  format: "zhijing-workbench";
  version: 4;
  exportedAt: string;
  account: { id: string; name: string };
  summary: { libraries: number; conversations: number; knowledgeNodes: number; mediaAssets: number };
  data: WorkbenchData;
  mediaAssets: PortableMediaAsset[];
  integrity: BackupIntegrity;
};

const initialWorkbenchData: WorkbenchData = {
  conversations: seedConversations,
  knowledgeNodes: seedKnowledge,
  importantNodeIds: [],
  collapsedNodeIds: [],
  knowledgeDocuments,
  sourceDocuments: [],
  knowledgeQaMessages: initialKnowledgeQaMessages,
  panelWidths: { knowledge: 440, history: 330 },
  chatDefaults: { providerId: DEFAULT_CHAT_PROVIDER, modelId: DEFAULT_CHAT_MODEL },
  knowledgeLibraries: [],
  knowledgeRevision: 0,
  digestAudits: [],
  digestJobs: [],
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const isMessage = (value: unknown) => isRecord(value)
  && typeof value.id === "number"
  && (value.role === "user" || value.role === "ai")
  && typeof value.text === "string"
  && typeof value.time === "string";
const isConversation = (value: unknown) => isRecord(value)
  && typeof value.id === "string"
  && typeof value.title === "string"
  && typeof value.updatedAt === "string"
  && Array.isArray(value.tags)
  && value.tags.every((tag) => typeof tag === "string")
  && Array.isArray(value.messages)
  && value.messages.every(isMessage)
  && (value.documentIds === undefined || (Array.isArray(value.documentIds) && value.documentIds.every((id) => typeof id === "string")));
const isSourceDocumentImage = (value: unknown): value is SourceDocumentImage => isRecord(value)
  && typeof value.assetId === "string"
  && typeof value.locatorLabel === "string"
  && typeof value.altText === "string"
  && typeof value.width === "number"
  && typeof value.height === "number"
  && typeof value.byteSize === "number"
  && (value.status === "pending-review" || value.status === "attached" || value.status === "rejected");
const isSourceDocument = (value: unknown): value is SourceDocument => isRecord(value)
  && typeof value.id === "string"
  && typeof value.name === "string"
  && typeof value.mimeType === "string"
  && typeof value.size === "number"
  && typeof value.content === "string"
  && typeof value.uploadedAt === "string"
  && (value.truncated === undefined || typeof value.truncated === "boolean")
  && (value.kind === undefined || value.kind === "text" || value.kind === "markdown" || value.kind === "html" || value.kind === "chat-export" || value.kind === "transcript" || value.kind === "pdf" || value.kind === "docx")
  && (value.pageCount === undefined || typeof value.pageCount === "number")
  && (value.paragraphCount === undefined || typeof value.paragraphCount === "number")
  && (value.warnings === undefined || (Array.isArray(value.warnings) && value.warnings.every((warning) => typeof warning === "string")))
  && (value.ocr === undefined || typeof value.ocr === "boolean")
  && (value.ocrPageCount === undefined || typeof value.ocrPageCount === "number")
  && (value.embeddedImages === undefined || (Array.isArray(value.embeddedImages) && value.embeddedImages.every(isSourceDocumentImage)))
  && (value.skippedEmbeddedImageCount === undefined || typeof value.skippedEmbeddedImageCount === "number")
  && (value.retainedInLibrary === undefined || typeof value.retainedInLibrary === "boolean")
  && (value.schemaVersion === undefined || isKnowledgeSourceMetadata(value));
const isKnowledgeNode = (value: unknown) => isRecord(value)
  && typeof value.id === "string"
  && typeof value.title === "string"
  && (typeof value.primaryParentId === "string" || value.primaryParentId === null || value.primaryParentId === undefined)
  && Array.isArray(value.additionalParentIds)
  && value.additionalParentIds.every((id) => typeof id === "string")
  && typeof value.depth === "number"
  && isRecord(value.position)
  && typeof value.position.x === "number"
  && typeof value.position.y === "number";
const isKnowledgeDocumentMap = (value: unknown) => isRecord(value) && Object.values(value).every(isKnowledgeCardContent);
const isLibrarySnapshot = (value: unknown): value is KnowledgeLibrarySnapshot => isRecord(value)
  && Array.isArray(value.conversations) && value.conversations.every(isConversation)
  && Array.isArray(value.knowledgeNodes) && value.knowledgeNodes.every(isKnowledgeNode)
  && Array.isArray(value.importantNodeIds) && value.importantNodeIds.every((id) => typeof id === "string")
  && Array.isArray(value.collapsedNodeIds) && value.collapsedNodeIds.every((id) => typeof id === "string")
  && isKnowledgeDocumentMap(value.knowledgeDocuments)
  && (value.sourceDocuments === undefined || (Array.isArray(value.sourceDocuments) && value.sourceDocuments.every(isSourceDocument)))
  && (value.knowledgeRevision === undefined || typeof value.knowledgeRevision === "number")
  && (value.digestAudits === undefined || (Array.isArray(value.digestAudits) && value.digestAudits.every(isDigestAuditRecord)))
  && (value.digestJobs === undefined || (Array.isArray(value.digestJobs) && value.digestJobs.every(isDigestJobRecord)));

const isWorkbenchData = (value: unknown): value is WorkbenchData => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<WorkbenchData>;
  return Array.isArray(candidate.conversations) && candidate.conversations.every(isConversation)
    && Array.isArray(candidate.knowledgeNodes) && candidate.knowledgeNodes.every(isKnowledgeNode)
    && Array.isArray(candidate.importantNodeIds) && candidate.importantNodeIds.every((id) => typeof id === "string")
    && Array.isArray(candidate.collapsedNodeIds) && candidate.collapsedNodeIds.every((id) => typeof id === "string")
    && isKnowledgeDocumentMap(candidate.knowledgeDocuments)
    && (candidate.sourceDocuments === undefined || (Array.isArray(candidate.sourceDocuments) && candidate.sourceDocuments.every(isSourceDocument)))
    && (candidate.knowledgeRevision === undefined || typeof candidate.knowledgeRevision === "number")
    && (candidate.digestAudits === undefined || (Array.isArray(candidate.digestAudits) && candidate.digestAudits.every(isDigestAuditRecord)))
    && (candidate.digestJobs === undefined || (Array.isArray(candidate.digestJobs) && candidate.digestJobs.every(isDigestJobRecord)))
    && typeof candidate.panelWidths?.knowledge === "number"
    && typeof candidate.panelWidths?.history === "number"
    && (candidate.knowledgeLibraries === undefined || (Array.isArray(candidate.knowledgeLibraries) && candidate.knowledgeLibraries.every((library) => isRecord(library)
      && typeof library.id === "string"
      && typeof library.name === "string"
      && typeof library.description === "string"
      && typeof library.createdAt === "string"
      && typeof library.updatedAt === "string"
      && isLibrarySnapshot(library.snapshot))));
};

const migrateKnowledgeDocumentMap = (documents: Record<string, KnowledgeDocumentContent>) => Object.fromEntries(
  Object.entries(documents).map(([nodeId, document]) => [nodeId, migrateKnowledgeCardToV2(document)]),
);
const migrateSourceDocuments = (documents?: SourceDocument[]) => (documents ?? []).map((document) => ({ ...document, retainedInLibrary: document.retainedInLibrary ?? true }));

const migrateLibrarySnapshot = (snapshot: KnowledgeLibrarySnapshot): KnowledgeLibrarySnapshot => ({
  ...snapshot,
  knowledgeDocuments: migrateKnowledgeDocumentMap(snapshot.knowledgeDocuments),
  sourceDocuments: migrateSourceDocuments(snapshot.sourceDocuments),
});

const migrateWorkbenchData = (data: WorkbenchData): WorkbenchData => ({
  ...data,
  knowledgeDocuments: migrateKnowledgeDocumentMap(data.knowledgeDocuments),
  sourceDocuments: migrateSourceDocuments(data.sourceDocuments),
  knowledgeLibraries: data.knowledgeLibraries?.map((library) => ({
    ...library,
    snapshot: migrateLibrarySnapshot(library.snapshot),
  })),
});

const snapshotWorkbenchLibrary = (data: WorkbenchData): KnowledgeLibrarySnapshot => ({
  conversations: data.conversations,
  knowledgeNodes: data.knowledgeNodes,
  importantNodeIds: data.importantNodeIds,
  collapsedNodeIds: data.collapsedNodeIds,
  knowledgeDocuments: data.knowledgeDocuments,
  sourceDocuments: data.sourceDocuments ?? [],
  knowledgeQaMessages: data.knowledgeQaMessages ?? initialKnowledgeQaMessages,
  knowledgeRevision: data.knowledgeRevision ?? 0,
  digestAudits: data.digestAudits ?? [],
  digestJobs: data.digestJobs ?? [],
});

const listWorkbenchLibraries = (data: WorkbenchData): KnowledgeLibrary[] => data.knowledgeLibraries ?? [];

function KnowledgeGraphThumbnail({ nodes, importantNodeIds }: { nodes: KnowledgeNode[]; importantNodeIds: string[] }) {
  const visibleNodes = nodes;
  if (!visibleNodes.length) return <div className="library-thumbnail-empty"><KnowledgeGraphNavIcon /><span>空白知识图谱</span></div>;

  const padding = 48;
  const nodeHeight = (node: KnowledgeNode) => !node.primaryParentId && !node.detached ? 64 : 58;
  const widths = new Map(visibleNodes.map((node) => [node.id, knowledgeNodeWidth(node.title, node.depth)]));
  const positions = new Map(visibleNodes.map((node) => {
    const width = widths.get(node.id) ?? 168;
    return [node.id, { x: node.position.x - (width - 168) / 2, y: node.position.y }];
  }));
  const nodeById = new Map(visibleNodes.map((node) => [node.id, node]));
  const minX = Math.min(...visibleNodes.map((node) => positions.get(node.id)?.x ?? node.position.x));
  const minY = Math.min(...visibleNodes.map((node) => positions.get(node.id)?.y ?? node.position.y));
  const maxX = Math.max(...visibleNodes.map((node) => (positions.get(node.id)?.x ?? node.position.x) + (widths.get(node.id) ?? 168)));
  const maxY = Math.max(...visibleNodes.map((node) => (positions.get(node.id)?.y ?? node.position.y) + nodeHeight(node)));
  const viewBox = `${minX - padding} ${minY - padding} ${Math.max(304, maxX - minX + padding * 2)} ${Math.max(126, maxY - minY + padding * 2)}`;

  const primaryEdges = visibleNodes.flatMap((node) => node.primaryParentId && positions.has(node.primaryParentId) ? [{ source: node.primaryParentId, target: node.id }] : []);
  const relatedEdges = visibleNodes.flatMap((node) => node.additionalParentIds.filter((id) => positions.has(id)).map((id) => ({ source: id, target: node.id })));
  const primaryEdgePath = (sourceId: string, targetId: string) => {
    const source = positions.get(sourceId)!;
    const target = positions.get(targetId)!;
    const sourceNode = nodeById.get(sourceId)!;
    const sourceX = source.x + (widths.get(sourceId) ?? 168) / 2;
    const sourceY = source.y + nodeHeight(sourceNode);
    const targetX = target.x + (widths.get(targetId) ?? 168) / 2;
    const targetY = target.y;
    if (Math.abs(sourceX - targetX) < 1) return `M ${sourceX} ${sourceY} V ${targetY}`;
    const middleY = (sourceY + targetY) / 2;
    return `M ${sourceX} ${sourceY} V ${middleY} H ${targetX} V ${targetY}`;
  };
  const relatedEdgePath = (sourceId: string, targetId: string) => {
    const source = positions.get(sourceId)!;
    const target = positions.get(targetId)!;
    const sourceNode = nodeById.get(sourceId)!;
    const targetNode = nodeById.get(targetId)!;
    const sourceCenter = source.x + (widths.get(sourceId) ?? 168) / 2;
    const targetCenter = target.x + (widths.get(targetId) ?? 168) / 2;
    const targetOnRight = targetCenter >= sourceCenter;
    const sourceX = targetOnRight ? source.x + (widths.get(sourceId) ?? 168) : source.x;
    const sourceY = source.y + nodeHeight(sourceNode) / 2;
    const targetX = targetOnRight ? target.x : target.x + (widths.get(targetId) ?? 168);
    const targetY = target.y + nodeHeight(targetNode) / 2;
    const control = Math.max(60, Math.abs(targetX - sourceX) * .45);
    return `M ${sourceX} ${sourceY} C ${sourceX + (targetOnRight ? control : -control)} ${sourceY}, ${targetX + (targetOnRight ? -control : control)} ${targetY}, ${targetX} ${targetY}`;
  };

  return <svg className="library-graph-thumbnail" viewBox={viewBox} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${visibleNodes.length} 个知识节点的图谱缩略图`}>
    <g className="library-thumbnail-primary-edges">{primaryEdges.map((edge) => <path data-source={edge.source} data-target={edge.target} key={`${edge.source}-${edge.target}`} d={primaryEdgePath(edge.source, edge.target)} />)}</g>
    <g className="library-thumbnail-related-edges">{relatedEdges.map((edge) => <path data-source={edge.source} data-target={edge.target} key={`${edge.source}-${edge.target}`} d={relatedEdgePath(edge.source, edge.target)} />)}</g>
    {visibleNodes.map((node) => { const position = positions.get(node.id)!; const width = widths.get(node.id) ?? 168; const important = importantNodeIds.includes(node.id); const height = nodeHeight(node); return <g className={`library-thumbnail-node depth-${Math.min(node.depth, 4)} ${node.detached ? "detached" : ""}`} data-node-id={node.id} data-node-x={node.position.x} data-node-y={node.position.y} key={node.id} transform={`translate(${position.x} ${position.y})`}>
      <rect width={width} height={height} rx="10" />
      <text x="16" y={height / 2 + 5}>{node.title}</text>
      {important && <circle className="important" cx={width - 18} cy={height / 2} r="7" />}
    </g>; })}
  </svg>;
}

export default function Home() {
  const clientReady = useSyncExternalStore(subscribeToHydration, getClientHydrationSnapshot, getServerHydrationSnapshot);

  if (!clientReady) return <main className="workspace-bootstrap" aria-busy="true" aria-label="正在载入知径工作台">
    <BrandLogo variant="horizontal" alt="知径" size={132} priority />
    <span>正在进入工作台…</span>
  </main>;

  return <DemoAccessBoundary><HydratedHome /></DemoAccessBoundary>;
}

function DemoAccessBoundary({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "allowed">("checking");
  useEffect(() => {
    let active = true;
    fetch("/api/demo-auth", { cache: "no-store" })
      .then(async (response) => ({ response, body: await response.json().catch(() => ({})) as { enabled?: boolean; authenticated?: boolean } }))
      .then(({ response, body }) => {
        if (!active) return;
        if (body.enabled === false) setState("allowed");
        else if (response.ok && body.authenticated) setState("allowed");
        else window.location.replace("/login");
      })
      .catch(() => { if (active) window.location.replace("/login"); });
    return () => { active = false; };
  }, []);
  if (state !== "allowed") return <main className="workspace-bootstrap" aria-busy="true" aria-label="正在验证体验资格"><BrandLogo variant="horizontal" alt="知径" size={132} priority /><span>正在验证体验资格…</span></main>;
  return children;
}

function HydratedHome() {
  const [accountContext] = useState(() => {
    const account = readCurrentLocalAccount();
    const storageKeys = createAccountStorageKeys(account.id);
    migrateLegacyAccountStorage(account.id, storageKeys);
    return { account, storageKeys };
  });
  const { account: localAccount, storageKeys } = accountContext;
  const {
    state: workbenchData,
    hydrated,
    saveStatus,
    commit: commitWorkbench,
    updatePersisted: updateWorkbench,
    undo,
    redo,
    canUndo,
    canRedo,
    recoveryNotice,
  } = usePersistentHistoryState({
    storageKey: storageKeys.workbench,
    version: 2,
    initialState: initialWorkbenchData,
    validate: isWorkbenchData,
    migrate: migrateWorkbenchData,
  });
  const { conversations, knowledgeNodes, importantNodeIds, collapsedNodeIds, knowledgeDocuments, panelWidths } = workbenchData;
  const sourceDocuments = useMemo(() => workbenchData.sourceDocuments ?? [], [workbenchData.sourceDocuments]);
  const knowledgeQaMessages = workbenchData.knowledgeQaMessages ?? initialKnowledgeQaMessages;
  const [activeId, setActiveId] = useState("");
  const [conversationQuery, setConversationQuery] = useState("");
  const [knowledgeQuery, setKnowledgeQuery] = useState("");
  const [compactPanel, setCompactPanel] = useState<"knowledge" | "history">("history");
  const [digestSelecting, setDigestSelecting] = useState(false);
  const [selectedConversationIds, setSelectedConversationIds] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [knowledgeQaOpen, setKnowledgeQaOpen] = useState(false);
  const [knowledgeQaDraft, setKnowledgeQaDraft] = useState("");
  const [knowledgeQaStatus, setKnowledgeQaStatus] = useState<"idle" | "loading">("idle");
  const [documentEvidenceViewer, setDocumentEvidenceViewer] = useState<DocumentEvidenceViewerState | null>(null);
  const [documentImageReviewId, setDocumentImageReviewId] = useState<string | null>(null);
  const [chatStatus, setChatStatus] = useState<ChatStatus>("idle");
  const [documentUploadProgress, setDocumentUploadProgress] = useState<{ current: number; total: number; name: string; detail?: string; progress?: number } | null>(null);
  const [chatError, setChatError] = useState<ChatErrorInfo | null>(null);
  const [providerCatalog, setProviderCatalog] = useState<ChatProviderAvailability[]>(() => CHAT_PROVIDERS.map((provider) => ({ ...provider, configured: false, status: "unconfigured", statusText: "正在检查" })));
  const [providerCatalogStatus, setProviderCatalogStatus] = useState<ProviderCatalogStatus>("loading");
  const [onlineCatalogs, setOnlineCatalogs] = useState<Partial<Record<ChatProviderId, OnlineCatalogState>>>({});
  const [connectionCheck, setConnectionCheck] = useState<ConnectionCheck | null>(null);
  const [userProviderConfigs, setUserProviderConfigs] = useState<UserProviderConfigs>({});
  const [providerCredentialModes, setProviderCredentialModes] = useState<ProviderCredentialModes>({});
  const [providerDrafts, setProviderDrafts] = useState<UserProviderConfigs>({});
  const [providerConfigId, setProviderConfigId] = useState<ChatProviderId>(DEFAULT_CHAT_PROVIDER);
  const [providerKeyVisible, setProviderKeyVisible] = useState(false);
  const [providerConfigMessage, setProviderConfigMessage] = useState("");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<number | null>(null);
  const [overlay, setOverlay] = useState<Overlay>("libraries");
  const [initialKnowledgeTopic, setInitialKnowledgeTopic] = useState("");
  const [initialKnowledgeGoal, setInitialKnowledgeGoal] = useState("");
  const [graphGenerationStatus, setGraphGenerationStatus] = useState<GraphGenerationStatus>("idle");
  const [graphGenerationError, setGraphGenerationError] = useState("");
  const [graphGenerationElapsedSeconds, setGraphGenerationElapsedSeconds] = useState(0);
  const [libraryEntryReason, setLibraryEntryReason] = useState<LibraryEntryReason>(null);
  const [libraryManagerMode, setLibraryManagerMode] = useState<LibraryManagerMode>("list");
  const [returnToLibrarySetup, setReturnToLibrarySetup] = useState(false);
  const [showPersonalProviderSetup, setShowPersonalProviderSetup] = useState(false);
  const [pendingLibraryDeleteId, setPendingLibraryDeleteId] = useState<string | null>(null);
  const [expandedLibraryId, setExpandedLibraryId] = useState<string | null>(null);
  const [renamingLibraryId, setRenamingLibraryId] = useState<string | null>(null);
  const [libraryRenameDraft, setLibraryRenameDraft] = useState("");
  const [libraryDescriptionDraft, setLibraryDescriptionDraft] = useState("");
  const [sharingLibraryId, setSharingLibraryId] = useState<string | null>(null);
  const [shareCodeStatus, setShareCodeStatus] = useState<ShareCodeStatus>("idle");
  const [shareCode, setShareCode] = useState("");
  const [shareCodeError, setShareCodeError] = useState("");
  const [shareCodeCopied, setShareCodeCopied] = useState(false);
  const [shareImportOpen, setShareImportOpen] = useState(false);
  const [shareImportCode, setShareImportCode] = useState("");
  const [shareImportStatus, setShareImportStatus] = useState<ShareImportStatus>("idle");
  const [shareImportError, setShareImportError] = useState("");
  const [shareImportPreview, setShareImportPreview] = useState<KnowledgeGraphShareEnvelope | null>(null);
  const [settingsTab, setSettingsTab] = useState<"general" | "model" | "data">("general");
  const [colorTheme, setColorTheme] = useState<ColorTheme>(() => {
    if (typeof window === "undefined") return "violet";
    const savedTheme = window.localStorage.getItem(storageKeys.colorTheme);
    return savedTheme === "ocean" || savedTheme === "teal" ? savedTheme : "violet";
  });
  const prefersReducedMotion = useReducedMotion();
  const [treeMode, setTreeMode] = useState<"list" | "graph">("graph");
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [conversationMenuOpen, setConversationMenuOpen] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, DigestDecision>>({});
  const [digestDrafts, setDigestDrafts] = useState<Record<string, string>>({});
  const [digestTitleDrafts, setDigestTitleDrafts] = useState<Record<string, string>>({});
  const [selectedDigestCandidateIds, setSelectedDigestCandidateIds] = useState<string[]>([]);
  const [digestCandidates, setDigestCandidates] = useState<DigestCandidate[]>([]);
  const [digestOrchestration, setDigestOrchestration] = useState<DigestOrchestrationSummary | null>(null);
  const [digestPreviewStatus, setDigestPreviewStatus] = useState<DigestPreviewStatus>("idle");
  const [digestPreviewError, setDigestPreviewError] = useState("");
  const [digestElapsedMilliseconds, setDigestElapsedMilliseconds] = useState(0);
  const [digestRetryCount, setDigestRetryCount] = useState(0);
  const [digestDisplayProgress, setDigestDisplayProgress] = useState(0);
  const [digestCandidateFilter, setDigestCandidateFilter] = useState<DigestCandidateFilter>("all");
  const [digestModelPreference, setDigestModelPreference] = useState<DigestModelPreference | null>(null);
  const [digestModelPickerOpen, setDigestModelPickerOpen] = useState(false);
  const [digestCommitConfirmOpen, setDigestCommitConfirmOpen] = useState(false);
  const [digestCommitFromCancel, setDigestCommitFromCancel] = useState(false);
  const [digestDestructiveConfirmed, setDigestDestructiveConfirmed] = useState(false);
  const [digestGraphReview, setDigestGraphReview] = useState<DigestGraphReview | null>(null);
  const [digestBaseRevision, setDigestBaseRevision] = useState(0);
  const [digestJobId, setDigestJobId] = useState("");
  const [inlineNodeEditor, setInlineNodeEditor] = useState<InlineNodeEditor>(null);
  const [inlineNodeTitle, setInlineNodeTitle] = useState("");
  const [knowledgeContextMenu, setKnowledgeContextMenu] = useState<KnowledgeContextMenu>(null);
  const [conversationContextMenu, setConversationContextMenu] = useState<ConversationContextMenu>(null);
  const [conversationRename, setConversationRename] = useState<ConversationRename>(null);
  const [conversationRemoval, setConversationRemoval] = useState<ConversationRemoval>(null);
  const [confirmDataClear, setConfirmDataClear] = useState(false);
  const [mediaStorageSummary, setMediaStorageSummary] = useState<MediaStorageSummary>(emptyMediaStorageSummary);
  const [mediaCleanupConfirmOpen, setMediaCleanupConfirmOpen] = useState(false);
  const [mediaCleanupRunning, setMediaCleanupRunning] = useState(false);
  const [conversationManagerTab, setConversationManagerTab] = useState<"archive" | "trash">("archive");
  const [conversationManagerQuery, setConversationManagerQuery] = useState("");
  const [sourceCenterFilter, setSourceCenterFilter] = useState<SourceCenterFilter>("all");
  const [sourceCenterQuery, setSourceCenterQuery] = useState("");
  const [sourceDetailId, setSourceDetailId] = useState<string | null>(null);
  const [pendingSourceRemovalId, setPendingSourceRemovalId] = useState<string | null>(null);
  const [detailNodeId, setDetailNodeId] = useState<string | null>(null);
  const [detailReturnToGraph, setDetailReturnToGraph] = useState(false);
  const [detailFocusAssetId, setDetailFocusAssetId] = useState<string | null>(null);
  const [pendingNodeDeleteId, setPendingNodeDeleteId] = useState<string | null>(null);
  const [graphArrangeRevision, setGraphArrangeRevision] = useState(0);
  const [toast, setToast] = useState("");
  const inlineNodeInputRef = useRef<HTMLInputElement>(null);
  const conversationRenameInputRef = useRef<HTMLInputElement>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const documentUploadRef = useRef<HTMLInputElement>(null);
  const providerPersonalKeyRef = useRef<HTMLInputElement>(null);
  const shareCodeRef = useRef<HTMLTextAreaElement>(null);
  const shareImportCodeRef = useRef<HTMLTextAreaElement>(null);
  const shareTriggerRef = useRef<HTMLButtonElement | null>(null);
  const shareImportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const modelPickerRef = useRef<HTMLDivElement>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const chatAbortControllerRef = useRef<AbortController | null>(null);
  const digestAbortControllerRef = useRef<AbortController | null>(null);
  const digestProgressRef = useRef(0);
  const digestJobHydrationKeyRef = useRef("");
  const sessionHydrationRef = useRef(false);
  const digestCommitInFlightRef = useRef(false);

  const switchLocalAccount = () => {
    chatAbortControllerRef.current?.abort();
    digestAbortControllerRef.current?.abort();
    try {
      void fetch("/api/demo-auth", { method: "DELETE", keepalive: true }).catch(() => undefined);
      window.sessionStorage.removeItem(storageKeys.providerSession);
      window.localStorage.removeItem(currentLocalUserStorageKey);
    } finally {
      // A document-level replacement prevents the signed-in workspace from
      // remaining in browser history or retaining account-scoped React state.
      window.location.replace("/login");
    }
  };

  const knowledgeLibraries = listWorkbenchLibraries(workbenchData);
  const activeKnowledgeLibraryId = workbenchData.activeKnowledgeLibraryId ?? knowledgeLibraries[0]?.id ?? "";
  const activeKnowledgeLibrary = knowledgeLibraries.find((library) => library.id === activeKnowledgeLibraryId) ?? knowledgeLibraries[0];
  const referencedMediaAssetIds = useMemo(() => Array.from(new Set([
    ...Object.values(knowledgeDocuments).flatMap((document) => document.mediaRefs?.map((reference) => reference.assetId) ?? []),
    ...sourceDocuments.flatMap((document) => document.embeddedImages?.filter((image) => image.status !== "rejected").map((image) => image.assetId) ?? []),
  ])).sort(), [knowledgeDocuments, sourceDocuments]);
  const referencedMediaAssetSignature = referencedMediaAssetIds.join("|");
  const expandedLibrary = knowledgeLibraries.find((library) => library.id === expandedLibraryId) ?? null;
  const expandedLibrarySnapshot = expandedLibrary
    ? expandedLibrary.id === activeKnowledgeLibraryId ? snapshotWorkbenchLibrary(workbenchData) : expandedLibrary.snapshot
    : null;
  const sharingLibrary = knowledgeLibraries.find((library) => library.id === sharingLibraryId) ?? null;
  const sharingLibrarySnapshot = sharingLibrary
    ? sharingLibrary.id === activeKnowledgeLibraryId ? snapshotWorkbenchLibrary(workbenchData) : sharingLibrary.snapshot
    : null;

  useEffect(() => {
    if (!hydrated || !activeKnowledgeLibraryId || !referencedMediaAssetSignature) return;
    // Undo/redo or a restored backup may make a previously unreferenced asset
    // live again. Clearing its retention marker keeps history operations safe.
    void Promise.all(referencedMediaAssetIds.map((assetId) => setMediaAssetOrphaned(localAccount.id, activeKnowledgeLibraryId, assetId, false).catch(() => false)));
  }, [activeKnowledgeLibraryId, hydrated, localAccount.id, referencedMediaAssetIds, referencedMediaAssetSignature]);

  useEffect(() => {
    if (!hydrated || overlay !== "settings" || settingsTab !== "data" || !activeKnowledgeLibraryId) return;
    let cancelled = false;
    setMediaStorageSummary((current) => ({ ...current, status: "loading", message: undefined }));
    void readMediaStorageSummary(localAccount.id, activeKnowledgeLibraryId, referencedMediaAssetIds)
      .then((summary) => { if (!cancelled) setMediaStorageSummary(summary); })
      .catch(() => { if (!cancelled) setMediaStorageSummary({ ...emptyMediaStorageSummary(), status: "error", message: "无法读取本地图片存储，请刷新后重试。" }); });
    return () => { cancelled = true; };
  }, [activeKnowledgeLibraryId, hydrated, localAccount.id, overlay, referencedMediaAssetIds, referencedMediaAssetSignature, settingsTab]);

  useEffect(() => {
    const deviceConfigs = readProviderConfigStorage(window.localStorage, storageKeys.providerDevice);
    const sessionConfigs = readProviderConfigStorage(window.sessionStorage, storageKeys.providerSession);
    const configs = { ...deviceConfigs, ...sessionConfigs };
    setUserProviderConfigs(configs);
    setProviderDrafts(configs);
    setProviderCredentialModes(readProviderCredentialModes(storageKeys.providerCredentialMode));
  }, [storageKeys]);

  const active = conversations.find((conversation) => conversation.id === activeId && !conversation.archived && !conversation.trashedAt) ?? conversations.find((conversation) => !conversation.archived && !conversation.trashedAt);
  const requestedActiveProviderId = active?.providerId ?? workbenchData.chatDefaults?.providerId ?? DEFAULT_CHAT_PROVIDER;
  const requestedActiveModelId = active?.modelId ?? workbenchData.chatDefaults?.modelId ?? DEFAULT_CHAT_MODEL;
  const credentialModeForProvider = (providerId: ChatProviderId): ProviderCredentialMode => providerCredentialModes[providerId] ?? (userProviderConfigs[providerId]?.apiKey ? "personal" : "admin");
  const effectiveProviderCatalog = useMemo(() => providerCatalog.map((provider) => {
    const config = userProviderConfigs[provider.id];
    const credentialMode = providerCredentialModes[provider.id] ?? (config?.apiKey ? "personal" : "admin");
    const usesAdministratorConfiguration = credentialMode === "admin" && provider.configured;
    if (usesAdministratorConfiguration || !config?.apiKey || !config.selectedModelIds.length || provider.id === "ollama") return provider;
    const onlineModels = onlineCatalogs[provider.id]?.models ?? [];
    const models = config.selectedModelIds.map((modelId) => {
      const known = provider.models.find((model) => model.id === modelId);
      const online = onlineModels.find((model) => model.id === modelId);
      return known ?? { id: modelId, name: online?.name ?? config.modelNames?.[modelId] ?? modelId, description: "使用你的 API Key 调用" };
    });
    return { ...provider, configured: true, catalogReadable: true, status: "ready" as const, statusText: "使用你的 API Key", models };
  }), [onlineCatalogs, providerCatalog, providerCredentialModes, userProviderConfigs]);
  const requestedActiveProvider = effectiveProviderCatalog.find((provider) => provider.id === requestedActiveProviderId);
  const activeProvider = (requestedActiveProvider?.configured && requestedActiveProvider.models.length ? requestedActiveProvider : undefined)
    ?? effectiveProviderCatalog.find((provider) => provider.configured && provider.models.length)
    ?? requestedActiveProvider
    ?? effectiveProviderCatalog[0];
  const activeModel = activeProvider?.models.find((model) => model.id === requestedActiveModelId) ?? activeProvider?.models[0];
  // Treat the server catalog as the source of truth. A model removed by the
  // administrator must never continue leaking from an older browser snapshot.
  const activeProviderId = activeProvider?.id ?? requestedActiveProviderId;
  const activeModelId = activeModel?.id ?? requestedActiveModelId;
  const configuringProvider = providerCatalog.find((provider) => provider.id === providerConfigId) ?? providerCatalog[0];
  const configuringDraft = providerDrafts[providerConfigId] ?? emptyProviderConfig();
  const configuringCatalog = onlineCatalogs[providerConfigId]?.models ?? (configuringDraft.apiKey ? configuringDraft.selectedModelIds.map((modelId) => ({
    id: modelId,
    name: configuringDraft.modelNames?.[modelId] ?? modelId,
  })) : []);
  const graphProvider = effectiveProviderCatalog.find((provider) => provider.id === activeProviderId && provider.configured && provider.models.some((model) => model.id === activeModelId))
    ?? effectiveProviderCatalog.find((provider) => provider.configured && provider.models.length);
  const graphModel = graphProvider?.models.find((model) => model.id === activeModelId) ?? graphProvider?.models[0];
  const graphCredentialMode = graphProvider ? credentialModeForProvider(graphProvider.id) : "admin";
  const graphModelConfiguration = graphProvider && graphModel ? {
    providerId: graphProvider.id,
    providerName: graphProvider.name,
    modelId: graphModel.id,
    modelName: graphModel.name,
    apiKey: graphCredentialMode === "personal" ? userProviderConfigs[graphProvider.id]?.apiKey : undefined,
    credentialMode: graphCredentialMode,
  } : undefined;
  const activeVisionProvider = effectiveProviderCatalog.find((provider) => provider.id === activeProviderId && provider.configured && provider.models.some((model) => model.id === activeModelId && model.inputModalities?.includes("image")));
  const visionProvider = activeVisionProvider
    ?? effectiveProviderCatalog.find((provider) => provider.id === "deepseek" && provider.configured && provider.models.some((model) => model.inputModalities?.includes("image")))
    ?? effectiveProviderCatalog.find((provider) => provider.configured && provider.models.some((model) => model.inputModalities?.includes("image")));
  const visionModel = visionProvider?.models.find((model) => model.id === activeModelId && model.inputModalities?.includes("image"))
    ?? visionProvider?.models.find((model) => model.inputModalities?.includes("image"));
  const visionModelConfiguration: VisionModelConfiguration | undefined = visionProvider && visionModel ? {
    providerId: visionProvider.id,
    providerName: visionProvider.name,
    modelId: visionModel.id,
    modelName: visionModel.name,
    apiKey: credentialModeForProvider(visionProvider.id) === "personal" ? userProviderConfigs[visionProvider.id]?.apiKey : undefined,
  } : undefined;
  const preferredDigestProvider = digestModelPreference
    ? effectiveProviderCatalog.find((provider) => provider.id === digestModelPreference.providerId && provider.configured && provider.models.some((model) => model.id === digestModelPreference.modelId))
    : undefined;
  const digestProvider = preferredDigestProvider
    ?? effectiveProviderCatalog.find((provider) => provider.id === "deepseek" && provider.configured && provider.models.length)
    ?? graphProvider;
  const digestModel = digestProvider?.models.find((model) => model.id === digestModelPreference?.modelId)
    ?? digestProvider?.models.find((model) => model.id === "deepseek-flash")
    ?? digestProvider?.models.find((model) => model.id === "deepseek-v4-pro")
    ?? digestProvider?.models[0];
  const digestCredentialMode = digestProvider ? credentialModeForProvider(digestProvider.id) : "admin";
  const digestModelConfiguration = digestProvider && digestModel ? {
    providerId: digestProvider.id,
    providerName: digestProvider.name,
    modelId: digestModel.id,
    modelName: digestModel.name,
    apiKey: digestCredentialMode === "personal" ? userProviderConfigs[digestProvider.id]?.apiKey : undefined,
    credentialMode: digestCredentialMode,
    usesFallback: digestProvider.id !== "deepseek",
  } : undefined;
  const activeGraphGenerationStageIndex = graphGenerationStageIndex(graphGenerationElapsedSeconds);
  const activeGraphGenerationStage = graphGenerationStages[activeGraphGenerationStageIndex];
  const digestModelOptions = effectiveProviderCatalog.flatMap((provider) => provider.configured ? provider.models.map((model) => ({ providerId: provider.id, providerName: provider.name, modelId: model.id, modelName: model.name })) : []);
  const activeDigestProgress = digestDisplayProgress;
  const activeDigestStageIndex = digestExtractionStageIndex(activeDigestProgress);
  const activeDigestStage = digestExtractionStages[activeDigestStageIndex];
  const libraryEntryGuidance = libraryEntryReason === "graph"
    ? { title: "先创建知识库，再查看知识图谱", detail: "创建完成后会自动进入图谱工作台，你无需再次填写主题。" }
    : libraryEntryReason === "qa"
      ? { title: "先创建知识库，再开始知识问答", detail: "问答会基于图谱节点与学习内容回答；创建完成后会自动进入知识库问答。" }
      : libraryEntryReason === "conversation"
        ? { title: "先创建知识库，再开始学习对话", detail: "新的学习对话将归属于当前知识库，便于后续沉淀为知识节点。" }
        : null;
  const configuringCredentialMode = configuringProvider ? credentialModeForProvider(configuringProvider.id) : "admin";
  const administratorConfigurationActive = Boolean(configuringProvider?.configured
    && configuringCredentialMode === "admin"
    && activeProviderId === configuringProvider.id
    && configuringProvider.models.some((model) => model.id === activeModelId));
  const personalConfigurationRequired = providerCatalogStatus === "ready" && !configuringProvider?.configured;
  const messageModelLabel = (message: Message) => {
    if (!message.providerId || !message.modelId) return "";
    const provider = effectiveProviderCatalog.find((item) => item.id === message.providerId);
    const model = provider?.models.find((item) => item.id === message.modelId);
    return `${provider?.name ?? message.providerId} · ${model?.name ?? message.modelId}`;
  };
  const activeMessageCount = active?.messages.length ?? 0;
  const activeLastMessageText = active?.messages.at(-1)?.text ?? "";
  const activeLastAssistantMessage = active?.messages.findLast((message) => message.role === "ai");
  const canContinueInterruptedResponse = canContinueChatMessage(activeLastAssistantMessage);
  const activeTags = useMemo(() => active?.tags ?? [], [active?.tags]);
  const normalizedConversationQuery = conversationQuery.trim().toLocaleLowerCase("zh-CN");
  const conversationQueryTerms = normalizedConversationQuery.split(/\s+/).filter(Boolean);
  const visibleConversations = conversations
    .filter((conversation) => {
      if (conversation.archived || conversation.trashedAt) return false;
      const searchText = `${conversation.title} ${conversation.messages.map((message) => message.text).join(" ")} ${conversation.tags.join(" ")}`.toLocaleLowerCase("zh-CN");
      return conversationQueryTerms.every((term) => searchText.includes(term));
    })
    .sort((left, right) => {
      if (!normalizedConversationQuery) return 0;
      const leftExact = `${left.title} ${left.messages.map((message) => message.text).join(" ")}`.toLocaleLowerCase("zh-CN").includes(normalizedConversationQuery);
      const rightExact = `${right.title} ${right.messages.map((message) => message.text).join(" ")}`.toLocaleLowerCase("zh-CN").includes(normalizedConversationQuery);
      return Number(rightExact) - Number(leftExact);
    });
  const conversationListSubtitle = (conversation: Conversation) => {
    if (!normalizedConversationQuery) return `${conversation.messages.length} 条消息 · ${conversation.documentIds?.length ?? 0} 份文档 · ${conversation.tags.length} 个知识点`;
    const matched = conversation.messages.find((message) => conversationQueryTerms.some((term) => message.text.toLocaleLowerCase("zh-CN").includes(term)));
    return matched ? `${matched.role === "user" ? "你" : "AI"}：${matched.text.slice(0, 34)}${matched.text.length > 34 ? "…" : ""}` : "标题或知识标签匹配";
  };
  const conversationGroups = [
    { label: "置顶", items: visibleConversations.filter((conversation) => conversation.pinned) },
    { label: "最近", items: visibleConversations.filter((conversation) => !conversation.pinned && (conversation.updatedAt === "刚刚" || conversation.updatedAt === "昨天")) },
    { label: "更早", items: visibleConversations.filter((conversation) => !conversation.pinned && conversation.updatedAt !== "刚刚" && conversation.updatedAt !== "昨天") },
  ].filter((group) => group.items.length > 0);
  const archivedCount = conversations.filter((conversation) => conversation.archived && !conversation.trashedAt).length;
  const trashedCount = conversations.filter((conversation) => Boolean(conversation.trashedAt)).length;
  const localDataBytes = serializedByteLength(workbenchData);
  const localDataSizeKb = Math.max(1, Math.round(localDataBytes / 1024));
  const localStoragePressure = localDataPressure(localDataBytes);
  const backupSummary = useMemo(() => {
    const libraries = knowledgeLibraries.map((library) => library.id === activeKnowledgeLibraryId ? snapshotWorkbenchLibrary(workbenchData) : library.snapshot);
    return {
      libraries: libraries.length,
      conversations: libraries.reduce((total, library) => total + library.conversations.length, 0),
      knowledgeNodes: libraries.reduce((total, library) => total + library.knowledgeNodes.length, 0),
    };
  }, [activeKnowledgeLibraryId, knowledgeLibraries, workbenchData]);
  const normalizedManagerQuery = conversationManagerQuery.trim().toLocaleLowerCase("zh-CN");
  const managedConversationItems = conversations.filter((conversation) => {
    const matchesSection = conversationManagerTab === "archive" ? conversation.archived && !conversation.trashedAt : Boolean(conversation.trashedAt);
    const searchableText = `${conversation.title} ${conversation.messages.map((message) => message.text).join(" ")}`.toLocaleLowerCase("zh-CN");
    return matchesSection && (!normalizedManagerQuery || searchableText.includes(normalizedManagerQuery));
  });
  const normalizedSourceQuery = sourceCenterQuery.trim().toLocaleLowerCase("zh-CN");
  const filteredSourceDocuments = sourceDocuments.filter((document) => {
    if (sourceCenterFilter !== "all" && sourceKindFilter(document) !== sourceCenterFilter) return false;
    if (!normalizedSourceQuery) return true;
    return `${document.name} ${document.content} ${sourceKindLabel(document)}`.toLocaleLowerCase("zh-CN").includes(normalizedSourceQuery);
  });
  const sourceCenterStats = {
    total: sourceDocuments.length,
    fragments: sourceDocuments.reduce((total, document) => total + (document.fragments?.length ?? document.paragraphCount ?? document.pageCount ?? 1), 0),
    media: sourceDocuments.reduce((total, document) => total + (document.embeddedImages?.length ?? 0) + (document.externalMediaRefs?.length ?? 0), 0),
    knowledgeCards: Object.values(knowledgeDocuments).filter((document) => document.sourceDocumentIds?.some((sourceId) => sourceDocuments.some((source) => source.id === sourceId))).length,
  };
  const pendingSourceRemoval = pendingSourceRemovalId ? sourceDocuments.find((document) => document.id === pendingSourceRemovalId) : undefined;
  const pendingSourceRemovalImpact = pendingSourceRemoval ? {
    conversations: conversations.filter((conversation) => conversation.documentIds?.includes(pendingSourceRemoval.id)).length,
    knowledgeCards: Object.values(knowledgeDocuments).filter((card) => card.sourceDocumentIds?.includes(pendingSourceRemoval.id)).length,
    media: pendingSourceRemoval.embeddedImages?.length ?? 0,
  } : null;
  const sourceDetailDocument = sourceDetailId ? sourceDocuments.find((document) => document.id === sourceDetailId) : undefined;
  const sourceDetailConversations = sourceDetailDocument ? conversations.filter((conversation) => conversation.documentIds?.includes(sourceDetailDocument.id)) : [];
  const sourceDetailKnowledgeCards = sourceDetailDocument ? Object.entries(knowledgeDocuments).flatMap(([nodeId, card]) => {
    const linked = card.sourceDocumentIds?.includes(sourceDetailDocument.id)
      || card.sourceRefs?.some((reference) => reference.sourceType === "document" && reference.sourceId === sourceDetailDocument.id);
    if (!linked) return [];
    const node = knowledgeNodes.find((candidate) => candidate.id === nodeId);
    return node ? [{ node, card }] : [];
  }) : [];
  const removalConversation = conversationRemoval?.conversationId ? conversations.find((conversation) => conversation.id === conversationRemoval.conversationId) : undefined;
  const connectedKnowledgeNodes = useMemo(() => knowledgeNodes.filter((node) => !node.detached), [knowledgeNodes]);
  const selectedTagNodes = useMemo(() => orderKnowledgeNodes(connectedKnowledgeNodes).filter((node) => activeTags.includes(node.id)), [activeTags, connectedKnowledgeNodes]);
  const visibleKnowledge = useMemo(() => orderKnowledgeNodes(connectedKnowledgeNodes, knowledgeQuery ? [] : collapsedNodeIds).filter((node) => node.title.toLowerCase().includes(knowledgeQuery.toLowerCase())), [collapsedNodeIds, connectedKnowledgeNodes, knowledgeQuery]);
  const reviewedCount = digestCandidates.filter((candidate) => decisions[candidate.id]).length;
  const acceptedCount = Object.values(decisions).filter((decision) => decision === "accept" || decision === "edit").length;
  const acceptedDigestCandidates = digestCandidates.filter((candidate) => decisions[candidate.id] === "accept" || decisions[candidate.id] === "edit");
  const acceptedDigestSummary = {
    createNode: acceptedDigestCandidates.filter((candidate) => candidate.operation === "create_node").length,
    updateDocument: acceptedDigestCandidates.filter((candidate) => candidate.operation === "update_document").length,
    addRelation: acceptedDigestCandidates.filter((candidate) => candidate.operation === "add_relation").length,
    moveNode: acceptedDigestCandidates.filter((candidate) => candidate.operation === "move_node").length,
    deleteNode: acceptedDigestCandidates.filter((candidate) => candidate.operation === "delete_node").length,
    removeRelation: acceptedDigestCandidates.filter((candidate) => candidate.operation === "remove_relation").length,
    mergeNode: acceptedDigestCandidates.filter((candidate) => candidate.operation === "merge_node").length,
  };
  const acceptedDestructiveCount = acceptedDigestSummary.deleteNode + acceptedDigestSummary.removeRelation + acceptedDigestSummary.mergeNode;
  const knowledgeRevision = workbenchData.knowledgeRevision ?? 0;
  const digestAudits = workbenchData.digestAudits ?? [];
  const digestJobs = useMemo(() => workbenchData.digestJobs ?? [], [workbenchData.digestJobs]);
  const latestDigestAudit = digestAudits[0];
  const latestDigestAuditUndoable = Boolean(latestDigestAudit && canUndoDigestAudit(latestDigestAudit, knowledgeRevision, activeKnowledgeLibraryId));
  const selectedDigestConversations = conversations.filter((conversation) => selectedConversationIds.includes(conversation.id));
  const selectedDigestMessages = selectedDigestConversations.reduce((total, conversation) => total + conversation.messages.length, 0);
  const digestSourceLabels = Object.fromEntries(selectedDigestConversations.map((conversation) => [conversation.id, conversation.title]));
  const filteredDigestCandidates = digestCandidates.filter((candidate) => digestCandidateMatchesFilter(candidate, digestCandidateFilter));
  const selectedDigestCandidateIdSet = new Set(selectedDigestCandidateIds);
  const allFilteredDigestCandidatesSelected = filteredDigestCandidates.length > 0 && filteredDigestCandidates.every((candidate) => selectedDigestCandidateIdSet.has(candidate.id));
  const digestFilterCounts: Record<DigestCandidateFilter, number> = {
    all: digestCandidates.length,
    create_node: digestCandidates.filter((candidate) => digestCandidateMatchesFilter(candidate, "create_node")).length,
    update_node: digestCandidates.filter((candidate) => digestCandidateMatchesFilter(candidate, "update_node")).length,
    add_relation: digestCandidates.filter((candidate) => digestCandidateMatchesFilter(candidate, "add_relation")).length,
    update_relation: digestCandidates.filter((candidate) => digestCandidateMatchesFilter(candidate, "update_relation")).length,
    destructive: digestCandidates.filter((candidate) => digestCandidateMatchesFilter(candidate, "destructive")).length,
  };
  const selectedDigestDocumentIds = Array.from(new Set(selectedDigestConversations.flatMap((conversation) => conversation.documentIds ?? [])));
  const selectedDigestDocuments = sourceDocuments.filter((document) => selectedDigestDocumentIds.includes(document.id));
  const activeSourceDocuments = active ? sourceDocuments.filter((document) => active.documentIds?.includes(document.id)) : [];
  const contextMenuNode = knowledgeContextMenu ? knowledgeNodes.find((node) => node.id === knowledgeContextMenu.nodeId) : undefined;
  const contextMenuConversation = conversationContextMenu ? conversations.find((conversation) => conversation.id === conversationContextMenu.conversationId) : undefined;
  const detailNode = detailNodeId ? knowledgeNodes.find((node) => node.id === detailNodeId) : undefined;
  const detailPath = detailNode ? [...getAncestors(knowledgeNodes, detailNode.id), detailNode.id].map((id) => knowledgeNodes.find((node) => node.id === id)).filter((node): node is KnowledgeNode => Boolean(node)) : [];
  const detailRelatedNodes = detailNode ? knowledgeNodes.filter((node) => node.id !== detailNode.id && (node.id === detailNode.primaryParentId || node.primaryParentId === detailNode.id || detailNode.additionalParentIds.includes(node.id) || node.additionalParentIds.includes(detailNode.id))) : [];
  const detailLiveConversations = detailNode ? conversations.filter((conversation) => !conversation.archived && !conversation.trashedAt && conversation.tags.includes(detailNode.id)) : [];
  const detailArchivedConversations = detailNode ? conversations.filter((conversation) => conversation.archived && !conversation.trashedAt && conversation.tags.includes(detailNode.id)) : [];
  const detailSourceDocuments = detailNode ? sourceDocuments.filter((document) => knowledgeDocuments[detailNode.id]?.sourceDocumentIds?.includes(document.id)) : [];
  const pendingDeleteNode = pendingNodeDeleteId ? knowledgeNodes.find((node) => node.id === pendingNodeDeleteId) : undefined;
  const pendingDeleteNodeIds = pendingDeleteNode ? [pendingDeleteNode.id, ...getDescendants(knowledgeNodes, pendingDeleteNode.id)] : [];

  useEffect(() => {
    if (inlineNodeEditor) inlineNodeInputRef.current?.focus();
  }, [inlineNodeEditor]);

  useEffect(() => {
    if (!modelPickerOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof window.Node && !modelPickerRef.current?.contains(event.target)) setModelPickerOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModelPickerOpen(false);
    };
    window.addEventListener("pointerdown", closeOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [modelPickerOpen]);

  useEffect(() => {
    if (!conversationRename) return;
    const frame = window.requestAnimationFrame(() => conversationRenameInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [conversationRename]);

  useEffect(() => {
    if (!sharingLibraryId) return;
    const frame = window.requestAnimationFrame(() => shareCodeRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [sharingLibraryId, shareCodeStatus]);

  useEffect(() => {
    if (!shareImportOpen) return;
    const frame = window.requestAnimationFrame(() => shareImportCodeRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [shareImportOpen]);

  useEffect(() => {
    const textarea = composerTextareaRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${Math.min(Math.max(textarea.scrollHeight, 54), 176)}px`;
  }, [draft]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => messageEndRef.current?.scrollIntoView({ behavior: chatStatus === "streaming" ? "auto" : "smooth", block: "end" }));
    return () => window.cancelAnimationFrame(frame);
  }, [activeId, activeMessageCount, activeLastMessageText, chatStatus]);

  useEffect(() => () => {
    chatAbortControllerRef.current?.abort();
    digestAbortControllerRef.current?.abort();
  }, []);

  useEffect(() => {
    if (graphGenerationStatus !== "generating") {
      setGraphGenerationElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    setGraphGenerationElapsedSeconds(0);
    const interval = window.setInterval(() => setGraphGenerationElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(interval);
  }, [graphGenerationStatus]);

  useEffect(() => {
    if (digestPreviewStatus !== "extracting") {
      setDigestElapsedMilliseconds(0);
      return;
    }
    const startedAt = Date.now();
    const baselineProgress = digestProgressRef.current;
    setDigestElapsedMilliseconds(0);
    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const localProgress = digestExtractionProgress(elapsed);
      const nextProgress = baselineProgress + (94 - baselineProgress) * (localProgress / 94);
      setDigestElapsedMilliseconds(elapsed);
      setDigestDisplayProgress((current) => {
        const monotonic = Math.max(current, nextProgress);
        digestProgressRef.current = monotonic;
        return monotonic;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [digestPreviewStatus]);

  useEffect(() => {
    if (!hydrated) return;
    updateWorkbench((data) => {
      let changed = false;
      const interruptedActiveJobs = interruptRunningDigestJobs(data.digestJobs ?? []);
      if (interruptedActiveJobs.changed) changed = true;
      const nextConversations = data.conversations.map((conversation) => ({
        ...conversation,
        messages: conversation.messages.map((message) => {
          if (message.status !== "streaming") return message;
          changed = true;
          return { ...message, text: message.text || "上次回答已中断，请重新生成。", status: "stopped" as const };
        }),
      }));
      const migrateOriginalWidths = data.panelWidths.knowledge === 400 && data.panelWidths.history === 215;
      const activeLibrary = listWorkbenchLibraries(data).find((library) => library.id === data.activeKnowledgeLibraryId);
      const activePresetUpgrade = activeLibrary?.name === presetKnowledgeGraph.title ? addPresetRelationships(data.knowledgeNodes) : { nodes: data.knowledgeNodes, changed: false };
      let presetLibraryChanged = false;
      const nextLibraries = listWorkbenchLibraries(data).map((library) => {
        const interruptedSnapshotJobs = interruptRunningDigestJobs(library.snapshot.digestJobs ?? []);
        const snapshotWithInterruptedJobs = interruptedSnapshotJobs.changed ? { ...library.snapshot, digestJobs: interruptedSnapshotJobs.jobs } : library.snapshot;
        if (interruptedSnapshotJobs.changed) changed = true;
        if (library.name !== presetKnowledgeGraph.title) return interruptedSnapshotJobs.changed ? { ...library, snapshot: snapshotWithInterruptedJobs } : library;
        const upgrade = addPresetRelationships(library.snapshot.knowledgeNodes);
        if (!upgrade.changed) return interruptedSnapshotJobs.changed ? { ...library, snapshot: snapshotWithInterruptedJobs } : library;
        presetLibraryChanged = true;
        return { ...library, snapshot: { ...snapshotWithInterruptedJobs, knowledgeNodes: upgrade.nodes } };
      });
      return changed || migrateOriginalWidths || activePresetUpgrade.changed || presetLibraryChanged ? {
        ...data,
        conversations: nextConversations,
        knowledgeNodes: activePresetUpgrade.nodes,
        digestJobs: interruptedActiveJobs.jobs,
        knowledgeLibraries: nextLibraries,
        panelWidths: migrateOriginalWidths ? { knowledge: 440, history: 330 } : data.panelWidths,
      } : data;
    });
  }, [hydrated, updateWorkbench]);

  useEffect(() => {
    if (!hydrated || !activeKnowledgeLibraryId) return;
    const recoverable = latestRecoverableDigestJob(digestJobs, activeKnowledgeLibraryId);
    if (!recoverable) return;
    const hydrationKey = `${activeKnowledgeLibraryId}:${recoverable.id}`;
    if (digestJobHydrationKeyRef.current === hydrationKey) return;
    digestJobHydrationKeyRef.current = hydrationKey;
    setDigestJobId(recoverable.id);
    setDigestBaseRevision(recoverable.baseRevision);
    setSelectedConversationIds(recoverable.sourceConversationIds.filter((id) => conversations.some((conversation) => conversation.id === id)));
    setDigestCandidates(recoverable.candidates);
    setDigestOrchestration(recoverable.orchestration ?? null);
    setDigestDrafts(recoverable.drafts);
    setDigestTitleDrafts(recoverable.titleDrafts ?? {});
    setSelectedDigestCandidateIds([]);
    setDecisions(recoverable.decisions);
    setDigestPreviewStatus(recoverable.status === "ready" ? "ready" : "error");
    setDigestPreviewError(recoverable.error ?? "上次提炼已中断，请重新提炼。图谱没有被修改。");
    setOverlay("digest");
  }, [activeKnowledgeLibraryId, conversations, digestJobs, hydrated]);

  useEffect(() => {
    let activeRequest = true;
    const cachedProviders = readCachedProviderCatalog();
    let hasUsableCatalog = Boolean(cachedProviders);
    if (cachedProviders) {
      setProviderCatalog(cachedProviders);
      setProviderCatalogStatus("stale");
    }
    const load = () => void requestProviderCatalog()
      .then((providers) => {
        if (!activeRequest) return;
        setProviderCatalog(providers);
        setProviderCatalogStatus("ready");
        cacheProviderCatalog(providers);
        hasUsableCatalog = true;
      })
      .catch(() => {
        if (activeRequest) setProviderCatalogStatus(hasUsableCatalog ? "stale" : "error");
      });
    const handleOnline = () => load();
    const handleOffline = () => setProviderCatalogStatus((status) => status === "ready" ? "stale" : status);
    const handleVisibility = () => { if (document.visibilityState === "visible" && navigator.onLine) load(); };
    load();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      activeRequest = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!hydrated || sessionHydrationRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (sessionHydrationRef.current) return;
      const savedId = window.localStorage.getItem(storageKeys.activeConversation);
      const nextId = conversations.some((conversation) => conversation.id === savedId && !conversation.archived && !conversation.trashedAt) ? savedId! : active?.id ?? "";
      setActiveId(nextId);
      setDraft(readConversationDraft(storageKeys.drafts, nextId));
      sessionHydrationRef.current = true;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active?.id, conversations, hydrated, storageKeys]);

  useEffect(() => {
    document.documentElement.dataset.colorTheme = colorTheme;
    window.localStorage.setItem(storageKeys.colorTheme, colorTheme);
  }, [colorTheme, storageKeys.colorTheme]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const nodeId = window.location.hash.match(/^#knowledge=([\w-]+)$/)?.[1];
      if (nodeId && knowledgeNodes.some((node) => node.id === nodeId)) {
        setDetailNodeId(nodeId);
        setOverlay("detail");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [knowledgeNodes]);

  useEffect(() => {
    if (!knowledgeContextMenu && !conversationContextMenu) return;
    const closeMenu = () => {
      setKnowledgeContextMenu(null);
      setConversationContextMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => event.key === "Escape" && closeMenu();
    window.addEventListener("pointerdown", closeMenu);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", closeMenu);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [knowledgeContextMenu, conversationContextMenu]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2200);
  };

  const openLibraryManager = (reason: LibraryEntryReason = null) => {
    setPendingLibraryDeleteId(null);
    setKnowledgeContextMenu(null);
    setConversationContextMenu(null);
    setInlineNodeEditor(null);
    setModelPickerOpen(false);
    setReturnToLibrarySetup(false);
    setLibraryEntryReason(reason);
    setLibraryManagerMode(graphGenerationStatus === "generating" ? "create" : "list");
    setOverlay("libraries");
  };

  const openLibraryCreation = (reason: LibraryEntryReason = null) => {
    setPendingLibraryDeleteId(null);
    setKnowledgeContextMenu(null);
    setConversationContextMenu(null);
    setInlineNodeEditor(null);
    setModelPickerOpen(false);
    setReturnToLibrarySetup(false);
    setLibraryEntryReason(reason);
    setLibraryManagerMode("create");
    setOverlay("libraries");
  };

  const openKnowledgeDestination = (destination: "graph" | "qa") => {
    if (graphGenerationStatus === "generating") {
      openLibraryCreation(destination);
      notify("知识图谱仍在生成，完成后会自动进入工作台");
      return;
    }
    if (!knowledgeLibraries.length) {
      setLibraryEntryReason(destination);
      setOverlay(null);
      setKnowledgeQaOpen(destination === "qa");
      setCompactPanel("knowledge");
      return;
    }
    setLibraryEntryReason(null);
    setOverlay(null);
    if (destination === "graph") {
      setKnowledgeQaOpen(false);
      setCompactPanel("knowledge");
      setTreeMode("graph");
      return;
    }
    setKnowledgeQaOpen(true);
    setConversationMenuOpen(false);
    setTagPickerOpen(false);
  };

  const openSourceCenter = () => {
    if (!knowledgeLibraries.length) {
      openLibraryManager("conversation");
      notify("先创建知识库，再归档和管理知识来源");
      return;
    }
    setSourceCenterFilter("all");
    setSourceCenterQuery("");
    setOverlay("sources");
  };

  const runUndo = () => {
    const label = undo();
    if (label) notify(`已撤销：${label}`);
  };

  const runRedo = () => {
    const label = redo();
    if (label) notify(`已重做：${label}`);
  };

  useEffect(() => {
    const handleHistoryShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']")) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      if (event.shiftKey) runRedo();
      else runUndo();
    };
    window.addEventListener("keydown", handleHistoryShortcut);
    return () => window.removeEventListener("keydown", handleHistoryShortcut);
  });

  const changeColorTheme = (theme: ColorTheme) => {
    setColorTheme(theme);
    notify(`已切换为${colorThemeOptions.find((item) => item.id === theme)?.name ?? "新"}主题`);
  };

  const refreshServerConfiguration = async () => {
    setProviderCatalogStatus("loading");
    try {
      const providers = await requestProviderCatalog();
      setProviderCatalog(providers);
      setProviderCatalogStatus("ready");
      cacheProviderCatalog(providers);
    } catch {
      setProviderCatalogStatus(providerCatalog.some((provider) => provider.configured && provider.models.length) ? "stale" : "error");
    }
  };

  const readProviderModels = async (providerId: ChatProviderId) => {
    setOnlineCatalogs((current) => ({ ...current, [providerId]: { status: "loading", models: [], total: 0, message: "正在读取供应商的在线目录…" } }));
    try {
      const draftKey = providerDrafts[providerId]?.apiKey.trim();
      const response = draftKey
        ? await fetch("/api/chat/models", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ providerId, apiKey: draftKey }), cache: "no-store" })
        : await fetch(`/api/chat/models?providerId=${providerId}&refresh=1`, { cache: "no-store" });
      const payload = await response.json() as { error?: string; models?: { id: string; name: string }[]; total?: number };
      if (!response.ok || !Array.isArray(payload.models)) throw new Error(payload.error || "在线模型列表读取失败");
      const modelCount = payload.models.length;
      const successMessage = providerId === "bailian"
        ? `已同步百炼平台 Qwen 官方最新 ${modelCount} 款文本模型；勾选后保存即可用于对话。`
        : `在线目录读取成功：${modelCount} 个模型；勾选后保存即可用于对话。`;
      setOnlineCatalogs((current) => ({ ...current, [providerId]: { status: "ready", models: payload.models!, total: modelCount, message: successMessage } }));
      setProviderDrafts((current) => {
        const draft = current[providerId] ?? emptyProviderConfig();
        return { ...current, [providerId]: { ...draft, selectedModelIds: draft.selectedModelIds.filter((id) => payload.models!.some((model) => model.id === id)) } };
      });
    } catch (error) {
      setOnlineCatalogs((current) => ({ ...current, [providerId]: { status: "error", models: [], total: 0, message: error instanceof Error ? error.message : "在线模型列表读取失败" } }));
    }
  };

  const testModelConnection = async (providerId: ChatProviderId, modelId: string, apiKey?: string) => {
    setConnectionCheck({ providerId, modelId, status: "checking", message: "正在请求一条简短回答…" });
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-zhijing-client-id": getChatClientId(storageKeys.chatClientId) },
        body: JSON.stringify({ providerId, modelId, apiKey: apiKey?.trim() || undefined, messages: [{ role: "user", content: "连接测试。请只回复：连接正常" }] }),
        signal: AbortSignal.timeout(35_000),
      });
      if (!response.ok) {
        const payload = await response.json() as { error?: string; code?: string };
        throw new Error(clientErrorMessage(payload.code, payload.error || `服务返回 ${response.status}`));
      }
      const events = (await response.text()).split(/\r?\n/).filter(Boolean).flatMap((line) => {
        try { return [JSON.parse(line) as { type?: string; text?: string }]; } catch { return []; }
      });
      const streamedError = events.find((event) => event.type === "error");
      if (streamedError) throw new Error(streamedError.text || "模型流式响应出错");
      if (!events.some((event) => event.type === "content" && event.text?.trim())) throw new Error("已连接供应商，但模型没有返回可显示的内容");
      setConnectionCheck({ providerId, modelId, status: "ready", message: "连通测试通过：模型已返回内容。本次测试不会保存到历史对话。" });
    } catch (error) {
      setConnectionCheck({ providerId, modelId, status: "error", message: error instanceof Error ? error.message : "模型连通测试失败" });
    }
  };

  const updateProviderDraft = (providerId: ChatProviderId, patch: Partial<UserProviderConfig>) => {
    setProviderDrafts((current) => ({ ...current, [providerId]: { ...(current[providerId] ?? emptyProviderConfig()), ...patch } }));
    setProviderConfigMessage("");
    setConnectionCheck(null);
  };

  const persistProviderCredentialMode = (providerId: ChatProviderId, mode?: ProviderCredentialMode) => {
    setProviderCredentialModes((current) => {
      const next = { ...current };
      if (mode) next[providerId] = mode;
      else delete next[providerId];
      try { window.localStorage.setItem(storageKeys.providerCredentialMode, JSON.stringify(next)); } catch { /* The selection remains active for this tab. */ }
      return next;
    });
  };

  const activateAdministratorConfiguration = (providerId: ChatProviderId) => {
    const provider = providerCatalog.find((item) => item.id === providerId);
    if (!provider?.configured) {
      setProviderConfigMessage("管理员配置当前不可用，请刷新状态或使用个人 API Key。");
      return;
    }
    const model = provider.models.find((item) => item.id === activeModelId) ?? provider.models[0];
    if (!model) {
      setProviderConfigMessage("管理员尚未为这个供应商开放可用模型。");
      return;
    }
    const alreadyActive = credentialModeForProvider(providerId) === "admin"
      && activeProviderId === providerId
      && activeModelId === model.id;
    if (alreadyActive && returnToLibrarySetup) {
      setProviderConfigMessage(`已确认 ${provider.name} 管理员配置，当前使用 ${model.name}。`);
      setReturnToLibrarySetup(false);
      setShowPersonalProviderSetup(false);
      setOverlay("libraries");
      notify(`已确认 ${provider.name} 管理员配置，可以生成图谱`);
      return;
    }
    persistProviderCredentialMode(providerId, "admin");
    commitWorkbench("使用管理员模型配置", (data) => ({
      ...data,
      chatDefaults: { providerId, modelId: model.id },
      conversations: active ? data.conversations.map((conversation) => conversation.id === active.id ? { ...conversation, providerId, modelId: model.id } : conversation) : data.conversations,
    }));
    setConnectionCheck(null);
    setChatError(null);
    setProviderConfigMessage(`已启用 ${provider.name} 管理员配置，当前使用 ${model.name}。无需填写 API Key。`);
    notify(`已使用 ${provider.name} 管理员配置`);
    if (returnToLibrarySetup) {
      setReturnToLibrarySetup(false);
      setShowPersonalProviderSetup(false);
      setOverlay("libraries");
    }
  };

  const toggleProviderModel = (providerId: ChatProviderId, modelId: string) => {
    const draft = providerDrafts[providerId] ?? emptyProviderConfig();
    const selectedModelIds = draft.selectedModelIds.includes(modelId) ? draft.selectedModelIds.filter((id) => id !== modelId) : [...draft.selectedModelIds, modelId];
    updateProviderDraft(providerId, { selectedModelIds });
  };

  const saveProviderConfiguration = (providerId: ChatProviderId) => {
    const draft = providerDrafts[providerId] ?? emptyProviderConfig();
    if (providerId !== "ollama" && !draft.apiKey.trim()) { setProviderConfigMessage("请先填写 API Key。若要使用管理员配置，请直接选择其已有模型。"); return; }
    if (!draft.selectedModelIds.length) { setProviderConfigMessage("请至少勾选一个模型。"); return; }
    const saved: UserProviderConfig = {
      ...draft,
      apiKey: draft.apiKey.trim(),
      modelNames: Object.fromEntries(configuringCatalog.filter((model) => draft.selectedModelIds.includes(model.id)).map((model) => [model.id, model.name])),
      updatedAt: new Date().toISOString(),
    };
    const next = { ...userProviderConfigs, [providerId]: saved };
    const sessionConfigs = readProviderConfigStorage(window.sessionStorage, storageKeys.providerSession);
    const deviceConfigs = readProviderConfigStorage(window.localStorage, storageKeys.providerDevice);
    if (saved.storage === "device") {
      window.localStorage.setItem(storageKeys.providerDevice, JSON.stringify({ ...deviceConfigs, [providerId]: saved }));
      delete sessionConfigs[providerId];
      window.sessionStorage.setItem(storageKeys.providerSession, JSON.stringify(sessionConfigs));
    } else {
      window.sessionStorage.setItem(storageKeys.providerSession, JSON.stringify({ ...sessionConfigs, [providerId]: saved }));
      delete deviceConfigs[providerId];
      window.localStorage.setItem(storageKeys.providerDevice, JSON.stringify(deviceConfigs));
    }
    setUserProviderConfigs(next);
    persistProviderCredentialMode(providerId, "personal");
    const modelId = activeProviderId === providerId && saved.selectedModelIds.includes(activeModelId) ? activeModelId : saved.selectedModelIds[0];
    commitWorkbench("保存个人模型配置", (data) => ({ ...data, chatDefaults: { providerId, modelId }, conversations: active ? data.conversations.map((conversation) => conversation.id === active.id ? { ...conversation, providerId, modelId } : conversation) : data.conversations }));
    setProviderConfigMessage(`已保存 ${CHAT_PROVIDERS.find((provider) => provider.id === providerId)?.name}，启用 ${saved.selectedModelIds.length} 个模型。`);
    notify("个人模型配置已保存");
    if (returnToLibrarySetup) {
      setReturnToLibrarySetup(false);
      setOverlay("libraries");
    }
  };

  const removeUserProviderConfiguration = (providerId: ChatProviderId) => {
    const next = { ...userProviderConfigs };
    delete next[providerId];
    setUserProviderConfigs(next);
    setProviderDrafts((current) => ({ ...current, [providerId]: emptyProviderConfig() }));
    const sessionConfigs = readProviderConfigStorage(window.sessionStorage, storageKeys.providerSession);
    const deviceConfigs = readProviderConfigStorage(window.localStorage, storageKeys.providerDevice);
    delete sessionConfigs[providerId];
    delete deviceConfigs[providerId];
    window.sessionStorage.setItem(storageKeys.providerSession, JSON.stringify(sessionConfigs));
    window.localStorage.setItem(storageKeys.providerDevice, JSON.stringify(deviceConfigs));
    const serverProvider = providerCatalog.find((provider) => provider.id === providerId);
    persistProviderCredentialMode(providerId, serverProvider?.configured ? "admin" : undefined);
    if (activeProviderId === providerId && !serverProvider?.models.some((model) => model.id === activeModelId)) {
      const fallbackProvider = providerCatalog.find((provider) => provider.configured && provider.models.length) ?? providerCatalog[0];
      const fallbackModel = fallbackProvider?.models[0];
      if (fallbackProvider && fallbackModel) {
        commitWorkbench("移除个人模型配置", (data) => ({
          ...data,
          chatDefaults: { providerId: fallbackProvider.id, modelId: fallbackModel.id },
          conversations: active ? data.conversations.map((conversation) => conversation.id === active.id ? { ...conversation, providerId: fallbackProvider.id, modelId: fallbackModel.id } : conversation) : data.conversations,
        }));
      }
    }
    setProviderConfigMessage("已移除此浏览器保存的个人配置。管理员配置未受影响。");
    setConnectionCheck(null);
  };

  const selectChatModel = (providerId: ChatProviderId, modelId: string) => {
    if (chatStatus === "submitting" || chatStatus === "streaming") return;
    const provider = effectiveProviderCatalog.find((item) => item.id === providerId);
    const model = provider?.models.find((item) => item.id === modelId);
    if (!provider?.configured || !model) return;
    commitWorkbench("切换对话模型", (data) => ({
      ...data,
      chatDefaults: { providerId, modelId },
      conversations: active ? data.conversations.map((conversation) => conversation.id === active.id ? { ...conversation, providerId, modelId } : conversation) : data.conversations,
    }));
    setChatError(null);
    setConnectionCheck(null);
    setModelPickerOpen(false);
    notify(`已选择 ${provider.name} · ${model.name}；当前会话后续回答和新会话将使用它`);
  };

  const resetLibrarySession = (snapshot: KnowledgeLibrarySnapshot) => {
    chatAbortControllerRef.current?.abort();
    digestAbortControllerRef.current?.abort();
    digestAbortControllerRef.current = null;
    digestJobHydrationKeyRef.current = "";
    setChatStatus("idle");
    setChatError(null);
    sessionHydrationRef.current = true;
    const nextId = snapshot.conversations.find((conversation) => !conversation.archived && !conversation.trashedAt)?.id ?? "";
    setActiveId(nextId);
    setDraft(readConversationDraft(storageKeys.drafts, nextId));
    try { window.localStorage.setItem(storageKeys.activeConversation, nextId); } catch { /* Library switching remains available without storage. */ }
    setConversationQuery("");
    setKnowledgeQuery("");
    setKnowledgeQaDraft("");
    setKnowledgeQaOpen(false);
    setTreeMode("list");
    setDigestSelecting(false);
    setSelectedConversationIds([]);
    setDigestCandidates([]);
    setDigestOrchestration(null);
    setDigestDrafts({});
    setDigestTitleDrafts({});
    setSelectedDigestCandidateIds([]);
    setDecisions({});
    setDigestJobId("");
    setDigestPreviewStatus("idle");
    setDigestPreviewError("");
  };

  const switchKnowledgeLibrary = (libraryId: string) => {
    if (libraryId === activeKnowledgeLibraryId) {
      setOverlay(null);
      return;
    }
    const target = knowledgeLibraries.find((library) => library.id === libraryId);
    if (!target) return;
    digestAbortControllerRef.current?.abort();
    commitWorkbench("切换知识库", (data) => {
      const switchedAt = new Date().toISOString();
      const currentData = {
        ...data,
        digestJobs: (data.digestJobs ?? []).map((job) => job.status === "extracting" ? {
          ...job,
          status: "cancelled" as const,
          updatedAt: switchedAt,
          error: "切换知识库时已停止提炼。图谱没有被修改。",
        } : job),
      };
      const libraries = listWorkbenchLibraries(currentData).map((library) => library.id === (currentData.activeKnowledgeLibraryId ?? activeKnowledgeLibraryId)
        ? { ...library, updatedAt: "刚刚", snapshot: snapshotWorkbenchLibrary(currentData) }
        : library);
      const next = libraries.find((library) => library.id === libraryId);
      return next ? {
        ...currentData,
        ...next.snapshot,
        knowledgeQaMessages: next.snapshot.knowledgeQaMessages ?? initialKnowledgeQaMessages,
        knowledgeLibraries: libraries,
        activeKnowledgeLibraryId: libraryId,
      } : data;
    });
    resetLibrarySession(target.snapshot);
    setOverlay(null);
    notify(`已进入知识库“${target.name}”`);
  };

  const enterLibrarySetupModelSettings = () => {
    setReturnToLibrarySetup(true);
    setShowPersonalProviderSetup(false);
    const preferredProvider = providerCatalog.find((provider) => provider.id === activeProviderId && provider.configured && provider.models.length)
      ?? providerCatalog.find((provider) => provider.configured && provider.models.length);
    if (preferredProvider) setProviderConfigId(preferredProvider.id);
    setSettingsTab("model");
    setOverlay("settings");
  };

  const openPersonalProviderSetup = (providerId: ChatProviderId) => {
    setProviderConfigId(providerId);
    setShowPersonalProviderSetup(true);
    setProviderKeyVisible(false);
    setProviderConfigMessage("");
    setConnectionCheck(null);
    window.requestAnimationFrame(() => providerPersonalKeyRef.current?.focus());
  };

  const buildGeneratedSnapshot = (graph: GeneratedKnowledgeGraph): KnowledgeLibrarySnapshot => {
    const rawNodes: KnowledgeNode[] = graph.nodes.map((node) => ({
      id: node.id,
      title: node.title,
      primaryParentId: node.parentId ?? undefined,
      additionalParentIds: node.relatedIds ?? [],
      depth: 0,
      position: { x: 0, y: 0 },
    }));
    const knowledgeNodes = arrangeMindMapPositions(refreshDepths(rawNodes));
    const generatedDocuments = Object.fromEntries(graph.nodes.map((node) => [node.id, {
      summary: node.description,
      sections: [{ title: "概念定位", body: node.description }],
      keyPoints: node.keyPoints,
    }]));
    return { conversations: [], knowledgeNodes, importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments: generatedDocuments, sourceDocuments: [], knowledgeQaMessages: initialKnowledgeQaMessages, knowledgeRevision: 0, digestAudits: [] };
  };

  const finishKnowledgeLibraryCreation = (name: string, description: string, snapshot: KnowledgeLibrarySnapshot) => {
    const requestedDestination = libraryEntryReason;
    const id = `library-${Date.now()}`;
    const nextLibrary: KnowledgeLibrary = { id, name, description, createdAt: new Date().toLocaleDateString("zh-CN"), updatedAt: "刚刚", snapshot };
    commitWorkbench("新建知识库", (data) => {
      const libraries = listWorkbenchLibraries(data).map((library) => library.id === (data.activeKnowledgeLibraryId ?? activeKnowledgeLibraryId)
        ? { ...library, updatedAt: "刚刚", snapshot: snapshotWorkbenchLibrary(data) }
        : library);
      return { ...data, ...snapshot, knowledgeLibraries: [nextLibrary, ...libraries], activeKnowledgeLibraryId: id };
    });
    resetLibrarySession(snapshot);
    setTreeMode(snapshot.knowledgeNodes.length ? "graph" : "list");
    setCompactPanel("knowledge");
    setInitialKnowledgeTopic("");
    setInitialKnowledgeGoal("");
    setGraphGenerationError("");
    setGraphGenerationStatus("idle");
    setLibraryEntryReason(null);
    setKnowledgeQaOpen(requestedDestination === "qa");
    setCompactPanel("knowledge");
    setLibraryManagerMode("list");
    setOverlay(null);
    notify(`已创建知识图谱“${name}”`);
  };

  const importSharedKnowledgeGraph = () => {
    if (!shareImportPreview || shareImportStatus !== "ready") return;
    const { graph } = shareImportPreview;
    const existingNames = new Set(knowledgeLibraries.map((library) => library.name));
    const baseName = `${graph.name}（分享副本）`;
    let importedName = baseName;
    let duplicateIndex = 2;
    while (existingNames.has(importedName)) importedName = `${baseName} ${duplicateIndex++}`;
    const snapshot: KnowledgeLibrarySnapshot = {
      conversations: [],
      knowledgeNodes: graph.knowledgeNodes,
      importantNodeIds: graph.importantNodeIds,
      collapsedNodeIds: graph.collapsedNodeIds,
      knowledgeDocuments: graph.knowledgeDocuments,
      sourceDocuments: [],
      knowledgeQaMessages: initialKnowledgeQaMessages,
      knowledgeRevision: 0,
      digestAudits: [],
      digestJobs: [],
    };
    setShareImportOpen(false);
    setShareImportCode("");
    setShareImportStatus("idle");
    setShareImportError("");
    setShareImportPreview(null);
    finishKnowledgeLibraryCreation(importedName, graph.description || "通过知径分享码导入的知识图谱。", snapshot);
    notify(`已导入“${importedName}”，原知识库未受影响`);
  };

  const createKnowledgeLibrary = async () => {
    const topic = initialKnowledgeTopic.trim();
    if (!topic || graphGenerationStatus === "generating") return;
    if (!graphModelConfiguration) {
      setGraphGenerationError("生成图谱前，请先启用管理员配置，或配置个人 API Key。");
      enterLibrarySetupModelSettings();
      return;
    }
    setGraphGenerationElapsedSeconds(0);
    setGraphGenerationStatus("generating");
    setGraphGenerationError("");
    try {
      const response = await fetch("/api/knowledge-graph/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topic,
          goal: initialKnowledgeGoal.trim() || undefined,
          providerId: graphModelConfiguration.providerId,
          modelId: graphModelConfiguration.modelId,
          apiKey: graphModelConfiguration.apiKey,
        }),
        signal: AbortSignal.timeout(150_000),
      });
      const payload = await response.json() as GeneratedKnowledgeGraph & { error?: string; code?: string };
      if (!response.ok || !Array.isArray(payload.nodes)) throw new Error(clientErrorMessage(payload.code, payload.error || "知识图谱生成失败"));
      finishKnowledgeLibraryCreation(formatLearningMapTitle(topic), payload.description || `围绕「${topic}」整理核心概念、技术关系与学习路径。`, buildGeneratedSnapshot(payload));
    } catch (error) {
      setGraphGenerationStatus("error");
      setGraphGenerationError(error instanceof Error ? error.message : "知识图谱生成失败，请重试。");
    }
  };

  const createBlankKnowledgeLibrary = () => {
    const topic = initialKnowledgeTopic.trim();
    if (!topic) return;
    const rootId = `topic-${Date.now()}`;
    const snapshot: KnowledgeLibrarySnapshot = {
      conversations: [],
      knowledgeNodes: [{ id: rootId, title: topic, additionalParentIds: [], depth: 0, position: { x: 0, y: 0 } }],
      importantNodeIds: [],
      collapsedNodeIds: [],
      knowledgeDocuments: { [rootId]: { summary: initialKnowledgeGoal.trim() || `围绕${topic}持续整理概念、关系与学习证据。`, sections: [{ title: "学习边界", body: initialKnowledgeGoal.trim() || `围绕${topic}持续整理概念、关系与学习证据。` }], keyPoints: [] } },
      sourceDocuments: [],
      knowledgeQaMessages: initialKnowledgeQaMessages,
      knowledgeRevision: 0,
      digestAudits: [],
    };
    finishKnowledgeLibraryCreation(formatLearningMapTitle(topic), initialKnowledgeGoal.trim() || `围绕「${topic}」持续整理核心概念、知识关系与学习记录。`, snapshot);
  };

  const createPresetKnowledgeLibraries = () => {
    const requestedDestination = libraryEntryReason;
    const createdAt = new Date().toLocaleDateString("zh-CN");
    const timestamp = Date.now();
    const presetLibraries = presetKnowledgeGraphs.map((graph, index): KnowledgeLibrary => ({
      id: `library-preset-${timestamp}-${index}`,
      name: graph.title,
      description: graph.description,
      createdAt,
      updatedAt: "刚刚",
      snapshot: buildGeneratedSnapshot(graph),
    }));
    const activePreset = presetLibraries[0];
    commitWorkbench("载入预制知识库", (data) => ({
      ...data,
      ...activePreset.snapshot,
      knowledgeLibraries: [...presetLibraries, ...listWorkbenchLibraries(data)],
      activeKnowledgeLibraryId: activePreset.id,
    }));
    resetLibrarySession(activePreset.snapshot);
    setTreeMode("graph");
    setCompactPanel("knowledge");
    setInitialKnowledgeTopic("");
    setInitialKnowledgeGoal("");
    setGraphGenerationError("");
    setGraphGenerationStatus("idle");
    setLibraryEntryReason(null);
    setKnowledgeQaOpen(requestedDestination === "qa");
    setLibraryManagerMode("list");
    setOverlay(null);
    notify(`已载入 ${presetLibraries.length} 个预制学习地图`);
  };

  const beginLibraryRename = (library: KnowledgeLibrary) => {
    setPendingLibraryDeleteId(null);
    setRenamingLibraryId(library.id);
    setLibraryRenameDraft(library.name);
    setLibraryDescriptionDraft(library.description);
  };

  const saveLibraryRename = (libraryId: string) => {
    const name = libraryRenameDraft.trim();
    const description = libraryDescriptionDraft.trim();
    if (!name || !description) return;
    commitWorkbench("编辑知识库信息", (data) => ({
      ...data,
      knowledgeLibraries: listWorkbenchLibraries(data).map((library) => library.id === libraryId ? { ...library, name, description, updatedAt: "刚刚" } : library),
    }));
    setRenamingLibraryId(null);
    setLibraryRenameDraft("");
    setLibraryDescriptionDraft("");
    notify("知识库信息已更新");
  };

  const generateLibraryShareCode = async (library: KnowledgeLibrary) => {
    setSharingLibraryId(library.id);
    setShareCodeStatus("generating");
    setShareCode("");
    setShareCodeError("");
    setShareCodeCopied(false);
    try {
      const { createKnowledgeGraphShareCode } = await import("./lib/knowledge-graph-share");
      const snapshot = library.id === activeKnowledgeLibraryId ? snapshotWorkbenchLibrary(workbenchData) : library.snapshot;
      const code = await createKnowledgeGraphShareCode({
        name: library.name,
        description: library.description,
        knowledgeNodes: snapshot.knowledgeNodes,
        importantNodeIds: snapshot.importantNodeIds,
        collapsedNodeIds: snapshot.collapsedNodeIds,
        knowledgeDocuments: snapshot.knowledgeDocuments,
      });
      setShareCode(code);
      setShareCodeStatus("ready");
    } catch (error) {
      setShareCodeError(error instanceof Error ? error.message : "分享码生成失败，请重试。");
      setShareCodeStatus("error");
    }
  };

  const closeLibraryShare = () => {
    setSharingLibraryId(null);
    setShareCodeStatus("idle");
    setShareCode("");
    setShareCodeError("");
    setShareCodeCopied(false);
    window.requestAnimationFrame(() => shareTriggerRef.current?.focus());
  };

  const copyLibraryShareCode = async () => {
    if (!shareCode) return;
    try {
      await navigator.clipboard.writeText(shareCode);
    } catch {
      const textarea = shareCodeRef.current;
      if (!textarea) {
        setShareCodeError("浏览器没有允许复制，请手动选择分享码。");
        return;
      }
      textarea.select();
      if (!document.execCommand("copy")) {
        setShareCodeError("浏览器没有允许复制，请手动选择分享码。");
        return;
      }
    }
    setShareCodeCopied(true);
    setShareCodeError("");
    window.setTimeout(() => setShareCodeCopied(false), 1800);
  };

  const openShareImport = () => {
    setShareImportOpen(true);
    setShareImportCode("");
    setShareImportStatus("idle");
    setShareImportError("");
    setShareImportPreview(null);
  };

  const closeShareImport = () => {
    setShareImportOpen(false);
    setShareImportCode("");
    setShareImportStatus("idle");
    setShareImportError("");
    setShareImportPreview(null);
    window.requestAnimationFrame(() => shareImportTriggerRef.current?.focus());
  };

  const previewSharedKnowledgeGraph = async () => {
    if (!shareImportCode.trim() || shareImportStatus === "parsing") return;
    setShareImportStatus("parsing");
    setShareImportError("");
    setShareImportPreview(null);
    try {
      const { parseKnowledgeGraphShareCode } = await import("./lib/knowledge-graph-share");
      const preview = await parseKnowledgeGraphShareCode(shareImportCode);
      setShareImportPreview(preview);
      setShareImportStatus("ready");
      window.requestAnimationFrame(() => {
        const textarea = shareImportCodeRef.current;
        if (!textarea) return;
        textarea.setSelectionRange(0, 0);
        textarea.scrollTop = 0;
        textarea.scrollLeft = 0;
        textarea.blur();
      });
    } catch (error) {
      setShareImportStatus("error");
      setShareImportError(error instanceof Error ? error.message : "分享码无法解析，请检查后重试。");
    }
  };

  const deleteKnowledgeLibrary = (libraryId: string) => {
    if (knowledgeLibraries.length <= 1) {
      const snapshot: KnowledgeLibrarySnapshot = { conversations: [], knowledgeNodes: [], importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments: {}, sourceDocuments: [], knowledgeQaMessages: initialKnowledgeQaMessages, knowledgeRevision: 0, digestAudits: [] };
      commitWorkbench("删除最后一个知识库", (data) => ({ ...data, ...snapshot, knowledgeLibraries: [], activeKnowledgeLibraryId: undefined }));
      resetLibrarySession(snapshot);
      setPendingLibraryDeleteId(null);
      setRenamingLibraryId(null);
      setLibraryManagerMode("list");
      setOverlay("libraries");
      notify("知识图谱已删除");
      return;
    }
    const remaining = knowledgeLibraries.filter((library) => library.id !== libraryId);
    const deletingActive = libraryId === activeKnowledgeLibraryId;
    const nextActive = deletingActive ? remaining[0] : activeKnowledgeLibrary;
    commitWorkbench("删除知识库", (data) => {
      const libraries = listWorkbenchLibraries(data)
        .map((library) => library.id === (data.activeKnowledgeLibraryId ?? activeKnowledgeLibraryId) ? { ...library, snapshot: snapshotWorkbenchLibrary(data) } : library)
        .filter((library) => library.id !== libraryId);
      if (!deletingActive) return { ...data, knowledgeLibraries: libraries };
      const next = libraries[0];
      return {
        ...data,
        ...next.snapshot,
        knowledgeQaMessages: next.snapshot.knowledgeQaMessages ?? initialKnowledgeQaMessages,
        knowledgeLibraries: libraries,
        activeKnowledgeLibraryId: next.id,
      };
    });
    if (deletingActive && nextActive) resetLibrarySession(nextActive.snapshot);
    setPendingLibraryDeleteId(null);
    notify("知识库已删除");
  };

  const updateDraft = (value: string) => {
    setDraft(value);
    if (active?.id) writeConversationDraft(storageKeys.drafts, active.id, value);
  };

  const uploadConversationDocuments = async (files: FileList | null) => {
    if (!active || !files?.length) return;
    const availableSlots = Math.max(0, 6 - activeSourceDocuments.length);
    if (!availableSlots) {
      notify("每个对话最多挂载 6 份文档");
      return;
    }
    const selected = Array.from(files).slice(0, availableSlots);
    const uploaded: SourceDocument[] = [];
    const errors: string[] = [];
    const conversationId = active.id;
    const persistDocumentImageCandidates = async ({ documentId, file, candidates, fileIndex, fileTotal }: { documentId: string; file: File; candidates: { blob: Blob; locatorLabel: string; altText: string }[]; fileIndex: number; fileTotal: number }) => {
      const [{ prepareKnowledgeImage }, { classifyDocumentImage }] = await Promise.all([
        import("./lib/image-preprocessing"),
        import("./lib/document-image-policy"),
      ]);
      const embeddedImages: SourceDocumentImage[] = [];
      let skipped = 0;
      for (const [imageIndex, image] of candidates.entries()) {
        try {
          setDocumentUploadProgress({ current: fileIndex + 1, total: fileTotal, name: file.name, detail: `正在处理文档图片 ${imageIndex + 1}/${candidates.length}` });
          const prepared = await prepareKnowledgeImage(image.blob);
          const disposition = classifyDocumentImage({ width: prepared.width, height: prepared.height, byteSize: prepared.blob.size });
          if (!disposition.keep) {
            skipped += 1;
            continue;
          }
          const extension = prepared.mimeType === "image/jpeg" ? "jpg" : prepared.mimeType.split("/")[1];
          const saved = await saveMediaAsset({
            accountId: localAccount.id,
            libraryId: activeKnowledgeLibraryId || "legacy-library",
            originalName: `${file.name.replace(/\.[^.]+$/u, "").slice(0, 120)}-${imageIndex + 1}.${extension}`,
            blob: prepared.blob,
            thumbnail: prepared.thumbnail,
            width: prepared.width,
            height: prepared.height,
            sourceType: "document",
            sourceId: documentId,
          });
          embeddedImages.push({
            assetId: saved.asset.id,
            locatorLabel: image.locatorLabel.slice(0, 80),
            altText: image.altText.slice(0, 240),
            width: prepared.width,
            height: prepared.height,
            byteSize: prepared.blob.size,
            status: "pending-review",
          });
        } catch {
          skipped += 1;
        }
      }
      return { embeddedImages, skipped };
    };
    try {
      for (const [index, file] of selected.entries()) {
        setDocumentUploadProgress({ current: index + 1, total: selected.length, name: file.name });
        const formData = new FormData();
        formData.append("file", file);
        try {
          const response = await fetch("/api/documents/parse", { method: "POST", body: formData });
          const result = await response.json().catch(() => ({})) as Omit<Partial<SourceDocument>, "embeddedImages"> & { embeddedImages?: ParsedEmbeddedDocumentImage[]; error?: string; code?: string };
          if (!response.ok || typeof result.content !== "string" || typeof result.mimeType !== "string") {
            if (result.code === "DOCUMENT_OCR_REQUIRED" && (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"))) {
              try {
                const { recognizeScannedPdf } = await import("./lib/browser-document-ocr");
                const ocr = await recognizeScannedPdf(file, (progress) => {
                  const percent = Math.max(0, Math.min(100, Math.round(progress.progress * 100)));
                  const detail = progress.phase === "loading"
                    ? `正在加载轻量 OCR${percent ? ` ${percent}%` : ""}`
                    : progress.phase === "rendering"
                      ? `正在准备第 ${progress.page}/${progress.total} 页`
                      : `正在识别第 ${progress.page}/${progress.total} 页 · ${percent}%`;
                  setDocumentUploadProgress({ current: index + 1, total: selected.length, name: file.name, detail, progress: percent });
                });
                const documentId = `source-${crypto.randomUUID()}`;
                const imageResult = await persistDocumentImageCandidates({
                  documentId,
                  file,
                  candidates: ocr.pageImages,
                  fileIndex: index,
                  fileTotal: selected.length,
                });
                uploaded.push({
                  id: documentId,
                  name: file.name.slice(0, 180),
                  mimeType: "application/pdf",
                  size: file.size,
                  content: ocr.content,
                  uploadedAt: new Date().toISOString(),
                  truncated: ocr.truncated,
                  kind: "pdf",
                  pageCount: ocr.pageCount,
                  warnings: [...ocr.warnings, ...(imageResult.skipped ? [`${imageResult.skipped} 张无法解码的扫描页未进入归档候选。`] : [])],
                  ocr: true,
                  ocrPageCount: ocr.ocrPageCount,
                  embeddedImages: imageResult.embeddedImages,
                  skippedEmbeddedImageCount: imageResult.skipped,
                  retainedInLibrary: true,
                });
              } catch (ocrError) {
                const rawMessage = ocrError instanceof Error ? ocrError.message : "";
                const message = /fetch|network|worker|load/i.test(rawMessage)
                  ? "首次使用需要下载轻量 OCR 组件，请检查网络后重试；原文件未加入上下文。"
                  : rawMessage || "快速 OCR 失败，请上传更清晰或带文字层的 PDF。";
                errors.push(`${file.name}：${message}`);
              }
              continue;
            }
            errors.push(`${file.name}：${result.error || "解析失败"}`);
            continue;
          }
          const documentId = `source-${crypto.randomUUID()}`;
          let locallySkippedImages = 0;
          const extractionWarnings: string[] = [];
          const documentImageCandidates: { blob: Blob; locatorLabel: string; altText: string }[] = [];
          for (const image of (result.embeddedImages ?? []).slice(0, 6)) {
            try {
              documentImageCandidates.push({ blob: parsedDocumentImageBlob(image), locatorLabel: image.locatorLabel, altText: image.altText?.trim() || `${file.name} · ${image.locatorLabel}` });
            } catch {
              locallySkippedImages += 1;
            }
          }
          if (result.kind === "pdf" && documentImageCandidates.length < 4) {
            try {
              const { extractPdfPageImageCandidates } = await import("./lib/browser-pdf-image-candidates");
              const pdfCandidates = await extractPdfPageImageCandidates(file, (progress) => {
                setDocumentUploadProgress({ current: index + 1, total: selected.length, name: file.name, detail: `正在扫描 PDF 图片页 ${progress.page}/${progress.total}` });
              });
              documentImageCandidates.push(...pdfCandidates.slice(0, 4 - documentImageCandidates.length).map((candidate) => ({ blob: candidate.blob, locatorLabel: candidate.locatorLabel, altText: candidate.altText })));
            } catch {
              extractionWarnings.push("PDF 图片页提取未完成，正文仍已正常加入对话上下文。");
            }
          }
          const imageResult = await persistDocumentImageCandidates({ documentId, file, candidates: documentImageCandidates, fileIndex: index, fileTotal: selected.length });
          locallySkippedImages += imageResult.skipped;
          uploaded.push({
            id: documentId,
            name: file.name.slice(0, 180),
            mimeType: result.mimeType,
            size: file.size,
            content: result.content,
            uploadedAt: new Date().toISOString(),
            ...parsedSourceMetadata(result),
            truncated: result.truncated,
            kind: result.kind,
            pageCount: result.pageCount,
            paragraphCount: result.paragraphCount,
            warnings: [...(result.warnings ?? []), ...extractionWarnings, ...(locallySkippedImages ? [`${locallySkippedImages} 张小图标或无法解码的图片未进入归档候选。`] : [])],
            ocr: result.ocr,
            ocrPageCount: result.ocrPageCount,
            embeddedImages: imageResult.embeddedImages,
            skippedEmbeddedImageCount: (result.skippedEmbeddedImageCount ?? 0) + locallySkippedImages,
            retainedInLibrary: true,
          });
        } catch {
          errors.push(`${file.name}：网络中断，未能完成解析`);
        }
      }
    } finally {
      setDocumentUploadProgress(null);
    }
    if (uploaded.length) {
      commitWorkbench("上传对话文档", (data) => ({
        ...data,
        sourceDocuments: [...(data.sourceDocuments ?? []), ...uploaded],
        conversations: data.conversations.map((conversation) => conversation.id === conversationId
          ? { ...conversation, documentIds: Array.from(new Set([...(conversation.documentIds ?? []), ...uploaded.map((document) => document.id)])) }
          : conversation),
      }));
      notify(`已将 ${uploaded.length} 份文档加入当前对话上下文`);
    }
    if (errors.length) notify(errors.length === 1 ? errors[0] : `${errors.length} 份文档未加入：${errors[0]}`);
  };

  const detachConversationDocument = (documentId: string) => {
    if (!active) return;
    const conversationId = active.id;
    const targetDocument = sourceDocuments.find((document) => document.id === documentId);
    const retainedByAnotherConversation = conversations.some((conversation) => conversation.id !== conversationId && conversation.documentIds?.includes(documentId));
    const retainedByKnowledge = Object.values(knowledgeDocuments).some((document) => document.sourceDocumentIds?.includes(documentId));
    const knowledgeAssetIds = new Set(Object.values(knowledgeDocuments).flatMap((document) => document.mediaRefs?.map((reference) => reference.assetId) ?? []));
    commitWorkbench("移除对话文档", (data) => {
      const conversations = data.conversations.map((conversation) => conversation.id === conversationId
        ? { ...conversation, documentIds: (conversation.documentIds ?? []).filter((id) => id !== documentId) }
        : conversation);
      const stillUsedByConversation = conversations.some((conversation) => conversation.documentIds?.includes(documentId));
      const stillUsedByKnowledge = Object.values(data.knowledgeDocuments).some((document) => document.sourceDocumentIds?.includes(documentId));
      return {
        ...data,
        conversations,
        sourceDocuments: stillUsedByConversation || stillUsedByKnowledge || targetDocument?.retainedInLibrary ? data.sourceDocuments : (data.sourceDocuments ?? []).filter((document) => document.id !== documentId),
      };
    });
    if (!retainedByAnotherConversation && !retainedByKnowledge && !targetDocument?.retainedInLibrary && targetDocument?.embeddedImages?.length) {
      void Promise.all(targetDocument.embeddedImages
        .filter((image) => !knowledgeAssetIds.has(image.assetId))
        .map((image) => setMediaAssetOrphaned(localAccount.id, activeKnowledgeLibraryId || "legacy-library", image.assetId, true).catch(() => false)));
    }
    notify(targetDocument?.retainedInLibrary ? "已移出当前对话，来源仍保留在知识库" : "文档已移出当前对话上下文");
  };

  const removeKnowledgeSourceFromLibrary = () => {
    const source = pendingSourceRemoval;
    if (!source) return;
    const sourceAssetIds = new Set(source.embeddedImages?.map((image) => image.assetId) ?? []);
    const retainedKnowledgeAssetIds = new Set(Object.values(knowledgeDocuments).flatMap((card) => card.mediaRefs?.map((reference) => reference.assetId) ?? []));
    commitWorkbench("从知识库移除来源", (data) => ({
      ...data,
      conversations: data.conversations.map((conversation) => ({
        ...conversation,
        documentIds: conversation.documentIds?.filter((documentId) => documentId !== source.id),
      })),
      sourceDocuments: (data.sourceDocuments ?? []).filter((document) => document.id !== source.id),
      knowledgeDocuments: Object.fromEntries(Object.entries(data.knowledgeDocuments).map(([nodeId, rawCard]) => {
        const card = migrateKnowledgeCardToV2(rawCard);
        const linked = card.sourceDocumentIds?.includes(source.id)
          || card.sourceRefs?.some((reference) => reference.sourceType === "document" && reference.sourceId === source.id)
          || card.mediaRefs?.some((reference) => sourceAssetIds.has(reference.assetId));
        if (!linked) return [nodeId, rawCard];
        return [nodeId, {
          ...card,
          sourceDocumentIds: card.sourceDocumentIds?.filter((documentId) => documentId !== source.id),
          sourceRefs: card.sourceRefs?.filter((reference) => !(reference.sourceType === "document" && reference.sourceId === source.id)),
          mediaRefs: card.mediaRefs?.map((reference) => sourceAssetIds.has(reference.assetId) ? { ...reference, sourceRefId: undefined } : reference),
          blocks: card.blocks?.map((block) => block.type === "image" && sourceAssetIds.has(block.assetId) ? { ...block, sourceRefId: undefined } : block),
          updatedAt: new Date().toISOString(),
        }];
      })),
      knowledgeRevision: (data.knowledgeRevision ?? 0) + 1,
    }));
    void Promise.all([...sourceAssetIds]
      .filter((assetId) => !retainedKnowledgeAssetIds.has(assetId))
      .map((assetId) => setMediaAssetOrphaned(localAccount.id, activeKnowledgeLibraryId || "legacy-library", assetId, true).catch(() => false)));
    setSourceDetailId(null);
    setPendingSourceRemovalId(null);
    notify("来源已从当前知识库移除；已写入知识卡片的内容与图片保持不变");
  };

  const runMediaRetentionMaintenance = async () => {
    if (!activeKnowledgeLibraryId || mediaCleanupRunning) return;
    setMediaCleanupRunning(true);
    try {
      const result = await deleteOrphanedMediaAssets(localAccount.id, activeKnowledgeLibraryId, referencedMediaAssetIds);
      const summary = await readMediaStorageSummary(localAccount.id, activeKnowledgeLibraryId, referencedMediaAssetIds);
      setMediaStorageSummary(summary);
      setMediaCleanupConfirmOpen(false);
      notify(result.deleted
        ? `已清理 ${result.deleted} 张超过 30 天且无引用的图片`
        : result.marked
          ? `已将 ${result.marked} 张无引用图片纳入 30 天保护期`
          : "图片存储状态正常，无需清理");
    } catch {
      setMediaStorageSummary((current) => ({ ...current, status: "error", message: "媒体检查失败，没有删除任何图片。" }));
      notify("媒体检查失败，没有删除任何图片");
    } finally {
      setMediaCleanupRunning(false);
    }
  };

  const activateConversation = (id: string) => {
    // A user action wins over the deferred session-restoration frame. Without
    // this guard, a fast click on “新建” can be reverted to the seeded chat.
    sessionHydrationRef.current = true;
    setActiveId(id);
    setDraft(readConversationDraft(storageKeys.drafts, id));
    try { window.localStorage.setItem(storageKeys.activeConversation, id); } catch { /* Browsing can continue without storage. */ }
  };

  const updateActive = (updater: (conversation: Conversation) => Conversation, label = "更新对话") => {
    if (!active) return;
    commitWorkbench(label, (data) => ({ ...data, conversations: data.conversations.map((conversation) => conversation.id === active.id ? updater(conversation) : conversation) }));
  };

  const createConversation = () => {
    if (!knowledgeLibraries.length) {
      openLibraryCreation("conversation");
      notify("先创建知识库，再开始学习对话");
      return;
    }
    const id = `conversation-${Date.now()}`;
    const next: Conversation = { id, title: "未命名学习会话", titleMode: "auto", updatedAt: "刚刚", tags: [], messages: [], providerId: workbenchData.chatDefaults?.providerId ?? DEFAULT_CHAT_PROVIDER, modelId: workbenchData.chatDefaults?.modelId ?? DEFAULT_CHAT_MODEL };
    commitWorkbench("新建对话", (data) => ({ ...data, conversations: [next, ...data.conversations] }));
    activateConversation(id);
    setConversationQuery("");
    setKnowledgeQaOpen(false);
    notify("已新建学习会话");
  };

  const selectConversation = (id: string) => {
    chatAbortControllerRef.current?.abort();
    setChatStatus("idle");
    setChatError(null);
    activateConversation(id);
    setConversationMenuOpen(false);
    setTagPickerOpen(false);
    setKnowledgeQaOpen(false);
  };

  const updateConversationMessage = (conversationId: string, messageId: number, updater: (message: Message) => Message) => {
    updateWorkbench((data) => ({
      ...data,
      conversations: data.conversations.map((conversation) => conversation.id === conversationId ? {
        ...conversation,
        messages: conversation.messages.map((message) => message.id === messageId ? updater(message) : message),
      } : conversation),
    }));
  };

  const completeFirstAssistantResponse = async (conversationId: string, messageId: number, answer: string, reasoning: string, providerId: ChatProviderId, modelId: string, durationMs: number) => {
    const { summarizeConversationTitle } = await import("./lib/conversation-title");
    updateWorkbench((data) => ({
      ...data,
      conversations: data.conversations.map((conversation) => {
        if (conversation.id !== conversationId) return conversation;
        const firstUserMessage = conversation.messages.find((message) => message.role === "user")?.text ?? "";
        const completedAssistantMessages = conversation.messages.filter((message) => message.role === "ai" && message.id !== messageId && message.text.trim() && message.status !== "error");
        const canGenerateTitle = completedAssistantMessages.length === 0
          && conversation.titleMode !== "manual"
          && (conversation.titleMode === "auto" || conversation.title === "未命名学习会话");
        return {
          ...conversation,
          title: canGenerateTitle ? summarizeConversationTitle(firstUserMessage, answer) : conversation.title,
          titleMode: canGenerateTitle ? "auto" : conversation.titleMode,
          messages: conversation.messages.map((message) => message.id === messageId ? { ...message, text: answer, reasoning, status: undefined, providerId, modelId, durationMs, errorCode: undefined } : message),
        };
      }),
    }));
  };

  const requestAssistantResponse = async (conversationId: string, requestMessages: Message[], assistantMessageId: number, providerId: ChatProviderId, modelId: string, contextDocuments: SourceDocument[] = [], continuation?: { answer: string; reasoning: string }) => {
    chatAbortControllerRef.current?.abort();
    const controller = new AbortController();
    const startedAt = performance.now();
    let requestFailure: ChatErrorInfo | null = null;
    let networkInterrupted = false;
    const handleOffline = () => {
      networkInterrupted = true;
      controller.abort(new DOMException("Browser went offline", "NetworkError"));
    };
    window.addEventListener("offline", handleOffline, { once: true });
    chatAbortControllerRef.current = controller;
    setChatError(null);
    setChatStatus("submitting");
    updateConversationMessage(conversationId, assistantMessageId, (message) => ({ ...message, status: "streaming", errorCode: undefined }));

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-zhijing-client-id": getChatClientId(storageKeys.chatClientId) },
        body: JSON.stringify({
          messages: requestMessages.map((message) => ({ role: message.role === "ai" ? "assistant" : "user", content: message.text })),
          documents: contextDocuments.map((document) => ({ id: document.id, name: document.name, content: document.content })),
          providerId,
          modelId,
          apiKey: credentialModeForProvider(providerId) === "personal" ? userProviderConfigs[providerId]?.apiKey || undefined : undefined,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string; code?: string; retryable?: boolean; requestId?: string } | null;
        requestFailure = {
          message: clientErrorMessage(payload?.code, payload?.error || `模型服务暂时不可用（${response.status}）`),
          code: payload?.code || `HTTP_${response.status}`,
          retryable: payload?.retryable ?? response.status >= 500,
          requestId: payload?.requestId || response.headers.get("x-request-id") || undefined,
        };
        throw new Error(requestFailure.message);
      }
      if (!response.body) throw new Error("模型没有返回可读取的内容");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const initialAnswer = continuation?.answer ?? "";
      const initialReasoning = continuation?.reasoning ?? "";
      let generatedAnswer = "";
      let generatedReasoning = "";
      let answer = initialAnswer;
      let reasoning = initialReasoning;
      let eventBuffer = "";
      setChatStatus("streaming");

      const consumeEvent = (line: string) => {
        if (!line.trim()) return;
        let event: { type?: string; text?: string; code?: string; retryable?: boolean };
        try {
          event = JSON.parse(line) as { type?: string; text?: string; code?: string; retryable?: boolean };
        } catch {
          return;
        }
        if (event.type === "error") {
          const code = event.code || "UPSTREAM_STREAM_ERROR";
          requestFailure = { message: clientErrorMessage(code, event.text || "模型输出中断，请重试。"), code, retryable: event.retryable ?? true, requestId: response.headers.get("x-request-id") || undefined };
          throw new Error(requestFailure.message);
        }
        if (event.type === "reasoning" && event.text) {
          generatedReasoning += event.text;
          reasoning = mergeInterruptedChatContinuation(initialReasoning, generatedReasoning);
        }
        if (event.type === "content" && event.text) {
          generatedAnswer += event.text;
          answer = mergeInterruptedChatContinuation(initialAnswer, generatedAnswer);
        }
        if (event.type === "reasoning" || event.type === "content") {
          const nextAnswer = answer;
          const nextReasoning = reasoning;
          updateConversationMessage(conversationId, assistantMessageId, (message) => ({ ...message, text: nextAnswer, reasoning: nextReasoning, status: "streaming" }));
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        eventBuffer += decoder.decode(value, { stream: true });
        const lines = eventBuffer.split(/\r?\n/);
        eventBuffer = lines.pop() ?? "";
        for (const line of lines) consumeEvent(line);
      }

      eventBuffer += decoder.decode();
      if (eventBuffer.trim()) consumeEvent(eventBuffer);
      if (!answer.trim()) throw new Error("模型返回了空回答，请重新生成");
      await completeFirstAssistantResponse(conversationId, assistantMessageId, answer, reasoning, providerId, modelId, Math.round(performance.now() - startedAt));
      setChatStatus("idle");
    } catch (error) {
      if (controller.signal.aborted && !networkInterrupted) {
        updateConversationMessage(conversationId, assistantMessageId, (message) => ({ ...message, text: message.text || "回答已停止。", status: "stopped" }));
        setChatStatus("idle");
        return;
      }
      const fallbackCode = networkInterrupted ? "CLIENT_NETWORK_INTERRUPTED" : error instanceof TypeError ? "CLIENT_NETWORK_ERROR" : "CLIENT_STREAM_ERROR";
      const fallbackMessage = networkInterrupted ? "网络连接已中断，已保留当前生成内容。" : error instanceof TypeError ? "无法连接本地对话服务，请确认网站仍在运行后重试。" : error instanceof Error ? error.message : "连接模型时发生未知错误";
      const failure = requestFailure ?? { message: clientErrorMessage(fallbackCode, fallbackMessage), code: fallbackCode, retryable: true };
      updateConversationMessage(conversationId, assistantMessageId, (current) => ({ ...current, text: current.text || failedChatResponsePlaceholder, status: "error", providerId, modelId, durationMs: Math.round(performance.now() - startedAt), errorCode: failure.code }));
      setChatError(failure);
      setChatStatus("error");
    } finally {
      window.removeEventListener("offline", handleOffline);
      if (chatAbortControllerRef.current === controller) chatAbortControllerRef.current = null;
    }
  };

  const sendMessage = () => {
    const value = draft.trim();
    if (!value || !active || chatStatus === "submitting" || chatStatus === "streaming") return;
    const nextId = active.messages.reduce((largest, message) => Math.max(largest, message.id), 0) + 1;
    const userMessage: Message = { id: nextId, role: "user", text: value, time: "现在" };
    const assistantMessage: Message = { id: nextId + 1, role: "ai", text: "", time: "现在", status: "streaming", providerId: activeProviderId, modelId: activeModelId };
    const requestMessages = [...active.messages.filter((message) => message.status !== "error"), userMessage];
    const conversationId = active.id;
    updateActive((conversation) => ({
      ...conversation,
      updatedAt: "刚刚",
      messages: [...conversation.messages, userMessage, assistantMessage],
    }), "发送消息");
    updateDraft("");
    void requestAssistantResponse(conversationId, requestMessages, assistantMessage.id, activeProviderId, activeModelId, activeSourceDocuments);
  };

  const stopGenerating = () => {
    chatAbortControllerRef.current?.abort();
  };

  const regenerateLastResponse = () => {
    if (!active || chatStatus === "submitting" || chatStatus === "streaming") return;
    const assistantIndex = active.messages.findLastIndex((message) => message.role === "ai");
    if (assistantIndex < 0) return;
    const previousMessages = active.messages.slice(0, assistantIndex);
    if (!previousMessages.some((message) => message.role === "user")) return;
    const assistantId = active.messages[assistantIndex].id;
    commitWorkbench("重新生成回答", (data) => ({
      ...data,
      conversations: data.conversations.map((conversation) => conversation.id === active.id ? {
        ...conversation,
        updatedAt: "刚刚",
        messages: [...previousMessages, { id: assistantId, role: "ai", text: "", time: "现在", status: "streaming", providerId: activeProviderId, modelId: activeModelId }],
      } : conversation),
    }));
    void requestAssistantResponse(active.id, previousMessages, assistantId, activeProviderId, activeModelId, activeSourceDocuments);
  };

  const continueInterruptedResponse = () => {
    if (!active || chatStatus === "submitting" || chatStatus === "streaming") return;
    const assistantIndex = active.messages.findLastIndex((message) => message.role === "ai");
    if (assistantIndex < 0) return;
    const assistant = active.messages[assistantIndex];
    if (!canContinueChatMessage(assistant)) return;
    const continuationPrompt: Message = {
      id: assistant.id + 0.5,
      role: "user",
      text: "上一条回答因连接中断未完成。请从停止的位置直接继续，只补充缺失的后半部分，不要重复已有内容，也不要重新写开头。",
      time: "现在",
    };
    const requestMessages = [...active.messages.slice(0, assistantIndex + 1), continuationPrompt];
    void requestAssistantResponse(active.id, requestMessages, assistant.id, assistant.providerId ?? activeProviderId, assistant.modelId ?? activeModelId, activeSourceDocuments, { answer: assistant.text, reasoning: assistant.reasoning ?? "" });
  };

  const sendKnowledgeQuestion = async (suggestedQuestion?: string) => {
    const value = (suggestedQuestion ?? knowledgeQaDraft).trim();
    if (!value || knowledgeQaStatus === "loading") return;
    const { retrieveKnowledgeContext } = await import("./lib/knowledge-qa");
    const nextId = knowledgeQaMessages.reduce((largest, message) => Math.max(largest, message.id), 0) + 1;
    const assistantId = nextId + 1;
    const retrieved = retrieveKnowledgeContext(value, knowledgeNodes, knowledgeDocuments, conversations, sourceDocuments, 6);
    const sourceIds = Array.from(new Set(retrieved.map((source) => source.nodeId)));
    const emptyAnswer = "当前知识库没有检索到足以回答该问题的内容。请先补充相关知识卡片，或将包含该知识的对话归档后再试。";
    commitWorkbench("知识库问答", (data) => ({
      ...data,
      knowledgeQaMessages: [...(data.knowledgeQaMessages ?? initialKnowledgeQaMessages),
        { id: nextId, role: "user", text: value },
        { id: assistantId, role: "ai", text: retrieved.length ? "正在检索当前知识库并组织回答…" : emptyAnswer, sources: sourceIds, sourceDetails: retrieved.map(({ id, nodeId, title, kind, documentId, locatorLabel, excerpt, assetId }) => ({ id, nodeId, title, kind, documentId, locatorLabel, excerpt, assetId })), status: retrieved.length ? "loading" : undefined },
      ],
    }));
    setKnowledgeQaDraft("");
    if (!retrieved.length) {
      notify("当前知识库没有匹配内容");
      return;
    }
    if (!graphModelConfiguration) {
      updateWorkbench((data) => ({ ...data, knowledgeQaMessages: (data.knowledgeQaMessages ?? []).map((message) => message.id === assistantId ? { ...message, text: "当前没有可用的 AI 服务。请先到设置中启用管理员配置或个人 API Key。", status: "error" } : message) }));
      notify("请先配置可用的 AI 服务");
      return;
    }

    setKnowledgeQaStatus("loading");
    try {
      const response = await fetch("/api/knowledge-qa", {
        method: "POST",
        headers: { "content-type": "application/json", "x-zhijing-client-id": getChatClientId(storageKeys.chatClientId) },
        body: JSON.stringify({
          question: value,
          sources: retrieved,
          providerId: graphModelConfiguration.providerId,
          modelId: graphModelConfiguration.modelId,
          apiKey: graphModelConfiguration.apiKey,
        }),
      });
      const payload = await response.json() as { answer?: unknown; grounding?: KnowledgeQaMessage["grounding"]; error?: unknown; code?: unknown };
      if (!response.ok || typeof payload.answer !== "string") {
        const fallback = typeof payload.error === "string" ? payload.error : "知识库回答失败，请稍后重试。";
        throw Object.assign(new Error(clientErrorMessage(typeof payload.code === "string" ? payload.code : undefined, fallback)), { code: payload.code });
      }
      updateWorkbench((data) => ({ ...data, knowledgeQaMessages: (data.knowledgeQaMessages ?? []).map((message) => message.id === assistantId ? { ...message, text: payload.answer as string, grounding: payload.grounding, status: undefined } : message) }));
      notify(`已引用 ${retrieved.length} 条知识来源`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "知识库回答失败，请稍后重试。";
      updateWorkbench((data) => ({ ...data, knowledgeQaMessages: (data.knowledgeQaMessages ?? []).map((item) => item.id === assistantId ? { ...item, text: message, status: "error" } : item) }));
      notify(message);
    } finally {
      setKnowledgeQaStatus("idle");
    }
  };

  const startDigestSelection = () => {
    setDigestSelecting(true);
    setSelectedConversationIds([]);
    notify("请选择要审核的历史对话");
  };

  const toggleDigestConversation = (id: string) => {
    setSelectedConversationIds((ids) => ids.includes(id) ? ids.filter((conversationId) => conversationId !== id) : [...ids, id]);
  };

  const persistDigestJob = (job: DigestJobRecord) => {
    updateWorkbench((data) => ({ ...data, digestJobs: [job, ...(data.digestJobs ?? []).filter((item) => item.id !== job.id)].slice(0, 12) }));
  };

  const updateDigestJob = (jobId: string, patch: Partial<DigestJobRecord>) => {
    if (!jobId) return;
    updateWorkbench((data) => {
      const jobs = data.digestJobs ?? [];
      if (!jobs.some((job) => job.id === jobId)) return data;
      return { ...data, digestJobs: jobs.map((job) => job.id === jobId ? { ...job, ...patch, id: job.id, updatedAt: patch.updatedAt ?? new Date().toISOString() } : job) };
    });
  };

  const updateDigestDecision = (candidateId: string, decision: DigestDecision) => {
    const next = { ...decisions, [candidateId]: decision };
    setDecisions(next);
    updateDigestJob(digestJobId, { decisions: next });
  };

  const toggleDigestCandidateSelection = (candidateId: string) => {
    setSelectedDigestCandidateIds((ids) => ids.includes(candidateId) ? ids.filter((id) => id !== candidateId) : [...ids, candidateId]);
  };

  const applyBatchDigestDecision = (decision: Extract<DigestDecision, "accept" | "reject">) => {
    if (!selectedDigestCandidateIds.length) return;
    const next = { ...decisions };
    selectedDigestCandidateIds.forEach((candidateId) => { next[candidateId] = decision; });
    setDecisions(next);
    updateDigestJob(digestJobId, { decisions: next });
    notify(`已${decision === "accept" ? "采纳" : "否决"} ${selectedDigestCandidateIds.length} 个审核项`);
    setSelectedDigestCandidateIds([]);
  };

  const toggleSelectAllFilteredDigestCandidates = () => {
    const filteredIds = new Set(filteredDigestCandidates.map((candidate) => candidate.id));
    setSelectedDigestCandidateIds((ids) => allFilteredDigestCandidatesSelected
      ? ids.filter((id) => !filteredIds.has(id))
      : Array.from(new Set([...ids, ...filteredIds])));
  };

  const acceptAllDigestCandidates = () => {
    const next = Object.fromEntries(digestCandidates.map((candidate) => [candidate.id, "accept" as const]));
    setDecisions(next);
    setSelectedDigestCandidateIds([]);
    updateDigestJob(digestJobId, { decisions: next });
    notify(`已将 ${digestCandidates.length} 个审核项全部加入本次写入清单`);
  };

  const completeDigestEdit = (candidateId: string, nodeTitle: string, summary: string) => {
    const nextDrafts = { ...digestDrafts, [candidateId]: summary.trim() };
    const nextTitleDrafts = { ...digestTitleDrafts, [candidateId]: nodeTitle.trim() };
    const nextDecisions = { ...decisions, [candidateId]: "edit" as const };
    setDigestDrafts(nextDrafts);
    setDigestTitleDrafts(nextTitleDrafts);
    setDecisions(nextDecisions);
    updateDigestJob(digestJobId, { drafts: nextDrafts, titleDrafts: nextTitleDrafts, decisions: nextDecisions });
  };

  const cancelDigestExtraction = () => {
    const controller = digestAbortControllerRef.current;
    digestAbortControllerRef.current = null;
    controller?.abort();
    const message = "已停止本次提炼。图谱没有被修改；你可以调整来源后重新开始。";
    setDigestPreviewStatus("error");
    setDigestPreviewError(message);
    updateDigestJob(digestJobId, { status: "cancelled", error: message });
  };

  const chooseDigestModel = (providerId: ChatProviderId, modelId: string) => {
    const option = digestModelOptions.find((model) => model.providerId === providerId && model.modelId === modelId);
    if (!option) return;
    setDigestModelPreference({ providerId, modelId });
    setDigestModelPickerOpen(false);
    notify(`消化模型已切换为 ${option.providerName} · ${option.modelName}`);
  };

  const stopAndSwitchDigestModel = () => {
    if (digestPreviewStatus === "extracting") return;
    setOverlay(null);
    setDigestSelecting(true);
    setDigestModelPickerOpen(true);
  };

  const closeDigestPanel = () => {
    if (digestPreviewStatus === "extracting") {
      cancelDigestExtraction();
      return;
    }
    if (digestPreviewStatus === "ready") {
      const completedDecisions = Object.fromEntries(digestCandidates.map((candidate) => [candidate.id, decisions[candidate.id] ?? "reject"]));
      setDecisions(completedDecisions);
      updateDigestJob(digestJobId, { decisions: completedDecisions });
      if (acceptedCount > 0) {
        setDigestCommitFromCancel(true);
        setDigestDestructiveConfirmed(false);
        setDigestCommitConfirmOpen(true);
        return;
      }
      updateDigestJob(digestJobId, { status: "discarded", decisions: completedDecisions });
    }
    setOverlay(null);
    setSelectedConversationIds([]);
    setSelectedDigestCandidateIds([]);
    setDigestCandidates([]);
    setDigestOrchestration(null);
    setDigestDrafts({});
    setDigestTitleDrafts({});
    setDecisions({});
    setDigestJobId("");
    setDigestPreviewStatus("idle");
  };

  const startDigestReview = async () => {
    if (!selectedConversationIds.length) return;
    if (!digestModelConfiguration) {
      setDigestSelecting(false);
      setSettingsTab("model");
      setOverlay("settings");
      notify("请先配置可用的 DeepSeek 或其他模型，再消化对话");
      return;
    }
    digestAbortControllerRef.current?.abort();
    const controller = new AbortController();
    const resumableJob = digestJobs.find((job) => job.id === digestJobId && canResumeDigestJob(job, {
      baseRevision: knowledgeRevision,
      providerId: digestModelConfiguration.providerId,
      modelId: digestModelConfiguration.modelId,
      sourceConversationIds: selectedDigestConversations.map((conversation) => conversation.id),
      sourceDocumentIds: selectedDigestDocuments.map((document) => document.id),
    }));
    const clientJobId = resumableJob?.id ?? `digest-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const initialJob: DigestJobRecord = {
      id: clientJobId,
      libraryId: activeKnowledgeLibraryId,
      createdAt: resumableJob?.createdAt ?? now,
      updatedAt: now,
      status: "extracting",
      sourceConversationIds: selectedDigestConversations.map((conversation) => conversation.id),
      sourceDocumentIds: selectedDigestDocuments.map((document) => document.id),
      baseRevision: knowledgeRevision,
      providerId: digestModelConfiguration.providerId,
      modelId: digestModelConfiguration.modelId,
      candidates: [],
      decisions: {},
      drafts: {},
      titleDrafts: {},
    };
    digestAbortControllerRef.current = controller;
    digestJobHydrationKeyRef.current = `${activeKnowledgeLibraryId}:${clientJobId}`;
    persistDigestJob(initialJob);
    setDigestSelecting(false);
    setDigestModelPickerOpen(false);
    setDigestCommitConfirmOpen(false);
    setDigestCommitFromCancel(false);
    setDigestDestructiveConfirmed(false);
    setDecisions({});
    setDigestDrafts({});
    setDigestTitleDrafts({});
    setSelectedDigestCandidateIds([]);
    setDigestCandidates([]);
    setDigestOrchestration(null);
    digestCommitInFlightRef.current = false;
    setDigestJobId(clientJobId);
    setDigestBaseRevision(knowledgeRevision);
    setDigestPreviewError("");
    setDigestRetryCount(0);
    digestProgressRef.current = 0;
    setDigestDisplayProgress(0);
    setDigestCandidateFilter("all");
    setDigestPreviewStatus("extracting");
    setOverlay("digest");
    try {
      const requestBody = JSON.stringify({
        jobId: clientJobId,
        conversations: selectedDigestConversations.map((conversation) => ({
          id: conversation.id,
          title: conversation.title,
          messages: conversation.messages.map((message) => ({ ...message, role: message.role === "ai" ? "assistant" : "user" })),
        })),
        sourceDocuments: selectedDigestDocuments.map((document) => ({
          id: document.id,
          name: document.name,
          content: document.content,
          uploadedAt: document.uploadedAt,
          sourceKind: document.sourceKind,
          sourceFormat: document.sourceFormat,
          processorVersion: document.processorVersion,
          contentHash: document.contentHash,
          fragments: document.fragments,
        })),
        knowledge: { nodes: knowledgeNodes, documents: knowledgeDocuments },
        baseRevision: knowledgeRevision,
        providerId: digestModelConfiguration.providerId,
        modelId: digestModelConfiguration.modelId,
        apiKey: digestModelConfiguration.apiKey,
      });
      let payload: { jobId?: string; candidates?: DigestCandidate[]; orchestration?: DigestOrchestrationSummary; error?: string; code?: string } | undefined;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        let response: Response;
        try {
          response = await fetch("/api/knowledge-digests/preview", { method: "POST", headers: { "content-type": "application/json" }, signal: controller.signal, body: requestBody });
        } catch (error) {
          if (attempt === 0 && !controller.signal.aborted) {
            setDigestRetryCount(1);
            await new Promise((resolve) => window.setTimeout(resolve, 450));
            continue;
          }
          throw error;
        }
        const rawResponse = await response.text();
        try { payload = JSON.parse(rawResponse) as typeof payload; }
        catch { payload = { error: response.ok ? "服务器返回了无法识别的消化结果。" : "消化服务暂时没有返回有效响应。", code: "INVALID_PREVIEW_RESPONSE" }; }
        if (response.ok && Array.isArray(payload?.candidates)) break;
        if (attempt === 0 && retryableDigestPreviewCodes.has(payload?.code ?? "")) {
          setDigestRetryCount(1);
          await new Promise((resolve) => window.setTimeout(resolve, 450));
          continue;
        }
        throw new Error(clientErrorMessage(payload?.code, payload?.error || "没有生成可审核的知识候选。"));
      }
      if (!Array.isArray(payload?.candidates)) throw new Error(clientErrorMessage(payload?.code, payload?.error || "没有生成可审核的知识候选。"));
      if (digestAbortControllerRef.current !== controller) return;
      const resolvedJobId = payload.jobId ?? clientJobId;
      const drafts = Object.fromEntries(payload.candidates.map((candidate) => [candidate.id, candidate.summary || candidate.reason]));
      const titleDrafts = Object.fromEntries(payload.candidates.flatMap((candidate) => {
        if (candidate.operation === "create_node") return [[candidate.id, candidate.nodeTitle ?? ""]];
        if (candidate.operation === "update_document") return [[candidate.id, knowledgeNodes.find((node) => node.id === candidate.targetNodeId)?.title ?? ""]];
        return [];
      }));
      setDigestJobId(resolvedJobId);
      setDigestCandidates(payload.candidates);
      setDigestOrchestration(payload.orchestration ?? null);
      setDigestDrafts(drafts);
      setDigestTitleDrafts(titleDrafts);
      setSelectedDigestCandidateIds([]);
      setDigestPreviewStatus("ready");
      setDigestPreviewError("");
      updateDigestJob(clientJobId, { id: resolvedJobId, status: "ready", candidates: payload.candidates, drafts, titleDrafts, decisions: {}, orchestration: payload.orchestration, error: undefined });
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "知识抽取失败，请稍后重试。";
      setDigestPreviewStatus("error");
      setDigestPreviewError(message);
      updateDigestJob(clientJobId, { status: "error", error: message });
    } finally {
      if (digestAbortControllerRef.current === controller) digestAbortControllerRef.current = null;
    }
  };

  const cancelDigestSelection = () => {
    setDigestSelecting(false);
    setSelectedConversationIds([]);
  };

  const toggleKnowledge = (id: string) => {
    const branch = [id, ...getDescendants(knowledgeNodes, id)];
    const ancestors = getAncestors(knowledgeNodes, id);
    const allSelected = branch.every((nodeId) => activeTags.includes(nodeId));
    updateActive((conversation) => ({ ...conversation, tags: allSelected ? conversation.tags.filter((tag) => !branch.includes(tag)) : Array.from(new Set([...conversation.tags, ...ancestors, ...branch])) }), allSelected ? "取消知识关联" : "关联知识点");
  };

  const knowledgeState = (id: string) => {
    const branch = [id, ...getDescendants(knowledgeNodes, id)];
    const selected = branch.filter((nodeId) => activeTags.includes(nodeId)).length;
    return selected === branch.length ? "full" : selected > 0 ? "partial" : "empty";
  };

  const removeTag = (id: string) => {
    const branch = [id, ...getDescendants(knowledgeNodes, id)];
    updateActive((conversation) => ({ ...conversation, tags: conversation.tags.filter((tag) => !branch.includes(tag)) }), "移除知识标签");
  };

  const toggleImportantNode = (id: string) => {
    const node = knowledgeNodes.find((item) => item.id === id);
    commitWorkbench(importantNodeIds.includes(id) ? "取消重点" : "标记重点", (data) => ({ ...data, importantNodeIds: data.importantNodeIds.includes(id) ? data.importantNodeIds.filter((nodeId) => nodeId !== id) : [...data.importantNodeIds, id] }));
    notify(importantNodeIds.includes(id) ? `已取消“${node?.title ?? "该知识点"}”的重点标记` : `已将“${node?.title ?? "该知识点"}”标为重点`);
  };

  const toggleNodeCollapsed = (id: string) => {
    updateWorkbench((data) => ({ ...data, collapsedNodeIds: data.collapsedNodeIds.includes(id) ? data.collapsedNodeIds.filter((nodeId) => nodeId !== id) : [...data.collapsedNodeIds, id] }));
    setKnowledgeContextMenu(null);
  };

  const openKnowledgeContextMenu = (event: ReactMouseEvent, nodeId: string) => {
    event.preventDefault();
    setConversationContextMenu(null);
    setKnowledgeContextMenu({ nodeId, x: Math.min(event.clientX, window.innerWidth - 170), y: Math.min(event.clientY, window.innerHeight - 210) });
  };

  const openConversationContextMenu = (event: ReactMouseEvent, conversationId: string) => {
    if (digestSelecting) return;
    event.preventDefault();
    setKnowledgeContextMenu(null);
    setConversationContextMenu({ conversationId, x: Math.min(event.clientX, window.innerWidth - 196), y: Math.min(event.clientY, window.innerHeight - 286) });
  };

  const deleteKnowledgeNode = (id: string) => {
    const node = knowledgeNodes.find((item) => item.id === id);
    if (!node) return false;
    if (!node.primaryParentId && !node.detached) {
      notify("中心知识点不能删除");
      setKnowledgeContextMenu(null);
      return false;
    }
    setPendingNodeDeleteId(id);
    setKnowledgeContextMenu(null);
    return true;
  };

  const confirmDeleteKnowledgeNode = () => {
    if (!pendingDeleteNode) {
      setPendingNodeDeleteId(null);
      return;
    }
    const removedIds = pendingDeleteNodeIds;
    commitWorkbench("删除知识节点", (data) => ({
      ...data,
      knowledgeNodes: arrangeMindMapPositions(data.knowledgeNodes.filter((item) => !removedIds.includes(item.id)).map((item) => ({ ...item, additionalParentIds: item.additionalParentIds.filter((parentId) => !removedIds.includes(parentId)) }))),
      conversations: data.conversations.map((conversation) => ({ ...conversation, tags: conversation.tags.filter((tag) => !removedIds.includes(tag)) })),
      importantNodeIds: data.importantNodeIds.filter((nodeId) => !removedIds.includes(nodeId)),
      collapsedNodeIds: data.collapsedNodeIds.filter((nodeId) => !removedIds.includes(nodeId)),
      knowledgeRevision: (data.knowledgeRevision ?? 0) + 1,
    }));
    cancelInlineNodeEdit();
    setKnowledgeContextMenu(null);
    setPendingNodeDeleteId(null);
    notify(`已删除“${pendingDeleteNode.title}”`);
  };

  const createBlankKnowledgeNode = (position: { x: number; y: number }, parentId?: string) => {
    const id = `node-${Date.now()}`;
    const parent = parentId ? knowledgeNodes.find((node) => node.id === parentId) : undefined;
    const nextNode: KnowledgeNode = { id, title: "未命名知识点", primaryParentId: parent?.id, additionalParentIds: [], depth: parent ? parent.depth + 1 : 0, position, detached: !parent };
    commitWorkbench("新建知识节点", (data) => ({ ...data, knowledgeNodes: parent ? arrangeMindMapPositions([...data.knowledgeNodes, nextNode]) : [...data.knowledgeNodes, nextNode], knowledgeRevision: (data.knowledgeRevision ?? 0) + 1 }));
    notify(parent ? `已在“${parent.title}”下新增知识点` : "已新建空白节点，连接到已有节点后会成为其下级");
    return id;
  };

  const updateKnowledgeNode = (id: string, changes: { title: string; primaryParentId?: string; additionalParentIds: string[] }) => {
    const descendants = getAllDescendants(knowledgeNodes, id);
    const parentIds = [changes.primaryParentId, ...changes.additionalParentIds].filter((parentId): parentId is string => Boolean(parentId));
    if (parentIds.some((parentId) => parentId === id || descendants.includes(parentId))) {
      notify("无法保存：父级关系会形成循环");
      return false;
    }
    const normalizedAdditional = Array.from(new Set(changes.additionalParentIds.filter((parentId) => parentId !== changes.primaryParentId)));
    commitWorkbench("编辑知识节点", (data) => {
      const current = data.knowledgeNodes.find((node) => node.id === id);
      const updated = refreshDepths(data.knowledgeNodes.map((node) => node.id === id ? { ...node, title: changes.title.trim() || node.title, primaryParentId: changes.primaryParentId, additionalParentIds: normalizedAdditional } : node));
      return { ...data, knowledgeNodes: current?.primaryParentId === changes.primaryParentId ? updated : arrangeMindMapPositions(updated), knowledgeRevision: (data.knowledgeRevision ?? 0) + 1 };
    });
    notify("知识节点已更新");
    return true;
  };

  const attachKnowledgeCardImages = async (nodeId: string, files: File[]) => {
    if (!files.length) return { saved: 0, failed: 0 };
    const { prepareKnowledgeImage } = await import("./lib/image-preprocessing");
    const libraryId = activeKnowledgeLibraryId || "legacy-library";
    const stored: { asset: Awaited<ReturnType<typeof saveMediaAsset>>["asset"]; file: File }[] = [];
    let failed = 0;
    for (const file of files) {
      try {
        const prepared = await prepareKnowledgeImage(file);
        const result = await saveMediaAsset({
          accountId: localAccount.id,
          libraryId,
          originalName: file.name,
          blob: prepared.blob,
          thumbnail: prepared.thumbnail,
          width: prepared.width,
          height: prepared.height,
          sourceType: "upload",
        });
        stored.push({ asset: result.asset, file });
      } catch {
        failed += 1;
      }
    }
    if (stored.length) {
      commitWorkbench("添加知识卡片图片", (data) => {
        const current = migrateKnowledgeCardToV2(data.knowledgeDocuments[nodeId] ?? { sections: [], keyPoints: [] });
        const existingAssetIds = new Set((current.mediaRefs ?? []).map((reference) => reference.assetId));
        const additions = stored.filter(({ asset }) => !existingAssetIds.has(asset.id));
        if (!additions.length) return data;
        return {
          ...data,
          knowledgeDocuments: {
            ...data.knowledgeDocuments,
            [nodeId]: {
              ...current,
              mediaRefs: [
                ...(current.mediaRefs ?? []),
                ...additions.map(({ asset, file }) => ({ assetId: asset.id, caption: file.name.replace(/\.[^.]+$/u, ""), altText: file.name, sourceRefId: `image:${asset.id}` })),
              ],
              sourceRefs: [
                ...(current.sourceRefs ?? []),
                ...additions.map(({ asset, file }) => ({ id: `image:${asset.id}`, sourceType: "image" as const, sourceId: asset.id, label: file.name })),
              ],
              blocks: [
                ...(current.blocks ?? []),
                ...additions.map(({ asset, file }) => ({ id: `image-block:${asset.id}`, type: "image" as const, assetId: asset.id, caption: file.name.replace(/\.[^.]+$/u, ""), altText: file.name, sourceRefId: `image:${asset.id}` })),
              ],
              updatedAt: new Date().toISOString(),
            },
          },
          knowledgeRevision: (data.knowledgeRevision ?? 0) + 1,
        };
      });
    }
    return { saved: stored.length, failed };
  };

  const removeKnowledgeCardImage = async (nodeId: string, assetId: string) => {
    const referencedElsewhere = Object.entries(knowledgeDocuments).some(([documentNodeId, document]) => documentNodeId !== nodeId && document.mediaRefs?.some((reference) => reference.assetId === assetId))
      || sourceDocuments.some((document) => document.embeddedImages?.some((image) => image.assetId === assetId));
    commitWorkbench("移除知识卡片图片", (data) => {
      const current = migrateKnowledgeCardToV2(data.knowledgeDocuments[nodeId] ?? { sections: [], keyPoints: [] });
      return {
        ...data,
        knowledgeDocuments: {
          ...data.knowledgeDocuments,
          [nodeId]: {
            ...current,
            mediaRefs: (current.mediaRefs ?? []).filter((reference) => reference.assetId !== assetId),
            sourceRefs: (current.sourceRefs ?? []).filter((reference) => !(reference.sourceType === "image" && reference.sourceId === assetId)),
            blocks: (current.blocks ?? []).filter((block) => !(block.type === "image" && block.assetId === assetId)),
            updatedAt: new Date().toISOString(),
          },
        },
        knowledgeRevision: (data.knowledgeRevision ?? 0) + 1,
      };
    });
    if (!referencedElsewhere) await setMediaAssetOrphaned(localAccount.id, activeKnowledgeLibraryId || "legacy-library", assetId, true).catch(() => false);
  };

  const updateKnowledgeCardImage = (nodeId: string, assetId: string, changes: { caption: string; altText: string }) => {
    commitWorkbench("编辑知识卡片图片说明", (data) => {
      const current = migrateKnowledgeCardToV2(data.knowledgeDocuments[nodeId] ?? { sections: [], keyPoints: [] });
      return {
        ...data,
        knowledgeDocuments: {
          ...data.knowledgeDocuments,
          [nodeId]: {
            ...current,
            mediaRefs: (current.mediaRefs ?? []).map((reference) => reference.assetId === assetId ? { ...reference, ...changes } : reference),
            blocks: (current.blocks ?? []).map((block) => block.type === "image" && block.assetId === assetId ? { ...block, ...changes } : block),
            updatedAt: new Date().toISOString(),
          },
        },
        knowledgeRevision: (data.knowledgeRevision ?? 0) + 1,
      };
    });
  };

  const applyDocumentImageReview = (documentId: string, decisions: DocumentImageReviewDecision[]) => {
    const sourceDocument = sourceDocuments.find((document) => document.id === documentId);
    if (!sourceDocument || !decisions.length) return;
    const decisionMap = new Map(decisions.map((decision) => [decision.assetId, decision]));
    const accepted = decisions.filter((decision) => decision.decision === "attach" && decision.nodeId);
    const rejectedCount = decisions.filter((decision) => decision.decision === "reject").length;
    const updatedAt = new Date().toISOString();

    commitWorkbench("审核文档图片", (data) => {
      const nextDocuments = { ...data.knowledgeDocuments };
      for (const decision of accepted) {
        const image = sourceDocument.embeddedImages?.find((candidate) => candidate.assetId === decision.assetId);
        if (!image || !decision.nodeId) continue;
        const current = migrateKnowledgeCardToV2(nextDocuments[decision.nodeId] ?? { sections: [], keyPoints: [] });
        const sourceRefId = `document-image:${sourceDocument.id}:${image.assetId}`;
        const caption = image.altText.trim() || sourceDocument.name.replace(/\.[^.]+$/u, "");
        nextDocuments[decision.nodeId] = {
          ...current,
          sourceDocumentIds: Array.from(new Set([...(current.sourceDocumentIds ?? []), sourceDocument.id])),
          mediaRefs: current.mediaRefs?.some((reference) => reference.assetId === image.assetId)
            ? current.mediaRefs
            : [...(current.mediaRefs ?? []), { assetId: image.assetId, caption, altText: image.altText || caption, sourceRefId }],
          sourceRefs: current.sourceRefs?.some((reference) => reference.id === sourceRefId)
            ? current.sourceRefs
            : [...(current.sourceRefs ?? []), { id: sourceRefId, sourceType: "document", sourceId: sourceDocument.id, label: sourceDocument.name, locator: image.locatorLabel }],
          blocks: current.blocks?.some((block) => block.type === "image" && block.assetId === image.assetId)
            ? current.blocks
            : [...(current.blocks ?? []), { id: `document-image-block:${sourceDocument.id}:${image.assetId}`, type: "image", assetId: image.assetId, caption, altText: image.altText || caption, sourceRefId }],
          updatedAt,
        };
      }

      return {
        ...data,
        sourceDocuments: (data.sourceDocuments ?? []).map((document) => document.id === documentId
          ? {
              ...document,
              embeddedImages: document.embeddedImages?.map((image) => {
                const decision = decisionMap.get(image.assetId);
                return decision ? { ...image, status: decision.decision === "attach" ? "attached" as const : "rejected" as const } : image;
              }),
            }
          : document),
        knowledgeDocuments: nextDocuments,
        knowledgeRevision: accepted.length ? (data.knowledgeRevision ?? 0) + 1 : data.knowledgeRevision,
      };
    });
    setDocumentImageReviewId(null);
    notify(`图片审核已保存：归档 ${accepted.length} 张${rejectedCount ? `，否决 ${rejectedCount} 张` : ""}`);
  };

  const applyVisualMediaReview = (candidates: VisualReviewCandidate[], decisions: Record<string, VisualKnowledgeReviewDecision>, editedContent: Record<string, string>) => {
    const acceptedCount = candidates.filter((candidate) => decisions[candidate.id] === "accept" || decisions[candidate.id] === "edit").length;
    if (!acceptedCount) return 0;
    const mediaCandidates = candidates.filter((candidate): candidate is VisualKnowledgeReviewCandidate => candidate.operation !== "add_visual_relation");
    const relationCandidates = candidates.filter((candidate): candidate is VisualRelationCandidate => candidate.operation === "add_visual_relation");
    commitWorkbench("采纳视觉知识建议", (data) => {
      const documentResult = applyVisualKnowledgeReviewCandidates({ documents: data.knowledgeDocuments, candidates: mediaCandidates, decisions, editedContent, updatedAt: new Date().toISOString() });
      const relationResult = applyVisualRelationCandidates({ nodes: data.knowledgeNodes, candidates: relationCandidates, decisions: Object.fromEntries(relationCandidates.map((candidate) => [candidate.id, decisions[candidate.id] === "accept" ? "accept" : "reject"])) });
      if (!documentResult.appliedCandidateIds.length && !relationResult.appliedCandidateIds.length) return data;
      return {
        ...data,
        knowledgeDocuments: documentResult.documents,
        knowledgeNodes: relationResult.hierarchyChanged ? arrangeMindMapPositions(relationResult.nodes) : relationResult.nodes,
        knowledgeRevision: (data.knowledgeRevision ?? 0) + 1,
      };
    });
    notify(`已将图片挂载到 ${acceptedCount} 张知识卡片，可通过撤销恢复`);
    return acceptedCount;
  };

  const connectKnowledgeNodes = (sourceId: string, targetId: string) => {
    const source = knowledgeNodes.find((node) => node.id === sourceId);
    const target = knowledgeNodes.find((node) => node.id === targetId);
    if (!source || !target || sourceId === targetId) {
      notify("无法建立这条关系");
      return;
    }
    if (source.detached || target.detached) {
      if (source.detached && target.detached) {
        notify("请先把空白节点连接到知识图谱中的已有节点");
        return;
      }
      const child = source.detached ? source : target;
      const parent = source.detached ? target : source;
      commitWorkbench("连接下级节点", (data) => ({ ...data, knowledgeNodes: refreshDepths(data.knowledgeNodes.map((node) => node.id === child.id ? { ...node, primaryParentId: parent.id, detached: false } : node)), knowledgeRevision: (data.knowledgeRevision ?? 0) + 1 }));
      notify(`“${child.title}”已成为“${parent.title}”的下级节点`);
      return;
    }
    const parentId = sourceId;
    const childId = targetId;
    if (getAllDescendants(knowledgeNodes, childId).includes(parentId)) {
      notify("无法建立这条关系：它会形成循环");
      return;
    }
    if (target.primaryParentId === parentId || target.additionalParentIds.includes(parentId)) {
      notify("这条知识关联已经存在");
      return;
    }
    commitWorkbench("新增跨主题关联", (data) => ({ ...data, knowledgeNodes: data.knowledgeNodes.map((node) => node.id === childId ? { ...node, additionalParentIds: [...node.additionalParentIds, parentId] } : node), knowledgeRevision: (data.knowledgeRevision ?? 0) + 1 }));
    notify("已添加一个跨主题关联");
  };

  const disconnectKnowledgeNodes = (parentId: string, childId: string) => {
    const child = knowledgeNodes.find((node) => node.id === childId);
    const isPrimary = child?.primaryParentId === parentId;
    commitWorkbench(isPrimary ? "断开主要层级" : "删除跨主题关联", (data) => ({
      ...data,
      knowledgeNodes: refreshDepths(data.knowledgeNodes.map((node) => node.id !== childId ? node : isPrimary
        ? { ...node, primaryParentId: undefined, detached: true }
        : { ...node, additionalParentIds: node.additionalParentIds.filter((id) => id !== parentId) })),
      knowledgeRevision: (data.knowledgeRevision ?? 0) + 1,
    }));
    notify(isPrimary ? "已断开层级关系，节点保留为空白节点" : "已删除跨主题关联");
  };

  const makeKnowledgeRelationshipPrimary = (parentId: string, childId: string) => {
    const child = knowledgeNodes.find((node) => node.id === childId);
    if (!child || child.primaryParentId === parentId) return;
    const previousPrimary = child.primaryParentId;
    commitWorkbench("调整主要层级", (data) => ({
      ...data,
      knowledgeNodes: arrangeMindMapPositions(refreshDepths(data.knowledgeNodes.map((node) => node.id === childId ? {
        ...node,
        primaryParentId: parentId,
        additionalParentIds: Array.from(new Set([...node.additionalParentIds.filter((id) => id !== parentId), ...(previousPrimary ? [previousPrimary] : [])])),
        detached: false,
      } : node))),
      knowledgeRevision: (data.knowledgeRevision ?? 0) + 1,
    }));
    notify(`已将“${knowledgeNodes.find((node) => node.id === parentId)?.title ?? "该节点"}”设为主要父级`);
  };

  const openKnowledgeDetail = (id: string, returnToGraph = false, focusAssetId?: string) => {
    if (!knowledgeNodes.some((node) => node.id === id)) return;
    setDetailNodeId(id);
    setDetailReturnToGraph(returnToGraph);
    setDetailFocusAssetId(focusAssetId ?? null);
    setOverlay("detail");
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#knowledge=${id}${focusAssetId ? `&image=${focusAssetId}` : ""}`);
  };

  const closeKnowledgeDetail = () => {
    setOverlay(detailReturnToGraph ? "graph" : null);
    setDetailNodeId(null);
    setDetailFocusAssetId(null);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  };

  const showKnowledgeGraphFromDetail = () => {
    if (!detailNode) return;
    setTreeMode("graph");
    setCompactPanel("knowledge");
    setOverlay(detailReturnToGraph ? "graph" : null);
    setDetailNodeId(null);
    setDetailFocusAssetId(null);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  };

  const askAboutKnowledgeFromDetail = () => {
    if (!detailNode) return;
    setKnowledgeQaDraft(`请基于知识库解释“${detailNode.title}”，并结合关联节点和已归档对话补充重点。`);
    setKnowledgeQaOpen(true);
    setOverlay(null);
    setDetailNodeId(null);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  };

  const moveKnowledgeNode = (id: string, position: { x: number; y: number }) => {
    commitWorkbench("移动知识节点", (data) => ({ ...data, knowledgeNodes: data.knowledgeNodes.map((node) => node.id === id ? { ...node, position } : node), knowledgeRevision: (data.knowledgeRevision ?? 0) + 1 }));
  };

  const arrangeKnowledgeGraph = () => {
    commitWorkbench("一键整理图谱", (data) => ({ ...data, knowledgeNodes: arrangeMindMapPositions(data.knowledgeNodes), knowledgeRevision: (data.knowledgeRevision ?? 0) + 1 }));
    setGraphArrangeRevision((revision) => revision + 1);
    notify("思维导图已重新对齐");
  };

  const archiveActive = () => {
    if (!active) return;
    updateActive((conversation) => ({ ...conversation, archived: true, pinned: false }));
    const next = conversations.find((conversation) => conversation.id !== active.id && !conversation.archived && !conversation.trashedAt);
    activateConversation(next?.id ?? "");
    setConversationMenuOpen(false);
    notify("对话已移入归档空间");
  };

  const archiveConversation = (id: string) => {
    const conversation = conversations.find((item) => item.id === id);
    if (!conversation) return;
    commitWorkbench("归档对话", (data) => ({ ...data, conversations: data.conversations.map((item) => item.id === id ? { ...item, archived: true, pinned: false } : item) }));
    if (activeId === id) activateConversation(conversations.find((item) => item.id !== id && !item.archived && !item.trashedAt)?.id ?? "");
    setConversationContextMenu(null);
    notify(`“${conversation.title}”已移入归档`);
  };

  const restoreConversation = (id: string) => {
    commitWorkbench("恢复归档对话", (data) => ({ ...data, conversations: data.conversations.map((conversation) => conversation.id === id ? { ...conversation, archived: false, archivedBeforeTrash: false } : conversation) }));
    notify("对话已恢复到历史列表");
  };

  const togglePinnedConversation = (id: string) => {
    const conversation = conversations.find((item) => item.id === id);
    if (!conversation || conversation.archived || conversation.trashedAt) return;
    commitWorkbench(conversation.pinned ? "取消置顶对话" : "置顶对话", (data) => ({ ...data, conversations: data.conversations.map((item) => item.id === id ? { ...item, pinned: !item.pinned } : item) }));
    setConversationContextMenu(null);
    setConversationMenuOpen(false);
    notify(conversation.pinned ? "已取消置顶" : "对话已置顶");
  };

  const moveConversationToTrash = (id: string) => {
    const conversation = conversations.find((item) => item.id === id);
    if (!conversation || conversation.trashedAt) return;
    commitWorkbench("移至回收站", (data) => ({ ...data, conversations: data.conversations.map((item) => item.id === id ? { ...item, trashedAt: new Date().toISOString(), archivedBeforeTrash: Boolean(item.archived), archived: false, pinned: false } : item) }));
    if (activeId === id) activateConversation(conversations.find((item) => item.id !== id && !item.archived && !item.trashedAt)?.id ?? "");
    setConversationContextMenu(null);
    setConversationMenuOpen(false);
    notify("对话已移至回收站，可随时恢复或永久删除");
  };

  const restoreTrashedConversation = (id: string) => {
    const conversation = conversations.find((item) => item.id === id && item.trashedAt);
    if (!conversation) return;
    commitWorkbench("恢复回收站对话", (data) => ({ ...data, conversations: data.conversations.map((item) => item.id === id ? { ...item, archived: Boolean(item.archivedBeforeTrash), trashedAt: undefined, archivedBeforeTrash: undefined } : item) }));
    notify(conversation.archivedBeforeTrash ? "对话已恢复到归档空间" : "对话已恢复到历史列表");
  };

  const requestPermanentConversationDelete = (id: string) => {
    setConversationRemoval({ mode: "permanent", conversationId: id });
  };

  const confirmConversationRemoval = () => {
    if (!conversationRemoval) return;
    if (conversationRemoval.mode === "empty-trash") {
      commitWorkbench("清空回收站", (data) => ({ ...data, conversations: data.conversations.filter((conversation) => !conversation.trashedAt) }));
      notify("回收站已清空");
    } else if (conversationRemoval.conversationId) {
      const id = conversationRemoval.conversationId;
      commitWorkbench("永久删除对话", (data) => ({ ...data, conversations: data.conversations.filter((conversation) => conversation.id !== id) }));
      notify("对话已永久删除");
    }
    setConversationRemoval(null);
  };

  const openConversationRename = (id: string) => {
    const conversation = conversations.find((item) => item.id === id);
    if (!conversation) return;
    setConversationRename({ conversationId: id, draft: conversation.title });
    setConversationContextMenu(null);
    setConversationMenuOpen(false);
  };

  const saveConversationRename = () => {
    if (!conversationRename?.draft.trim()) return;
    commitWorkbench("重命名对话", (data) => ({ ...data, conversations: data.conversations.map((conversation) => conversation.id === conversationRename.conversationId ? { ...conversation, title: conversationRename.draft.trim(), titleMode: "manual" } : conversation) }));
    setConversationRename(null);
    notify("对话已重命名");
  };

  const copyMessage = async (id: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(id);
      window.setTimeout(() => setCopiedMessageId((current) => current === id ? null : current), 1600);
    } catch {
      notify("复制失败，请手动选择文字");
    }
  };

  const deleteActive = () => {
    if (!active) return;
    moveConversationToTrash(active.id);
  };

  const requestDigestCommitConfirmation = () => {
    if (digestPreviewStatus !== "ready") return;
    const completedDecisions = Object.fromEntries(digestCandidates.map((candidate) => [candidate.id, decisions[candidate.id] ?? "reject"]));
    setDecisions(completedDecisions);
    updateDigestJob(digestJobId, { decisions: completedDecisions });
    if (!acceptedCount) {
      updateDigestJob(digestJobId, { status: "discarded", decisions: completedDecisions });
      setOverlay(null);
      setSelectedConversationIds([]);
      setDecisions({});
      setDigestCandidates([]);
      setDigestDrafts({});
      setDigestTitleDrafts({});
      setSelectedDigestCandidateIds([]);
      setDigestPreviewStatus("idle");
      notify("本次候选均未采纳，知识图谱没有变化");
      return;
    }
    setDigestDestructiveConfirmed(false);
    setDigestCommitFromCancel(false);
    setDigestCommitConfirmOpen(true);
  };

  const confirmDigest = async () => {
    if (digestPreviewStatus !== "ready" || digestCommitInFlightRef.current) return;
    if (acceptedDestructiveCount > 0 && !digestDestructiveConfirmed) return;
    digestCommitInFlightRef.current = true;
    if (knowledgeRevision !== digestBaseRevision) {
      digestCommitInFlightRef.current = false;
      setDigestCommitConfirmOpen(false);
      setDigestCommitFromCancel(false);
      setDigestPreviewError("候选生成后，当前知识图谱已发生变化。为避免覆盖新内容，请重新提炼并审核。");
      setDigestPreviewStatus("error");
      updateDigestJob(digestJobId, { status: "error", error: "候选生成后，当前知识图谱已发生变化。为避免覆盖新内容，请重新提炼并审核。" });
      return;
    }
    try {
      const completedDecisions = Object.fromEntries(digestCandidates.map((candidate) => [candidate.id, decisions[candidate.id] ?? "reject"]));
      const conversationTags = Object.fromEntries(workbenchData.conversations.map((conversation) => [conversation.id, conversation.tags]));
      const conversationArchived = Object.fromEntries(workbenchData.conversations.map((conversation) => [conversation.id, Boolean(conversation.archived)]));
      const digestedConversationIds = new Set(selectedDigestConversations.map((conversation) => conversation.id));
      const activeJobId = digestJobId || `digest-${crypto.randomUUID()}`;
      const idempotencyKey = `digest:${localAccount.id}:${activeKnowledgeLibraryId}:${activeJobId}:v${digestBaseRevision}`;
      const response = await fetch("/api/knowledge-digests/commit", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
        body: JSON.stringify({
          idempotencyKey,
          accountId: localAccount.id,
          libraryId: activeKnowledgeLibraryId,
          jobId: activeJobId,
          baseRevision: digestBaseRevision,
          currentRevision: knowledgeRevision,
          nodes: knowledgeNodes,
          documents: knowledgeDocuments,
          conversationTags,
          importantNodeIds,
          collapsedNodeIds,
          candidates: digestCandidates,
          decisions: completedDecisions,
          editedSummaries: digestDrafts,
          editedNodeTitles: digestTitleDrafts,
        }),
      });
      const payload = await response.json() as { result?: DigestApplyResult; afterRevision?: number; replayed?: boolean; error?: string; code?: string };
      if (!response.ok || !payload.result || typeof payload.afterRevision !== "number") throw Object.assign(new Error(payload.error || "知识变更提交失败。"), { code: payload.code });
      const result = payload.result;
      const afterRevision = payload.afterRevision;
      const beforeNodeById = new Map(knowledgeNodes.map((node) => [node.id, node]));
      const relationIds = (nodes: KnowledgeNode[]) => new Set(nodes.flatMap((node) => [
        ...(node.primaryParentId ? [`primary-${node.primaryParentId}-${node.id}`] : []),
        ...node.additionalParentIds.map((parentId) => `related-${parentId}-${node.id}`),
      ]));
      const beforeRelationIds = relationIds(knowledgeNodes);
      const afterRelationIds = relationIds(result.nodes);
      const changedEdgeIds = Array.from(afterRelationIds).filter((id) => !beforeRelationIds.has(id));
      const changedNodeIds = new Set(result.nodes.flatMap((node) => {
        const before = beforeNodeById.get(node.id);
        const structureChanged = !before
          || before.title !== node.title
          || before.primaryParentId !== node.primaryParentId
          || [...before.additionalParentIds].sort().join("|") !== [...node.additionalParentIds].sort().join("|");
        const knowledgeChanged = JSON.stringify(knowledgeDocuments[node.id] ?? null) !== JSON.stringify(result.documents[node.id] ?? null);
        return structureChanged || knowledgeChanged ? [node.id] : [];
      }));
      const changedEdgeIdSet = new Set(changedEdgeIds);
      result.nodes.forEach((node) => {
        if (node.primaryParentId && changedEdgeIdSet.has(`primary-${node.primaryParentId}-${node.id}`)) {
          changedNodeIds.add(node.primaryParentId);
          changedNodeIds.add(node.id);
        }
        node.additionalParentIds.forEach((parentId) => {
          if (!changedEdgeIdSet.has(`related-${parentId}-${node.id}`)) return;
          changedNodeIds.add(parentId);
          changedNodeIds.add(node.id);
        });
      });
      const audit: DigestAuditRecord = {
        id: `digest-audit-${Date.now()}`,
        libraryId: activeKnowledgeLibraryId,
        jobId: activeJobId,
        createdAt: new Date().toISOString(),
        providerId: digestModelConfiguration?.providerId ?? activeProviderId,
        modelId: digestModelConfiguration?.modelId ?? activeModelId,
        sourceConversationIds: selectedDigestConversations.map((conversation) => conversation.id),
        sourceDocumentIds: selectedDigestDocuments.map((document) => document.id),
        appliedCandidateIds: result.appliedCandidateIds,
        summary: acceptedDigestSummary,
        beforeRevision: knowledgeRevision,
        afterRevision,
        rollback: { knowledgeNodes, knowledgeDocuments, conversationTags, conversationArchived, importantNodeIds, collapsedNodeIds },
      };
      digestJobHydrationKeyRef.current = `${activeKnowledgeLibraryId}:${activeJobId}:committed`;
      commitWorkbench("写入对话消化结果", (data) => {
        const candidateIds = new Set(digestCandidates.map((candidate) => candidate.id));
        const committedAt = new Date().toISOString();
        const next: WorkbenchData = {
          ...data,
          knowledgeNodes: result.nodes,
          knowledgeDocuments: result.documents,
          importantNodeIds: result.importantNodeIds,
          collapsedNodeIds: result.collapsedNodeIds,
          conversations: data.conversations.map((conversation) => ({
            ...conversation,
            tags: result.conversationTags[conversation.id] ?? conversation.tags,
            archived: digestedConversationIds.has(conversation.id) ? true : conversation.archived,
            pinned: digestedConversationIds.has(conversation.id) ? false : conversation.pinned,
          })),
          knowledgeRevision: afterRevision,
          digestAudits: [audit, ...(data.digestAudits ?? [])].slice(0, 30),
          digestJobs: (data.digestJobs ?? []).map((job) => {
            const sameJob = job.id === activeJobId || job.id === digestJobId;
            const sameReadyBatch = job.libraryId === activeKnowledgeLibraryId
              && job.status === "ready"
              && job.baseRevision === digestBaseRevision
              && job.candidates.length === candidateIds.size
              && job.candidates.every((candidate) => candidateIds.has(candidate.id));
            return sameJob || sameReadyBatch ? { ...job, status: "committed" as const, decisions: completedDecisions, updatedAt: committedAt } : job;
          }),
        };
        return {
          ...next,
          knowledgeLibraries: listWorkbenchLibraries(next).map((library) => library.id === activeKnowledgeLibraryId
            ? { ...library, updatedAt: "刚刚", snapshot: snapshotWorkbenchLibrary(next) }
            : library),
        };
      });
      setDigestGraphReview({ auditId: audit.id, nodeIds: Array.from(changedNodeIds), edgeIds: changedEdgeIds, appliedCount: result.appliedCandidateIds.length });
      setOverlay(null);
      setKnowledgeQaOpen(false);
      setCompactPanel("knowledge");
      setTreeMode("graph");
      setDigestCommitConfirmOpen(false);
      setDigestCommitFromCancel(false);
      setDigestDestructiveConfirmed(false);
      setSelectedConversationIds([]);
      setDecisions({});
      setDigestCandidates([]);
      setDigestDrafts({});
      setDigestTitleDrafts({});
      setSelectedDigestCandidateIds([]);
      setDigestJobId("");
      setDigestPreviewStatus("idle");
      digestCommitInFlightRef.current = false;
      notify(`${payload.replayed ? "已恢复" : "已写入"} ${result.appliedCandidateIds.length} 项知识变更；已在知识图谱中高亮，可整体撤销`);
    } catch (error) {
      digestCommitInFlightRef.current = false;
      const message = error instanceof Error ? error.message : "提交前校验发现图谱已变化或关系会形成循环，请重新生成候选。";
      setDigestCommitConfirmOpen(false);
      setDigestCommitFromCancel(false);
      setDigestPreviewError(message);
      setDigestPreviewStatus("error");
      updateDigestJob(digestJobId, { status: "error", error: message });
    }
  };

  const undoLatestDigestAudit = () => {
    const audit = (workbenchData.digestAudits ?? [])[0];
    if (!audit) return;
    try {
      const restored = restoreDigestAudit(audit, knowledgeRevision, activeKnowledgeLibraryId);
      commitWorkbench("撤销最近一次对话消化", (data) => {
        const next: WorkbenchData = {
          ...data,
          knowledgeNodes: restored.knowledgeNodes,
          knowledgeDocuments: restored.knowledgeDocuments,
          importantNodeIds: restored.importantNodeIds ?? data.importantNodeIds,
          collapsedNodeIds: restored.collapsedNodeIds ?? data.collapsedNodeIds,
          conversations: data.conversations.map((conversation) => ({
            ...conversation,
            tags: restored.conversationTags[conversation.id] ?? conversation.tags,
            archived: restored.conversationArchived?.[conversation.id] ?? conversation.archived,
          })),
          knowledgeRevision: restored.knowledgeRevision,
          digestAudits: (data.digestAudits ?? []).map((item) => item.id === audit.id ? restored.audit : item),
        };
        return {
          ...next,
          knowledgeLibraries: listWorkbenchLibraries(next).map((library) => library.id === activeKnowledgeLibraryId
            ? { ...library, updatedAt: "刚刚", snapshot: snapshotWorkbenchLibrary(next) }
            : library),
        };
      });
      if (digestGraphReview?.auditId === audit.id) setDigestGraphReview(null);
      notify(`已撤销 ${audit.appliedCandidateIds.length} 项消化变更，审计记录已保留`);
    } catch {
      notify("图谱在消化后已有新变更，不能直接撤销；请查看审计记录后手动处理");
    }
  };

  const beginInlineNodeEdit = (mode: "rename" | "child", node: KnowledgeNode) => {
    setInlineNodeEditor({ mode, nodeId: node.id });
    setInlineNodeTitle(mode === "rename" ? node.title : "");
    setKnowledgeContextMenu(null);
  };

  const cancelInlineNodeEdit = () => {
    setInlineNodeEditor(null);
    setInlineNodeTitle("");
  };

  const saveInlineNodeEdit = () => {
    if (!inlineNodeEditor) return;
    const title = inlineNodeTitle.trim();
    const node = knowledgeNodes.find((item) => item.id === inlineNodeEditor.nodeId);
    if (!node || !title) return;
    if (inlineNodeEditor.mode === "rename") {
      updateKnowledgeNode(node.id, { title, primaryParentId: node.primaryParentId, additionalParentIds: node.additionalParentIds });
    } else {
      commitWorkbench("新增下级知识点", (data) => ({ ...data, knowledgeNodes: arrangeMindMapPositions([...data.knowledgeNodes, { id: `node-${Date.now()}`, title, primaryParentId: node.id, additionalParentIds: [], depth: node.depth + 1, position: { x: 0, y: 0 } }]), knowledgeRevision: (data.knowledgeRevision ?? 0) + 1 }));
      notify(`已在“${node.title}”下添加“${title}”`);
    }
    cancelInlineNodeEdit();
  };

  const startPanelResize = (panel: "knowledge" | "history", event: ReactPointerEvent<HTMLElement>) => {
    if (window.innerWidth <= 1120) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = panelWidths[panel];
    const bounds = panel === "knowledge" ? { min: 320, max: 560 } : { min: 180, max: 320 };
    document.body.classList.add("resizing-workbench");
    const resize = (moveEvent: PointerEvent) => {
      const nextWidth = Math.min(bounds.max, Math.max(bounds.min, startWidth + moveEvent.clientX - startX));
      updateWorkbench((data) => ({ ...data, panelWidths: { ...data.panelWidths, [panel]: nextWidth } }));
    };
    const stop = () => {
      document.body.classList.remove("resizing-workbench");
      window.removeEventListener("pointermove", resize);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", resize);
    window.addEventListener("pointerup", stop, { once: true });
  };

  const resizePanelWithKeyboard = (panel: "knowledge" | "history", direction: -1 | 1) => {
    const bounds = panel === "knowledge" ? { min: 320, max: 560 } : { min: 180, max: 320 };
    updateWorkbench((data) => ({
      ...data,
      panelWidths: { ...data.panelWidths, [panel]: Math.min(bounds.max, Math.max(bounds.min, data.panelWidths[panel] + direction * 16)) },
    }));
  };

  const exportData = async () => {
    const mediaAssets = await createPortableMediaAssets(await listAccountMediaAssetRecords(localAccount.id));
    const integrity = await createBackupIntegrity({ data: workbenchData, mediaAssets });
    const backup: WorkbenchBackup = {
      format: "zhijing-workbench",
      version: 4,
      exportedAt: new Date().toISOString(),
      account: { id: localAccount.id, name: localAccount.name },
      summary: { ...backupSummary, mediaAssets: mediaAssets.length },
      data: workbenchData,
      mediaAssets,
      integrity,
    };
    const content = JSON.stringify(backup, null, 2);
    const href = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = href;
    link.download = `知径学习数据-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(href);
    notify(`学习数据已导出${mediaAssets.length ? `，包含 ${mediaAssets.length} 张图片` : ""}`);
  };

  const importData = async (file: File) => {
    try {
      if (file.size > 100 * 1024 * 1024) throw new Error("备份文件超过 100 MB，无法导入");
      const parsed = JSON.parse(await file.text()) as unknown;
      let candidate = parsed;
      let restoredMedia: Awaited<ReturnType<typeof parsePortableMediaAssets>> = [];
      if (isRecord(parsed) && "data" in parsed) {
        if (parsed.format !== "zhijing-workbench") throw new Error("文件不是知径工作台导出的备份");
        if (typeof parsed.version !== "number" || parsed.version < 1 || parsed.version > 4) throw new Error("备份版本不受支持，请升级知径后重试");
        if (parsed.version === 3 && !await verifyBackupIntegrity(parsed.data, parsed.integrity)) throw new Error("备份校验失败，文件可能已损坏或被修改");
        if (parsed.version === 4) {
          if (!Array.isArray(parsed.mediaAssets) || !await verifyBackupIntegrity({ data: parsed.data, mediaAssets: parsed.mediaAssets }, parsed.integrity)) throw new Error("备份校验失败，文件可能已损坏或被修改");
          restoredMedia = await parsePortableMediaAssets(parsed.mediaAssets, localAccount.id);
        }
        candidate = parsed.data;
      }
      if (!isWorkbenchData(candidate)) throw new Error("文件不是有效的知径工作台备份");
      const migratedCandidate = migrateWorkbenchData(candidate);
      await replaceAccountMediaAssets(localAccount.id, restoredMedia);
      commitWorkbench("导入工作台备份", () => migratedCandidate);
      const nextActive = migratedCandidate.conversations.find((conversation) => !conversation.archived && !conversation.trashedAt);
      activateConversation(nextActive?.id ?? "");
      setChatError(null);
      setOverlay(null);
      notify(`已恢复 ${migratedCandidate.conversations.length} 段对话、${migratedCandidate.knowledgeNodes.length} 个知识点与 ${restoredMedia.length} 张图片`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "备份导入失败");
    }
  };

  const clearCurrentAccountData = () => {
    Object.values(storageKeys).forEach((key) => {
      if (key !== storageKeys.workbench) window.localStorage.removeItem(key);
    });
    window.sessionStorage.removeItem(storageKeys.providerSession);
    void replaceAccountMediaAssets(localAccount.id, []).catch(() => notify("文本数据已清空，但图片仓库清理失败，请刷新后重试"));
    commitWorkbench("清空当前账户数据", () => initialWorkbenchData);
    setUserProviderConfigs({});
    setProviderDrafts({});
    setProviderCredentialModes({});
    setActiveId("");
    setDraft("");
    setKnowledgeQaOpen(false);
    setColorTheme("violet");
    setConfirmDataClear(false);
    setOverlay("libraries");
    notify("当前账户的本地学习数据已清空");
  };

  const closeSettings = () => {
    setOverlay(returnToLibrarySetup || !knowledgeLibraries.length ? "libraries" : null);
    setReturnToLibrarySetup(false);
    setShowPersonalProviderSetup(false);
  };

  const renderKnowledgeLibraryCards = () => <div className="library-grid">{knowledgeLibraries.map((library) => {
    const snapshot = library.id === activeKnowledgeLibraryId ? snapshotWorkbenchLibrary(workbenchData) : library.snapshot;
    const activeLibrary = library.id === activeKnowledgeLibraryId;
    const relationCount = snapshot.knowledgeNodes.reduce((count, node) => count + (node.primaryParentId ? 1 : 0) + node.additionalParentIds.length, 0);
    const renaming = renamingLibraryId === library.id;
    return <article key={library.id} className={`library-card ${activeLibrary ? "active" : ""}`}>
      <div className="library-card-open">
        <span className="library-card-icon"><KnowledgeGraphNavIcon /></span><span className="library-card-copy"><strong>{library.name}</strong><small>{library.description}</small></span>{activeLibrary && <em>当前使用</em>}
        <button className="library-card-preview" onClick={() => setExpandedLibraryId(library.id)} aria-label={`放大查看 ${library.name} 知识图谱`} title="点击放大查看知识图谱"><KnowledgeGraphThumbnail nodes={snapshot.knowledgeNodes} importantNodeIds={snapshot.importantNodeIds} /><span className="library-preview-zoom"><ArrowsOut size={14} />放大查看</span></button>
        <span className="library-card-stats"><b>{snapshot.knowledgeNodes.filter((node) => !node.detached).length}<small>知识点</small></b><b>{relationCount}<small>关系</small></b><b>{snapshot.conversations.filter((conversation) => !conversation.trashedAt).length}<small>对话</small></b></span>
      </div>
      <div className="library-card-footer">{renaming ? <form className="library-rename-form" onSubmit={(event) => { event.preventDefault(); saveLibraryRename(library.id); }}><input value={libraryRenameDraft} onChange={(event) => setLibraryRenameDraft(event.target.value)} aria-label={`编辑 ${library.name} 的名称`} /><textarea value={libraryDescriptionDraft} onChange={(event) => setLibraryDescriptionDraft(event.target.value)} aria-label={`编辑 ${library.name} 的简介`} rows={3} /><button type="button" onClick={() => { setRenamingLibraryId(null); setLibraryRenameDraft(""); setLibraryDescriptionDraft(""); }}>取消</button><button type="submit" className="save" disabled={!libraryRenameDraft.trim() || !libraryDescriptionDraft.trim()}><Check size={13} />保存</button></form> : <><small>{library.updatedAt}更新</small><div className="library-card-actions">{pendingLibraryDeleteId === library.id ? <span className="library-delete-confirm">确定删除？<button onClick={() => setPendingLibraryDeleteId(null)}>取消</button><button className="danger" onClick={() => deleteKnowledgeLibrary(library.id)}>删除</button></span> : <><button className="library-action-button library-share-button" onClick={(event) => { shareTriggerRef.current = event.currentTarget; void generateLibraryShareCode(library); }} aria-label={`分享 ${library.name}`} title="生成知识图谱分享码"><ShareNetwork size={15} /></button><button className="library-action-button library-rename-button" onClick={() => beginLibraryRename(library)} aria-label="编辑知识库信息" title="编辑名称和简介"><PencilSimple size={15} /></button><button className="library-action-button library-delete-button" onClick={() => { setRenamingLibraryId(null); setLibraryDescriptionDraft(""); setPendingLibraryDeleteId(library.id); }} aria-label="删除" title="删除知识库"><Trash size={15} /></button><button className="library-enter-button primary-sweep-action motion-sweep motion-sweep-primary" onClick={() => switchKnowledgeLibrary(library.id)}><span>进入工作台<ArrowRight size={15} /></span></button></>}</div></>}</div>
    </article>;
  })}</div>;

  return (
    <main className={`workspace-shell compact-panel-${compactPanel} ${overlay === "libraries" ? "library-page-open" : ""} ${!knowledgeLibraries.length && overlay === null ? "empty-library-destination" : ""}`} style={{ "--knowledge-width": `${panelWidths.knowledge}px`, "--history-width": `${panelWidths.history}px` } as CSSProperties}>
      <h1 className="sr-only">知径 AI 学习工作台</h1>

      <aside className="global-rail" aria-label="全局导航">
        <nav>
          <button className={overlay === "libraries" ? "active" : ""} onClick={() => openLibraryManager()} aria-label="切换知识库"><KnowledgeLibraryIcon /><span>知识库</span></button>
          <button className={!knowledgeQaOpen && (overlay === null || overlay === "graph" || overlay === "detail") ? "active" : ""} onClick={() => openKnowledgeDestination("graph")} aria-label="知识图谱"><KnowledgeGraphNavIcon /><span>知识图谱</span></button>
          <button className={knowledgeQaOpen && overlay === null ? "active" : ""} onClick={() => openKnowledgeDestination("qa")} aria-label="知识库问答"><KnowledgeQaNavIcon /><span>知识库问答</span></button>
          <button className={overlay === "sources" ? "active" : ""} onClick={openSourceCenter} aria-label="知识来源"><FileText size={22} weight="duotone" /><span>知识来源</span></button>
        </nav>
        <div className="rail-bottom">
          <button className={overlay === "archive" && conversationManagerTab === "archive" ? "active" : ""} onClick={() => { setConversationManagerTab("archive"); setOverlay("archive"); }} aria-label="归档空间"><ArchiveNavIcon /><span>归档</span></button>
          <button className={overlay === "archive" && conversationManagerTab === "trash" ? "active" : ""} onClick={() => { setConversationManagerTab("trash"); setOverlay("archive"); }} aria-label="回收站"><TrashNavIcon /><span>回收站</span></button>
          <button className={overlay === "settings" ? "active" : ""} onClick={() => { setReturnToLibrarySetup(false); setSettingsTab("general"); setOverlay("settings"); }} aria-label="设置"><SettingsNavIcon /><span>设置</span></button>
          <button className="rail-account" onClick={() => setOverlay("profile")} aria-label="个人账户详情"><span>{localAccount.name.slice(0, 1).toLocaleUpperCase("zh-CN") || "知"}</span></button>
        </div>
      </aside>

      {!knowledgeLibraries.length && overlay === null && <section className="empty-knowledge-destination" aria-labelledby="empty-knowledge-destination-title"><span className="empty-destination-icon">{knowledgeQaOpen ? <KnowledgeQaNavIcon /> : <KnowledgeGraphNavIcon />}</span><div><span className="eyebrow">{knowledgeQaOpen ? "KNOWLEDGE Q&A" : "KNOWLEDGE GRAPH"}</span><h2 id="empty-knowledge-destination-title">{knowledgeQaOpen ? "创建知识图谱后开始知识问答" : "还没有可显示的知识图谱"}</h2><p>{knowledgeQaOpen ? "知识库问答会检索当前图谱的节点、文档与归档对话。先创建一个图谱，回答才有明确的知识边界。" : "创建一个学习主题，知径会生成初始节点、关系和学习要点。所有内容都可以继续编辑。"}</p><div><button className="primary-button primary-sweep-action motion-sweep motion-sweep-primary" onClick={() => openLibraryCreation(knowledgeQaOpen ? "qa" : "graph")}><span><Plus size={16} />新建第一个知识图谱</span></button><button className="secondary-button" onClick={() => openLibraryManager()}>返回知识库</button></div></div></section>}

      <aside className="knowledge-sidebar" aria-label="知识树" aria-hidden={overlay === "libraries"} inert={overlay === "libraries"}>
        <header className="knowledge-header">
          <div className="knowledge-heading"><BrandLogo variant="horizontal" className="workspace-brand-lockup" alt="知径" size={92} priority /></div>
          <div className="workbench-controls">
            <span className={`save-state ${saveStatus}`} title="节点、关系、位置、星标、折叠状态和对话会自动保存在当前浏览器">{saveStatus === "loading" ? "正在读取" : saveStatus === "saving" ? "保存中…" : saveStatus === "error" ? "保存失败" : "已保存到本机"}</span>
            <button className="history-action" onClick={runUndo} disabled={!canUndo} aria-label="撤销上一步" title="撤销（Ctrl+Z）"><ArrowCounterClockwise size={14} /></button>
            <button className="history-action" onClick={runRedo} disabled={!canRedo} aria-label="重做上一步" title="重做（Ctrl+Shift+Z）"><ArrowClockwise size={14} /></button>
            <button className="compact-panel-button" onClick={() => setCompactPanel("history")}><ConversationHistoryIcon size={14} />历史</button>
          </div>
        </header>
        <LayoutGroup id="knowledge-view-switch">
          <div className="mode-switch" role="tablist">
            <button role="tab" aria-selected={treeMode === "list"} className={treeMode === "list" ? "active" : ""} onClick={() => setTreeMode("list")}>
              {treeMode === "list" && <motion.span className="mode-switch-indicator" layoutId="knowledge-view-indicator" initial={false} transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 460, damping: 38, mass: .68 }} />}
              <span className="mode-switch-label"><ListViewIcon size={15} />列表</span>
            </button>
            <button role="tab" aria-selected={treeMode === "graph"} className={treeMode === "graph" ? "active" : ""} onClick={() => setTreeMode("graph")}>
              {treeMode === "graph" && <motion.span className="mode-switch-indicator" layoutId="knowledge-view-indicator" initial={false} transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 460, damping: 38, mass: .68 }} />}
              <span className="mode-switch-label"><Graph size={15} />图谱</span>
            </button>
          </div>
        </LayoutGroup>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={treeMode}
            className={`knowledge-view-panel knowledge-view-${treeMode}`}
            initial={prefersReducedMotion ? false : { opacity: 0, x: treeMode === "list" ? -12 : 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: treeMode === "list" ? -8 : 8 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: .2, ease: [.22, 1, .36, 1] }}
          >
          {treeMode === "list" ? <>
          <label className="search-field knowledge-search"><MagnifyingGlass size={15} /><input value={knowledgeQuery} onChange={(event) => setKnowledgeQuery(event.target.value)} placeholder="搜索知识节点" /></label>
          {knowledgeNodes.length === 0 ? <section className="knowledge-empty-redirect" aria-labelledby="knowledge-empty-title">
            <div className="knowledge-initializer-icon"><TreeStructure size={21} weight="duotone" /></div>
            <div className="knowledge-initializer-heading"><span>KNOWLEDGE FIRST</span><h3 id="knowledge-empty-title">先创建一个知识库</h3><p>知识图谱会在创建完成后显示在这里，不需要重复填写主题。</p></div>
            <button className="primary-button" onClick={() => openLibraryManager("graph")}><KnowledgeLibraryIcon />前往创建知识库</button>
          </section> : <div className="knowledge-tree">
          {visibleKnowledge.map((node) => { const state = knowledgeState(node.id); const parent = knowledgeNodes.find((item) => item.id === node.primaryParentId); const hasChildren = knowledgeNodes.some((child) => child.primaryParentId === node.id); const isCollapsed = collapsedNodeIds.includes(node.id); const isImportant = importantNodeIds.includes(node.id); const editorOpen = inlineNodeEditor?.nodeId === node.id; const renaming = editorOpen && inlineNodeEditor?.mode === "rename"; const addingChild = editorOpen && inlineNodeEditor?.mode === "child"; return <div key={node.id} className="knowledge-node-block">
            <div id={`knowledge-node-${node.id}`} className={`knowledge-row ${state}`} style={{ paddingLeft: 8 + node.depth * 16 }} onContextMenu={(event) => openKnowledgeContextMenu(event, node.id)}>
              <button className={`tree-caret-button ${hasChildren ? "has-children" : ""}`} onClick={() => hasChildren && toggleNodeCollapsed(node.id)} aria-label={hasChildren ? `${isCollapsed ? "展开" : "收起"} ${node.title}` : `${node.title} 没有下级`} aria-expanded={hasChildren ? !isCollapsed : undefined}>{hasChildren && (isCollapsed ? <CaretRight size={12} /> : <CaretDown size={12} />)}</button>
              <button className="tree-check-button" onClick={() => toggleKnowledge(node.id)} disabled={!active} aria-label={`${state === "full" ? "取消关联" : "关联"} ${node.title}`}><span className={`tree-check ${state}`}>{state === "full" ? <Check size={11} weight="bold" /> : state === "partial" ? <Minus size={11} weight="bold" /> : null}</span></button>
              {renaming ? <div className="inline-rename-editor"><input ref={inlineNodeInputRef} value={inlineNodeTitle} onChange={(event) => setInlineNodeTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") saveInlineNodeEdit(); if (event.key === "Escape") cancelInlineNodeEdit(); }} aria-label={`重命名 ${node.title}`} /><button className="save" onClick={saveInlineNodeEdit} disabled={!inlineNodeTitle.trim()} aria-label="保存重命名"><Check size={12} weight="bold" /></button><button onClick={cancelInlineNodeEdit} aria-label="取消重命名"><X size={12} /></button></div> : <button id={`knowledge-title-${node.id}`} className="knowledge-name" onClick={() => openKnowledgeDetail(node.id)} title={`查看 ${node.title} 详情 · 右键编辑 · 主要父级：${parent?.title ?? "无"}`}><span id={`knowledge-label-${node.id}`}>{node.title}</span></button>}
              <div className="node-row-actions">
                <button className="knowledge-row-action" onClick={() => beginInlineNodeEdit("child", node)} aria-label={`在 ${node.title} 下新增知识点`} title="新增下级"><Plus size={14} /></button>
                <button className="knowledge-row-action" onClick={() => beginInlineNodeEdit("rename", node)} aria-label={`重命名 ${node.title}`} title="重命名"><PencilSimple size={14} /></button>
                <button className={`knowledge-priority ${isImportant ? "active" : ""}`} onClick={() => toggleImportantNode(node.id)} aria-label={isImportant ? `取消 ${node.title} 的重点标记` : `将 ${node.title} 标为重点`} title={isImportant ? "取消重点" : "标记为重点"}><Star size={14} weight={isImportant ? "fill" : "regular"} /></button>
              </div>
            </div>
            {addingChild && <div className="inline-child-editor" style={{ marginLeft: 40 + node.depth * 16 }}><span className="inline-editor-guide" /><input ref={inlineNodeInputRef} value={inlineNodeTitle} onChange={(event) => setInlineNodeTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") saveInlineNodeEdit(); if (event.key === "Escape") cancelInlineNodeEdit(); }} placeholder="输入下级知识点名称" aria-label={`在 ${node.title} 下新增知识点`} /><button className="save" onClick={saveInlineNodeEdit} disabled={!inlineNodeTitle.trim()} aria-label="保存新知识点"><Check size={12} weight="bold" /></button><button onClick={cancelInlineNodeEdit} aria-label="取消新增"><X size={12} /></button></div>}
          </div>; })}
          </div>}
          {knowledgeNodes.length > 0 && <div className="knowledge-footer knowledge-footer-note"><p><BookOpenText size={14} />点击名称查看文档，右键可新增或编辑节点</p></div>}
          </> : <KnowledgeGraph nodes={knowledgeNodes} documents={knowledgeDocuments} importantNodeIds={importantNodeIds} onToggleImportant={toggleImportantNode} onOpenDetail={(id) => openKnowledgeDetail(id)} onUpdateNode={updateKnowledgeNode} onMoveNode={moveKnowledgeNode} onConnectNodes={connectKnowledgeNodes} onDisconnectNodes={disconnectKnowledgeNodes} onMakePrimary={makeKnowledgeRelationshipPrimary} onCreateNode={createBlankKnowledgeNode} onDeleteNode={deleteKnowledgeNode} onExpand={() => setOverlay("graph")} digestReview={digestGraphReview} onFinishDigestReview={() => setDigestGraphReview(null)} onUndoDigestReview={undoLatestDigestAudit} active={overlay === null && !knowledgeQaOpen && compactPanel === "knowledge"} />}
          </motion.div>
        </AnimatePresence>
      </aside>

      <button type="button" className="column-resizer knowledge-resizer" aria-label="调整知识图谱栏宽度" hidden={overlay === "libraries"} onPointerDown={(event) => startPanelResize("knowledge", event)} onKeyDown={(event) => { if (event.key === "ArrowLeft") resizePanelWithKeyboard("knowledge", -1); if (event.key === "ArrowRight") resizePanelWithKeyboard("knowledge", 1); }} />

      {knowledgeContextMenu && contextMenuNode && <div className="knowledge-context-menu" style={{ left: knowledgeContextMenu.x, top: knowledgeContextMenu.y }} onPointerDown={(event) => event.stopPropagation()} role="menu">
        <div className="context-node-meta"><strong>{contextMenuNode.title}</strong><small>主要父级：{knowledgeNodes.find((node) => node.id === contextMenuNode.primaryParentId)?.title ?? "无"}</small></div>
        {knowledgeNodes.some((node) => node.primaryParentId === contextMenuNode.id) && <button onClick={() => toggleNodeCollapsed(contextMenuNode.id)}><span>{collapsedNodeIds.includes(contextMenuNode.id) ? <CaretRight size={15} /> : <CaretDown size={15} />}</span>{collapsedNodeIds.includes(contextMenuNode.id) ? "展开下级" : "收起下级"}</button>}
        <button onClick={() => beginInlineNodeEdit("child", contextMenuNode)}><Plus size={15} />新增下级</button>
        <button onClick={() => beginInlineNodeEdit("rename", contextMenuNode)}><PencilSimple size={15} />重命名</button>
        <button className="danger" onClick={() => deleteKnowledgeNode(contextMenuNode.id)} disabled={!contextMenuNode.primaryParentId}><Trash size={15} />删除节点</button>
      </div>}

      <aside className="conversation-sidebar" aria-label="对话列表" aria-hidden={overlay === "libraries"} inert={overlay === "libraries"}>
        <div className="sidebar-title-row">
          <div><button className="compact-panel-button" onClick={() => setCompactPanel("knowledge")}><Graph size={14} />知识</button><span>{digestSelecting ? "选择待消化对话" : "历史对话"}</span><b>{digestSelecting ? selectedConversationIds.length : visibleConversations.length}</b></div>
          {!digestSelecting && <button className="new-conversation-button primary-sweep-action motion-sweep motion-sweep-primary" onClick={createConversation}><span><NewItemIcon size={15} />新建</span></button>}
        </div>

        <label className="search-field compact-search">
          <MagnifyingGlass size={15} />
          <input value={conversationQuery} onChange={(event) => setConversationQuery(event.target.value)} placeholder="搜索标题或消息内容" />
          {conversationQuery && <button onClick={() => setConversationQuery("")} aria-label="清空搜索"><X size={13} /></button>}
        </label>

        <nav className="conversation-list">
          <LayoutGroup id="conversation-active-selection">{conversationGroups.map((group) => <section className="conversation-group" key={group.label}><h3>{group.label}</h3>{group.items.map((conversation) => (
            <button key={conversation.id} aria-pressed={digestSelecting ? selectedConversationIds.includes(conversation.id) : undefined} className={`conversation-item ${active?.id === conversation.id && !digestSelecting ? "active" : ""} ${digestSelecting ? "selecting" : ""} ${selectedConversationIds.includes(conversation.id) ? "digest-selected" : ""}`} onClick={() => digestSelecting ? toggleDigestConversation(conversation.id) : selectConversation(conversation.id)} onContextMenu={(event) => openConversationContextMenu(event, conversation.id)}>
              {active?.id === conversation.id && !digestSelecting && <motion.span className="conversation-active-indicator" layoutId="active-conversation-indicator" initial={false} transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36, mass: .72 }} />}
              {digestSelecting && <span className="conversation-checkbox">{selectedConversationIds.includes(conversation.id) && <Check size={11} weight="bold" />}</span>}
              <span className="conversation-symbol"><ChatCircleDots size={17} weight={active?.id === conversation.id ? "fill" : "regular"} /></span>
              <span className="conversation-copy"><strong><span title={conversation.title}>{conversation.title}</span>{conversation.pinned && <PushPin className="conversation-pin" size={11} weight="fill" />}</strong><small className={normalizedConversationQuery ? "search-snippet" : ""}>{conversationListSubtitle(conversation)}</small><em>{conversation.updatedAt}</em></span>
            </button>
          ))}</section>)}</LayoutGroup>
          {!visibleConversations.length && <div className="sidebar-empty">{conversationQuery ? <MagnifyingGlass size={21} /> : <ChatCircleDots size={21} />}<span>{conversationQuery ? "没有匹配的对话" : "还没有学习对话"}</span></div>}
        </nav>

        {conversationContextMenu && contextMenuConversation && <div className="conversation-context-menu" style={{ left: conversationContextMenu.x, top: conversationContextMenu.y }} onPointerDown={(event) => event.stopPropagation()} role="menu">
          <div><strong>{contextMenuConversation.title}</strong><small>{contextMenuConversation.messages.length} 条消息</small></div>
          <button onClick={() => openConversationRename(contextMenuConversation.id)}><PencilSimple size={15} />重命名</button>
          <button onClick={() => togglePinnedConversation(contextMenuConversation.id)}><PushPin size={15} weight={contextMenuConversation.pinned ? "fill" : "regular"} />{contextMenuConversation.pinned ? "取消置顶" : "置顶对话"}</button>
          <button onClick={() => archiveConversation(contextMenuConversation.id)}><Archive size={15} />归档对话</button>
          <button className="danger" onClick={() => moveConversationToTrash(contextMenuConversation.id)}><Trash size={15} />移至回收站</button>
        </div>}

        {digestSelecting ? <div className="digest-selection-actions"><p>已选择 <strong>{selectedConversationIds.length}</strong> 个对话</p>
          <div className="digest-model-picker"><button className="digest-model-switch" onClick={() => setDigestModelPickerOpen((open) => !open)} aria-expanded={digestModelPickerOpen} aria-haspopup="listbox"><Sparkle size={13} weight="fill" /><span><small>消化模型</small><strong>{digestModelConfiguration?.modelName ?? "选择模型"}</strong></span><CaretDown size={12} /></button>
            {digestModelPickerOpen && <div className="digest-model-options" role="listbox" aria-label="选择消化模型">{digestModelOptions.map((model) => <button key={`${model.providerId}:${model.modelId}`} role="option" aria-selected={digestModelConfiguration?.providerId === model.providerId && digestModelConfiguration.modelId === model.modelId} onClick={() => chooseDigestModel(model.providerId, model.modelId)}><span><strong>{model.modelName}</strong><small>{model.providerName}</small></span>{digestModelConfiguration?.providerId === model.providerId && digestModelConfiguration.modelId === model.modelId && <Check size={12} weight="bold" />}</button>)}</div>}
          </div>
          <div className="digest-selection-buttons"><button onClick={cancelDigestSelection}>取消</button><button className="confirm" onClick={startDigestReview} disabled={!selectedConversationIds.length}><Sparkle size={14} weight="fill" />确认并提炼</button></div>
        </div> : visibleConversations.length > 0 && <button className="digest-entry-button" onClick={startDigestSelection}>
          <span className="digest-entry-content"><Sparkle size={17} weight="fill" /><strong className="digest-entry-label">消化历史对话</strong></span>
          <span className="digest-star-field" aria-hidden="true"><span /></span>
          <span className="digest-glow" aria-hidden="true"><i /><i /></span>
        </button>}

      </aside>

      <button type="button" className="column-resizer history-resizer" aria-label="调整历史对话栏宽度" hidden={overlay === "libraries"} onPointerDown={(event) => startPanelResize("history", event)} onKeyDown={(event) => { if (event.key === "ArrowLeft") resizePanelWithKeyboard("history", -1); if (event.key === "ArrowRight") resizePanelWithKeyboard("history", 1); }} />

      <section className={`chat-workspace ${knowledgeQaOpen ? "knowledge-qa-workspace" : ""}`} aria-label={knowledgeQaOpen ? "知识库问答区" : "AI 对话区"} aria-hidden={overlay === "libraries"} inert={overlay === "libraries"}>
        {knowledgeQaOpen ? <KnowledgeQaWorkspace libraryName={activeKnowledgeLibrary?.name ?? "未选择知识库"} messages={knowledgeQaMessages} draft={knowledgeQaDraft} status={knowledgeQaStatus} nodes={knowledgeNodes} conversations={conversations} onDraftChange={setKnowledgeQaDraft} onSend={sendKnowledgeQuestion} onClose={() => setKnowledgeQaOpen(false)} onOpenNode={(id, assetId) => openKnowledgeDetail(id, false, assetId)} onOpenDocument={(documentId, locatorLabel, quote) => setDocumentEvidenceViewer({ documentId, locatorLabel, quote })} /> : <>
        <header className="chat-header">
          <div><span className={`status-dot ${saveStatus}`} /><div><h2 title={active?.title}>{active?.title ?? "开始新的学习"}</h2><p>{active ? `${active.updatedAt}更新 · ${saveStatus === "saving" ? "正在保存" : saveStatus === "error" ? "本机保存失败" : "已保存到本机"}` : "新建一个会话开始探索"}</p></div></div>
          <div className="header-actions">
            <div className="menu-anchor"><button className="icon-button bordered" onClick={() => setConversationMenuOpen((open) => !open)} disabled={!active} aria-label="对话更多操作"><DotsThree size={19} /></button>
              {conversationMenuOpen && active && <div className="conversation-menu"><button onClick={() => openConversationRename(active.id)}><PencilSimple size={15} />重命名</button><button onClick={() => togglePinnedConversation(active.id)}><PushPin size={15} weight={active.pinned ? "fill" : "regular"} />{active.pinned ? "取消置顶" : "置顶对话"}</button><button onClick={archiveActive}><Archive size={15} />归档对话</button><button className="danger" onClick={deleteActive}><Trash size={15} />移至回收站</button></div>}
            </div>
          </div>
        </header>

        <div className="tag-toolbar">
          <span className="toolbar-label">知识归属<small>仅用于整理</small></span>
          <div className="tag-list">
            {selectedTagNodes.map((node) => <span className="tag-chip" key={node.id}>{node.title}<button onClick={() => removeTag(node.id)} aria-label={`移除 ${node.title}`}><X size={12} /></button></span>)}
            <div className="tag-picker-anchor"><button className="add-tag-button" onClick={() => setTagPickerOpen((open) => !open)} disabled={!active}><Plus size={13} />添加标签</button>
              {tagPickerOpen && <div className="tag-picker"><strong>选择知识标签</strong>{knowledgeNodes.filter((node) => node.depth > 0).map((node) => <button key={node.id} onClick={() => toggleKnowledge(node.id)}><span className={`mini-check ${activeTags.includes(node.id) ? "selected" : ""}`}>{activeTags.includes(node.id) && <Check size={10} weight="bold" />}</span>{node.title}</button>)}</div>}
            </div>
          </div>
        </div>

        <div className="message-scroller">
          {!active && <div className="chat-empty"><div><Sparkle size={27} weight="fill" /></div><h3>把一个问题变成可复用的知识</h3><p>新建学习会话，在最左侧关联知识节点，然后开始对话。</p><button onClick={createConversation}><NewItemIcon size={16} />新建对话</button></div>}
          {active && !active.messages.length && <div className="chat-empty chat-welcome"><div><PaperPlaneTilt size={25} /></div><h3>从一个问题开始构建你的知识体系</h3><p>描述需要探索的主题，知径将调用所选模型进行分析与回答。</p><div className="prompt-suggestions"><button onClick={() => { updateDraft("用一个具体例子解释这个概念，并指出常见误区"); composerTextareaRef.current?.focus(); }}>解释一个概念</button><button onClick={() => { updateDraft("帮我比较这两种方法的核心差异、适用场景和取舍"); composerTextareaRef.current?.focus(); }}>比较两种方法</button><button onClick={() => { updateDraft("请把这个问题拆成由浅入深的学习步骤"); composerTextareaRef.current?.focus(); }}>制定学习路径</button></div></div>}
          {active?.messages.map((message) => (
            <article key={message.id} className={`message-row ${message.role}`}>
              {message.role === "ai" && <BrandLogo className="assistant-avatar" alt="知径 AI 头像" size={32} />}
              <div className="message-content">
                <div className="message-meta"><strong>{message.role === "user" ? "你" : "知径 AI"}</strong><span>{message.time}</span>{message.role === "ai" && messageModelLabel(message) && <span className="message-model-meta">{messageModelLabel(message)}</span>}{message.role === "ai" && message.durationMs && <span className="message-duration">{(message.durationMs / 1000).toFixed(1)} 秒</span>}</div>
                <div className={message.role === "ai" ? "assistant-response-card" : "user-response-card"}>
                  {message.role === "ai" && message.reasoning && <details className="message-reasoning" open={message.status === "streaming"}><summary>{message.status === "streaming" ? "模型正在推理" : `已完成推理${message.durationMs ? ` · ${(message.durationMs / 1000).toFixed(1)} 秒` : ""}`}</summary><div>{message.reasoning}</div></details>}
                  <div className="message-bubble">{message.text ? <Markdown remarkPlugins={[remarkGfm]}>{message.text}</Markdown> : message.status === "streaming" ? <span className="typing-indicator" aria-label={chatStatus === "submitting" ? "正在连接模型" : "正在生成回答"}><i /><i /><i /><span>{chatStatus === "submitting" ? "正在连接模型…" : "正在生成回答…"}</span></span> : null}</div>
                  {message.status === "stopped" && <div className="message-status">已停止生成，已保留当前内容</div>}{message.status === "error" && <div className="message-status error">{chatMessageErrorLabel(message)}</div>}
                  <div className="message-actions"><button onClick={() => void copyMessage(message.id, message.text)} disabled={!message.text} aria-label={`复制${message.role === "user" ? "你的" : "AI"}消息`} title="复制消息">{copiedMessageId === message.id ? <Check size={13} weight="bold" /> : <CopyActionIcon size={13} />}{copiedMessageId === message.id ? "已复制" : "复制"}</button>{message.role === "ai" && message.id === active.messages.findLast((item) => item.role === "ai")?.id && canContinueChatMessage(message) && <button className="continue-response-action" onClick={continueInterruptedResponse} disabled={chatStatus === "submitting" || chatStatus === "streaming"} aria-label="从中断处继续生成" title="保留已有内容并继续"><ArrowRight size={13} />继续生成</button>}{message.role === "ai" && message.id === active.messages.findLast((item) => item.role === "ai")?.id && <button onClick={regenerateLastResponse} disabled={chatStatus === "submitting" || chatStatus === "streaming"} aria-label="重新生成回答" title="重新生成"><RegenerateActionIcon size={13} />重新生成</button>} {message.role === "ai" && <span className="message-engine-label">知径 AI{messageModelLabel(message) ? ` · ${messageModelLabel(message)}` : ""}</span>}</div>
                </div>
              </div>
            </article>
          ))}
          <div ref={messageEndRef} />
        </div>

        <footer className="composer-area">
          {chatError && <div className={`chat-error-banner ${chatError.retryable ? "retryable" : "action-required"}`} role="alert"><WarningCircle size={17} weight="fill" /><span><strong>{chatErrorTitle(chatError.code)}</strong><small>{chatError.message}{chatError.requestId ? ` · 请求 ${chatError.requestId.slice(0, 8)}` : ""}</small></span>{chatError.retryable && <button onClick={canContinueInterruptedResponse ? continueInterruptedResponse : regenerateLastResponse}>{canContinueInterruptedResponse ? <ArrowRight size={13} /> : <ArrowClockwise size={13} />}{canContinueInterruptedResponse ? "继续生成" : "重试"}</button>}{!chatError.retryable && <button onClick={() => { setSettingsTab("model"); setOverlay("settings"); }}><GearSix size={13} />检查设置</button>}<button onClick={() => { setChatError(null); setChatStatus("idle"); }} aria-label="关闭错误提示"><X size={13} /></button></div>}
          <div className="composer-box">
            {activeSourceDocuments.length > 0 && <div className="composer-document-list" aria-label="当前对话文档">{activeSourceDocuments.map((document) => {
              const pendingImageCount = document.embeddedImages?.filter((image) => image.status === "pending-review").length ?? 0;
              return <span className="composer-document-chip" key={document.id}>
                <FileText size={14} weight="fill" />
                <span title={`${document.name} · ${sourceDocumentSummary(document)} · 已就绪`}><strong>{document.name}</strong><small>{sourceDocumentSummary(document)} · 已就绪</small></span>
                {pendingImageCount > 0 && <button className="document-image-review-trigger" onClick={() => setDocumentImageReviewId(document.id)} aria-label={`审核文档图片 ${document.name}`}><ImageSquare size={13} /><b>{pendingImageCount}</b></button>}
                <button onClick={() => detachConversationDocument(document.id)} aria-label={`移除文档 ${document.name}`}><X size={12} /></button>
              </span>;
            })}</div>}
            {documentUploadProgress?.detail && <div className="document-parse-status" role="status" aria-live="polite"><span><ArrowClockwise className="spin" size={14} /><strong>{documentUploadProgress.detail}</strong><small>扫描件采用本地快速识别，结果可能有错字</small></span><div aria-hidden="true"><i style={{ width: `${documentUploadProgress.progress ?? 0}%` }} /></div></div>}
            <textarea ref={composerTextareaRef} value={draft} onChange={(event) => updateDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); sendMessage(); } }} placeholder={active ? "输入消息，Enter 发送…" : "请先新建一个会话"} disabled={!active} aria-label="消息输入框" />
                <div className="composer-actions"><div className="composer-actions-main"><div className="composer-model-anchor" ref={modelPickerRef}><button className="model-switch-button" aria-label="切换模型" aria-expanded={modelPickerOpen} aria-controls="composer-model-menu" onClick={() => setModelPickerOpen((open) => !open)} disabled={chatStatus === "submitting" || chatStatus === "streaming"}><Sparkle size={15} weight="fill" /><span>{activeModel?.name ?? activeModelId}</span><CaretDown size={13} /></button>{modelPickerOpen && <div id="composer-model-menu" className="composer-model-popover"><strong>选择对话模型</strong><small>可直接切换所有已启用的供应商与模型</small><div className="composer-provider-list">{effectiveProviderCatalog.filter((provider) => provider.configured && provider.models.length).map((provider) => <section className="composer-provider-group" key={provider.id} aria-label={`${provider.name} 模型`}><header><span>{provider.name}</span><small>{credentialModeForProvider(provider.id) === "personal" && userProviderConfigs[provider.id]?.apiKey ? "个人密钥" : provider.sharedTest?.enabled ? "共享测试 · 用完即停" : "管理员配置"}</small></header>{provider.models.map((model) => <button key={model.id} className={provider.id === activeProviderId && provider.id === activeProviderId && model.id === activeModelId ? "selected" : ""} onClick={() => selectChatModel(provider.id, model.id)}><span>{model.name}<small>{model.description}</small></span>{provider.id === activeProviderId && model.id === activeModelId && <Check size={15} weight="bold" />}</button>)}</section>)}</div>{!effectiveProviderCatalog.some((provider) => provider.configured && provider.models.length) && <p>还没有可用模型，请先完成供应商配置。</p>}<button className="model-picker-settings" onClick={() => { setModelPickerOpen(false); setSettingsTab("model"); setOverlay("settings"); }}><GearSix size={14} />管理供应商与模型</button></div>}</div><span className="composer-keyboard-hint">{documentUploadProgress ? `正在解析 ${documentUploadProgress.current}/${documentUploadProgress.total}：${documentUploadProgress.name}` : "Enter 发送 · 文档会随对话一起消化"}</span></div><div className="composer-submit-actions"><input ref={documentUploadRef} className="visually-hidden" type="file" multiple accept=".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.html,.htm,.srt,.vtt,.xml,.yaml,.yml,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/*,application/json" onChange={(event) => { const input = event.currentTarget; void uploadConversationDocuments(input.files).finally(() => { input.value = ""; }); }} /><button className="document-upload-button" onClick={() => documentUploadRef.current?.click()} disabled={!active || chatStatus === "submitting" || chatStatus === "streaming" || Boolean(documentUploadProgress) || activeSourceDocuments.length >= 6} aria-label={documentUploadProgress ? "正在解析文档" : "上传文档作为对话上下文"} title="支持 PDF、DOCX、Markdown、网页/AI 对话导出和 SRT/VTT 字幕">{documentUploadProgress ? <ArrowClockwise className="spin" size={15} /> : <Paperclip size={15} />}<span>{documentUploadProgress ? "解析中" : "文档"}</span>{activeSourceDocuments.length > 0 && <b>{activeSourceDocuments.length}</b>}</button><button className={`send-button ${chatStatus === "submitting" || chatStatus === "streaming" ? "stop-button" : ""}`} onClick={chatStatus === "submitting" || chatStatus === "streaming" ? stopGenerating : sendMessage} disabled={chatStatus === "submitting" || chatStatus === "streaming" ? false : !draft.trim() || !active || Boolean(documentUploadProgress)} aria-label={chatStatus === "submitting" || chatStatus === "streaming" ? "停止生成" : "发送消息"}>{chatStatus === "submitting" || chatStatus === "streaming" ? <Stop size={15} weight="fill" /> : <PaperPlaneTilt size={17} weight="fill" />}</button></div></div>
          </div>
        </footer>
        </>}
      </section>

      {overlay === "libraries" && <section className={`library-manager-page library-manager-panel ${libraryManagerMode === "create" ? "first-run creation-mode" : "overview-mode"}`} aria-label="知识图谱管理页面">
        <header><div><BrandLogo variant="horizontal" className="workspace-brand-lockup library-manager-brand" alt="知径" size={92} priority /><h2>{libraryManagerMode === "create" ? "新建知识图谱" : "知识库"}</h2><p>{libraryManagerMode === "create" ? "输入一个感兴趣的主题，AI 会生成可编辑的初始知识图谱。" : "每个知识库都是一个独立学习空间，知识图谱、历史对话、归档与回收站互不混用。"}</p></div><div className="library-manager-header-actions">{libraryManagerMode === "create" ? graphGenerationStatus !== "generating" && <button className="secondary-button" onClick={() => { setLibraryManagerMode("list"); setLibraryEntryReason(null); }}><ArrowRight className="library-back-arrow" size={15} />返回知识库</button> : <><button ref={shareImportTriggerRef} className="secondary-button" onClick={openShareImport}><DownloadSimple size={15} />导入分享码</button><button className="primary-button" onClick={() => openLibraryCreation()}><Plus size={15} />新建知识图谱</button></>}<span className="internal-beta-badge">内测版</span></div></header>
        <div className="library-manager-body">
          <aside className="graph-create-panel">
            <div className="library-manager-mark"><KnowledgeLibraryIcon /><span><strong>创建知识库</strong><small>3 步生成初始图谱</small></span></div>
            {libraryEntryGuidance && !knowledgeLibraries.length && graphGenerationStatus !== "generating" && <div className="library-entry-guidance" role="status"><KnowledgeGraphNavIcon /><span><strong>{libraryEntryGuidance.title}</strong><small>{libraryEntryGuidance.detail}</small></span></div>}
            <ol className="graph-setup-steps" aria-label="知识图谱创建步骤"><li className={initialKnowledgeTopic.trim() ? "done" : "active"}><span>{initialKnowledgeTopic.trim() ? <Check size={12} weight="bold" /> : "1"}</span><div><strong>确定学习主题</strong><small>一句话就够了</small></div></li><li className={graphModelConfiguration ? "done" : initialKnowledgeTopic.trim() ? "active" : ""}><span>{graphModelConfiguration ? <Check size={12} weight="bold" /> : "2"}</span><div><strong>连接 AI 服务</strong><small>{graphModelConfiguration ? `${graphModelConfiguration.providerName} · ${graphModelConfiguration.modelName} · ${graphModelConfiguration.credentialMode === "admin" ? "管理员配置" : "个人配置"}` : "可使用管理员或个人配置"}</small></div></li><li className={graphGenerationStatus === "generating" ? "active" : ""}><span>3</span><div><strong>生成初始图谱</strong><small>8—12 个可编辑节点</small></div></li></ol>
            <label>你想学什么？<input value={initialKnowledgeTopic} onChange={(event) => { setInitialKnowledgeTopic(event.target.value); setGraphGenerationError(""); if (graphGenerationStatus === "error") setGraphGenerationStatus("idle"); }} onKeyDown={(event) => { if (event.key === "Enter" && graphModelConfiguration) void createKnowledgeLibrary(); }} placeholder="例如：AI Infra" aria-label="知识图谱主题" disabled={graphGenerationStatus === "generating"} /></label>
            <label>我希望学会 <small>可选</small><textarea value={initialKnowledgeGoal} onChange={(event) => { setInitialKnowledgeGoal(event.target.value); setGraphGenerationError(""); if (graphGenerationStatus === "error") setGraphGenerationStatus("idle"); }} placeholder="例如：能用核心原理分析真实决策" aria-label="知识图谱学习目标" disabled={graphGenerationStatus === "generating"} /></label>
            {graphModelConfiguration && <div className="graph-ai-service-summary" role="status"><span><ShieldCheck size={17} weight="fill" /></span><div><strong>AI 服务已就绪</strong><small>{graphModelConfiguration.providerName} · {graphModelConfiguration.modelName} · {graphModelConfiguration.credentialMode === "admin" ? "管理员配置，无需 API Key" : "个人配置"}</small></div><button onClick={enterLibrarySetupModelSettings} disabled={graphGenerationStatus === "generating"}>更换</button></div>}
            {!graphModelConfiguration ? <button className="primary-button library-create-button primary-sweep-action motion-sweep motion-sweep-primary" onClick={enterLibrarySetupModelSettings} disabled={!initialKnowledgeTopic.trim() || graphGenerationStatus === "generating"}><span><Key size={16} />下一步：选择 AI 服务</span></button> : <button className="primary-button library-create-button primary-sweep-action motion-sweep motion-sweep-primary" onClick={() => void createKnowledgeLibrary()} disabled={!initialKnowledgeTopic.trim() || graphGenerationStatus === "generating"}><span>{graphGenerationStatus === "generating" ? <ArrowClockwise className="spin" size={16} /> : <Sparkle size={16} weight="fill" />}{graphGenerationStatus === "generating" ? "AI 正在构建图谱…" : graphGenerationStatus === "error" ? "重新生成知识图谱" : "生成并进入知识图谱"}</span></button>}
            {graphGenerationStatus === "generating" && <div className="graph-generation-status" role="status" aria-live="polite"><span className="graph-generation-status-icon"><ArrowClockwise className="spin" size={16} /></span><span><strong>{activeGraphGenerationStage.title}</strong><small>{activeGraphGenerationStage.detail}</small><em>已等待 {graphGenerationElapsedSeconds} 秒 · 完成后会自动进入知识图谱</em></span></div>}
            {graphGenerationError && <div className="graph-generation-error" role="alert"><WarningCircle size={15} weight="fill" /><span><strong>这次没有生成完成</strong><small>{graphGenerationError}</small><em>主题和学习目标已保留，你可以重新生成，或先创建空白图谱。</em></span></div>}
            {graphGenerationStatus === "error" && <button className="create-blank-link" onClick={createBlankKnowledgeLibrary} disabled={!initialKnowledgeTopic.trim()}>暂不重试，先创建空白图谱</button>}
            <p><ShieldCheck size={14} />API Key 仅用于调用你选择的模型，不会写入图谱、对话或数据备份。</p>
          </aside>
          <main><div className="library-list-heading"><div><strong>我的知识库</strong><small>{knowledgeLibraries.length ? `${knowledgeLibraries.length} 个独立学习空间` : "还没有创建知识图谱"}</small></div>{activeKnowledgeLibrary && <span>当前：{activeKnowledgeLibrary.name}</span>}</div>{libraryManagerMode === "list" && !knowledgeLibraries.length && <section className="library-overview-empty" aria-labelledby="library-overview-empty-title"><span className="library-overview-empty-icon"><KnowledgeLibraryIcon /></span><div><span className="eyebrow">YOUR KNOWLEDGE SPACE</span><h3 id="library-overview-empty-title">创建第一个知识图谱</h3><p>从一个感兴趣的主题开始，AI 会生成初始节点、知识说明与学习要点；也可以一次载入两个经过开发验证的完整示例。</p><div className="library-overview-empty-actions"><button className="primary-button primary-sweep-action motion-sweep motion-sweep-primary" onClick={() => openLibraryCreation()}><span><Plus size={16} />新建第一个知识图谱</span></button><button className="secondary-button" onClick={createPresetKnowledgeLibraries}><Graph size={16} />载入预制示例</button></div></div></section>}<section className={`first-graph-preview ${graphGenerationStatus === "generating" ? "generating" : ""}`} aria-label={graphGenerationStatus === "generating" ? "知识图谱生成进度" : "即将生成的知识图谱"} aria-busy={graphGenerationStatus === "generating"}>{graphGenerationStatus === "generating" ? <><div className="generation-orbit" aria-hidden="true"><span /><span /><span /><KnowledgeGraphNavIcon /></div><div><span className="eyebrow">BUILDING YOUR MAP</span><h3>正在生成“{initialKnowledgeTopic.trim()}”知识图谱</h3><p>{activeGraphGenerationStage.detail}</p><div className="generation-progress-track" aria-hidden="true"><span style={{ width: `${activeGraphGenerationStage.progress}%` }} /></div><ol className="generation-stage-list">{graphGenerationStages.map((stage, index) => <li key={stage.title} className={index < activeGraphGenerationStageIndex ? "done" : index === activeGraphGenerationStageIndex ? "active" : ""}><span>{index < activeGraphGenerationStageIndex ? <Check size={11} weight="bold" /> : index + 1}</span>{stage.title}</li>)}</ol><small className="generation-wait-note">通常需要几十秒，较复杂的主题可能更久；请保持当前页面开启。</small></div></> : <><div className="first-graph-preview-icon"><KnowledgeGraphNavIcon /></div><div><span className="eyebrow">AI GENERATED MAP</span><h3>{initialKnowledgeTopic.trim() ? `正在为“${initialKnowledgeTopic.trim()}”准备地图` : "先有地图，再开始探索"}</h3><p>知径会把你的主题拆成清晰的学习分支，同时生成节点列表和学习要点。所有内容都可继续编辑。</p><ul><li><CheckCircle size={15} weight="fill" />中心主题与核心分支</li><li><CheckCircle size={15} weight="fill" />每个节点的概念说明</li><li><CheckCircle size={15} weight="fill" />可执行的学习要点</li></ul></div></>}</section>{renderKnowledgeLibraryCards()}</main>
        </div>
      </section>}

      {expandedLibrary && expandedLibrarySnapshot && <dialog open className="overlay library-graph-preview-overlay" onCancel={(event) => { event.preventDefault(); setExpandedLibraryId(null); }}>
        <section className="library-graph-preview-dialog" aria-labelledby="library-graph-preview-title">
          <header><div><span className="eyebrow"><KnowledgeGraphNavIcon />GRAPH PREVIEW</span><h2 id="library-graph-preview-title">{expandedLibrary.name} · 知识图谱</h2><p>放大浏览当前知识节点与关系结构。</p></div><button className="icon-button bordered" onClick={() => setExpandedLibraryId(null)} aria-label="关闭图谱预览"><X size={18} /></button></header>
          <div className="library-graph-preview-canvas"><KnowledgeGraphThumbnail nodes={expandedLibrarySnapshot.knowledgeNodes} importantNodeIds={expandedLibrarySnapshot.importantNodeIds} /></div>
          <footer><span>{expandedLibrarySnapshot.knowledgeNodes.filter((node) => !node.detached).length} 个知识点</span><button className="library-enter-button primary-sweep-action motion-sweep motion-sweep-primary" onClick={() => { setExpandedLibraryId(null); switchKnowledgeLibrary(expandedLibrary.id); }}><span>进入工作台<ArrowRight size={15} /></span></button></footer>
        </section>
      </dialog>}

      {sharingLibrary && sharingLibrarySnapshot && <dialog open className="overlay knowledge-share-overlay" onCancel={(event) => { event.preventDefault(); closeLibraryShare(); }}>
        <section className="small-dialog knowledge-share-dialog" aria-labelledby="knowledge-share-title" aria-busy={shareCodeStatus === "generating"}>
          <header><div className="knowledge-share-heading-icon"><ShareNetwork size={19} weight="fill" /></div><div><span className="eyebrow">SHARE KNOWLEDGE GRAPH</span><h2 id="knowledge-share-title">分享“{sharingLibrary.name}”</h2></div><button className="icon-button bordered" onClick={closeLibraryShare} aria-label="关闭分享窗口"><X size={18} /></button></header>
          <div className="knowledge-share-body">
            <section className="knowledge-share-summary" aria-label="分享内容摘要"><span><KnowledgeGraphNavIcon /></span><div><strong>{sharingLibrary.name}</strong><small>{sharingLibrarySnapshot.knowledgeNodes.filter((node) => !node.detached).length} 个知识点 · {Object.keys(sharingLibrarySnapshot.knowledgeDocuments).length} 张知识卡片</small></div></section>
            <div className="knowledge-share-privacy"><ShieldCheck size={18} weight="fill" /><span><strong>只分享知识成果</strong><small>分享码包含图谱结构与知识卡片，不包含历史对话、原始资料、问答记录和消化审计。</small></span></div>
            <label htmlFor="knowledge-share-code">知识图谱分享码</label>
            {shareCodeStatus === "generating" ? <div className="knowledge-share-loading" role="status"><ArrowClockwise className="spin" size={17} />正在压缩并校验知识图谱…</div> : <textarea ref={shareCodeRef} id="knowledge-share-code" value={shareCode} readOnly rows={5} spellCheck={false} aria-describedby="knowledge-share-code-help" />}
            <small id="knowledge-share-code-help" className="knowledge-share-help">将完整分享码发送给对方；对方在知径知识库页选择“导入分享码”即可创建独立副本。</small>
            {shareCodeError && <div className="knowledge-share-error" role="alert"><WarningCircle size={16} weight="fill" />{shareCodeError}</div>}
          </div>
          <footer><button className="secondary-button" onClick={() => void generateLibraryShareCode(sharingLibrary)} disabled={shareCodeStatus === "generating"}><ArrowClockwise size={14} />重新生成</button><button className="primary-button" onClick={() => void copyLibraryShareCode()} disabled={shareCodeStatus !== "ready" || !shareCode}>{shareCodeCopied ? <Check size={15} weight="bold" /> : <CopyActionIcon size={15} />}{shareCodeCopied ? "已复制" : "复制分享码"}</button></footer>
        </section>
      </dialog>}

      {shareImportOpen && <dialog open className="overlay knowledge-share-overlay" onCancel={(event) => { event.preventDefault(); closeShareImport(); }}>
        <section className="small-dialog knowledge-share-dialog knowledge-import-dialog" aria-labelledby="knowledge-import-title" aria-busy={shareImportStatus === "parsing"}>
          <header><div className="knowledge-share-heading-icon import"><DownloadSimple size={19} weight="bold" /></div><div><span className="eyebrow">IMPORT SHARED GRAPH</span><h2 id="knowledge-import-title">通过分享码导入</h2></div><button className="icon-button bordered" onClick={closeShareImport} aria-label="关闭导入窗口"><X size={18} /></button></header>
          <form className="knowledge-share-body" onSubmit={(event) => { event.preventDefault(); void previewSharedKnowledgeGraph(); }}>
            <label htmlFor="knowledge-import-code">知识图谱分享码</label>
            <textarea ref={shareImportCodeRef} id="knowledge-import-code" value={shareImportCode} onChange={(event) => { setShareImportCode(event.target.value); setShareImportStatus("idle"); setShareImportError(""); setShareImportPreview(null); }} rows={5} placeholder="粘贴以 ZJ1. 开头的完整分享码" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
            <small className="knowledge-share-help">解析只会预览内容，不会覆盖或修改你现有的知识库。</small>
            {shareImportStatus === "parsing" && <div className="knowledge-share-loading" role="status"><ArrowClockwise className="spin" size={17} />正在校验并解析分享码…</div>}
            {shareImportError && <div className="knowledge-share-error" role="alert"><WarningCircle size={16} weight="fill" />{shareImportError}</div>}
            {shareImportPreview && <section className="knowledge-import-preview" aria-label="待导入知识图谱预览"><span className="knowledge-import-preview-icon"><KnowledgeGraphNavIcon /></span><div><small>分享内容校验通过</small><strong>{shareImportPreview.graph.name}</strong><p>{shareImportPreview.graph.description || "该知识图谱没有填写简介。"}</p><dl><div><dt>知识点</dt><dd>{shareImportPreview.graph.knowledgeNodes.filter((node) => !node.detached).length}</dd></div><div><dt>关系</dt><dd>{shareImportPreview.graph.knowledgeNodes.reduce((count, node) => count + (node.primaryParentId ? 1 : 0) + node.additionalParentIds.length, 0)}</dd></div><div><dt>知识卡片</dt><dd>{Object.keys(shareImportPreview.graph.knowledgeDocuments).length}</dd></div></dl></div></section>}
          </form>
          <footer><button className="secondary-button" onClick={closeShareImport}>取消</button>{shareImportPreview ? <button className="primary-button" onClick={importSharedKnowledgeGraph}><DownloadSimple size={15} />导入为新知识图谱</button> : <button className="primary-button" onClick={() => void previewSharedKnowledgeGraph()} disabled={!shareImportCode.trim() || shareImportStatus === "parsing"}>{shareImportStatus === "parsing" ? <ArrowClockwise className="spin" size={15} /> : <ShieldCheck size={15} />}解析并预览</button>}</footer>
        </section>
      </dialog>}

      {overlay === "digest" && <dialog open className="overlay" onCancel={(event) => { event.preventDefault(); closeDigestPanel(); }}>
        <section className="digest-panel" aria-busy={digestPreviewStatus === "extracting"}>
          <header><span className="digest-header-icon"><Sparkle size={25} weight="fill" /></span><div><h2>消化知识来源 <span>· 候选审核</span></h2><p>从 {selectedDigestConversations.length} 个对话、{selectedDigestMessages} 条消息{selectedDigestDocuments.length ? `和 ${selectedDigestDocuments.length} 份关联文档` : ""}中整理图谱与知识卡片更新，逐条采纳、编辑或否决。</p></div><button className="icon-button" onClick={closeDigestPanel} aria-label="关闭消化面板"><X size={20} /></button></header>
          {digestPreviewStatus === "ready" && digestCandidates.length > 0 && <div className="review-progress"><div><span style={{ width: `${reviewedCount / digestCandidates.length * 100}%` }} /></div><p>已审核 {reviewedCount}/{digestCandidates.length}</p></div>}
          {digestPreviewStatus === "extracting" ? <div className="digest-runtime-state">
            <span className="digest-runtime-spinner"><Sparkle size={22} weight="fill" /></span>
            <strong>{activeDigestStage.title}</strong>
            <p>{activeDigestStage.detail} 这里只生成预览，不会直接修改知识库。</p>
            <div className="digest-runtime-progress" role="progressbar" aria-label="知识消化预计进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(activeDigestProgress)}><span style={{ width: `${activeDigestProgress}%` }} /></div>
            <div className="digest-runtime-progress-meta"><span>预计进度 {Math.round(activeDigestProgress)}%</span><span>已处理 {Math.floor(digestElapsedMilliseconds / 1000)} 秒</span></div>
            <ol className="digest-runtime-steps" aria-label="知识消化处理阶段">{digestExtractionStages.map((stage, index) => <li key={stage.title} className={index < activeDigestStageIndex ? "done" : index === activeDigestStageIndex ? "active" : ""}><span>{index < activeDigestStageIndex ? <Check size={11} weight="bold" /> : index + 1}</span><small>{stage.title.replace("正在", "")}</small></li>)}</ol>
            <div className="digest-runtime-model locked" role="status" aria-label={`本次消化模型 ${digestModelConfiguration?.providerName ?? ""} ${digestModelConfiguration?.modelName ?? ""}`}><ShieldCheck size={16} weight="fill" /><span><b>本次使用模型</b><small>{digestModelConfiguration?.providerName} · {digestModelConfiguration?.modelName} · 提炼开始后不可切换</small></span></div>
            {digestRetryCount > 0 && <div className="digest-runtime-retry" role="status"><ArrowClockwise className="spin" size={14} />模型服务刚才出现短暂波动，正在自动重试，不需要重新选择对话。</div>}
            <small className="digest-runtime-note">进度根据当前处理阶段与耗时估算；模型返回后会立即进入逐项审核。</small>
          </div>
            : digestPreviewStatus === "error" ? <div className="digest-runtime-state error"><WarningCircle size={28} /><strong>这次没有生成可审核结果</strong><p>{digestPreviewError}</p><div className="digest-error-actions"><button className="secondary-button" onClick={stopAndSwitchDigestModel}>切换消化模型</button><button className="primary-button" onClick={() => void startDigestReview()}>重新提炼</button></div></div>
              : <div className="digest-list">{digestCandidates.length ? <>
                {digestOrchestration?.framework === "openjiuwen" && digestOrchestration.runs.length > 0 && <section className="digest-agent-trace" role="status" aria-label="openJiuwen Agent 运行轨迹">
                  <div className="digest-agent-trace-heading"><span><TreeStructure size={17} weight="bold" /></span><div><strong>openJiuwen Agent 编排已完成</strong><small>真实工作流运行记录 · 不展示模型思维链或来源全文</small></div><b>已验证</b></div>
                  <ol><li className="done"><span><Check size={11} weight="bold" /></span><div><strong>来源准备</strong><small>切块与局部图谱召回</small></div></li><li className="done"><span><Check size={11} weight="bold" /></span><div><strong>WorkflowAgent</strong><small>openJiuwen {digestOrchestration.runs[0].frameworkVersion}</small></div></li><li className="done"><span><Check size={11} weight="bold" /></span><div><strong>知识抽取</strong><small>{digestOrchestration.runs.length} 次工作流 · {Math.round(digestOrchestration.runs.reduce((total, run) => total + run.durationMs, 0) / 100) / 10} 秒</small></div></li><li className="active"><span>4</span><div><strong>人工审核</strong><small>图谱写入前逐项确认</small></div></li></ol>
                </section>}
                <div className="digest-filter-bar" role="group" aria-label="筛选审核项">{([
                  ["all", "全部"], ["create_node", "新增节点"], ["update_node", "修改节点"], ["add_relation", "新增关联"], ["update_relation", "修改关联"], ["destructive", "删除或合并"],
                ] as const).map(([id, label]) => <button key={id} className={digestCandidateFilter === id ? "active" : ""} aria-pressed={digestCandidateFilter === id} onClick={() => setDigestCandidateFilter(id)}>{label}<b>{digestFilterCounts[id]}</b></button>)}<button className="digest-filter-select-all" aria-pressed={allFilteredDigestCandidatesSelected} onClick={toggleSelectAllFilteredDigestCandidates}><Check size={14} weight="bold" />{allFilteredDigestCandidatesSelected ? "取消全选" : "全选"}</button></div>
                <AnimatePresence initial={false}>{selectedDigestCandidateIds.length > 0 && <motion.div className="digest-batch-toolbar" role="toolbar" aria-label="批量审核操作" initial={prefersReducedMotion ? false : { opacity: 0, y: -8, scale: .985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: .985 }} transition={{ duration: .18 }}>
                  <span className="digest-batch-icon"><Check size={15} weight="bold" /></span><span className="digest-batch-copy"><strong>已选择 {selectedDigestCandidateIds.length} 项</strong><small>采纳项进入本次写入清单；否决项不会执行</small></span>
                  <div><button className="batch-accept" onClick={() => applyBatchDigestDecision("accept")}><CheckCircle size={15} weight="fill" />批量采纳</button><button className="batch-reject" onClick={() => applyBatchDigestDecision("reject")}><X size={15} weight="bold" />批量否决</button><button className="batch-clear" onClick={() => setSelectedDigestCandidateIds([])}>取消选择</button></div>
                </motion.div>}</AnimatePresence>
                {filteredDigestCandidates.length ? <>
                  {filteredDigestCandidates.some((candidate) => candidate.operation === "create_node" || candidate.operation === "update_document") && <div className="digest-section-heading"><h3>待写入的节点与知识卡片</h3><span>已采纳 {acceptedCount} 项</span></div>}{filteredDigestCandidates.filter((candidate) => candidate.operation === "create_node" || candidate.operation === "update_document").map((card) => <DigestCard key={card.id} card={card} sourceLabels={digestSourceLabels} destination={knowledgeNodes.find((node) => node.id === (card.targetNodeId ?? card.parentNodeId))?.title ?? (card.operation === "create_node" ? "建议父级待审核" : "当前知识库")} nodeTitle={digestTitleDrafts[card.id] ?? card.nodeTitle ?? knowledgeNodes.find((node) => node.id === card.targetNodeId)?.title ?? ""} decision={decisions[card.id]} draft={digestDrafts[card.id] ?? ""} selected={selectedDigestCandidateIdSet.has(card.id)} onToggleSelected={() => toggleDigestCandidateSelection(card.id)} onCompleteEdit={(nodeTitle, summary) => completeDigestEdit(card.id, nodeTitle, summary)} onDecision={(decision) => updateDigestDecision(card.id, decision)} onOpenDocumentEvidence={(documentId, start, quote) => { const document = sourceDocuments.find((item) => item.id === documentId); if (document) setDocumentEvidenceViewer({ documentId, locatorLabel: documentEvidenceLocator(document.content, start, quote).label, quote }); }} />)}
                  {filteredDigestCandidates.some((candidate) => candidate.operation === "add_relation" || candidate.operation === "move_node") && <h3>待应用的图谱结构变更</h3>}{filteredDigestCandidates.filter((candidate) => candidate.operation === "add_relation" || candidate.operation === "move_node").map((card) => <DigestCard key={card.id} card={card} sourceLabels={digestSourceLabels} destination={knowledgeNodes.find((node) => node.id === (card.parentNodeId ?? card.relatedNodeId))?.title ?? "新知识节点"} nodeTitle="" decision={decisions[card.id]} draft={digestDrafts[card.id] ?? ""} selected={selectedDigestCandidateIdSet.has(card.id)} onToggleSelected={() => toggleDigestCandidateSelection(card.id)} onCompleteEdit={() => undefined} onDecision={(decision) => updateDigestDecision(card.id, decision)} onOpenDocumentEvidence={(documentId, start, quote) => { const document = sourceDocuments.find((item) => item.id === documentId); if (document) setDocumentEvidenceViewer({ documentId, locatorLabel: documentEvidenceLocator(document.content, start, quote).label, quote }); }} />)}
                  {filteredDigestCandidates.some((candidate) => candidate.operation === "delete_node" || candidate.operation === "remove_relation" || candidate.operation === "merge_node") && <div className="digest-destructive-heading"><WarningCircle size={17} weight="fill" /><span><strong>破坏性变更</strong><small>仅在来源明确纠正、撤回或判定重复时生成；默认不采纳，并需要最终二次确认。</small></span></div>}{filteredDigestCandidates.filter((candidate) => candidate.operation === "delete_node" || candidate.operation === "remove_relation" || candidate.operation === "merge_node").map((card) => <DigestCard key={card.id} card={card} sourceLabels={digestSourceLabels} destination={knowledgeNodes.find((node) => node.id === (card.mergeIntoNodeId ?? card.relatedNodeId ?? card.targetNodeId))?.title ?? "当前知识库"} nodeTitle="" decision={decisions[card.id]} draft={digestDrafts[card.id] ?? ""} selected={selectedDigestCandidateIdSet.has(card.id)} onToggleSelected={() => toggleDigestCandidateSelection(card.id)} onCompleteEdit={() => undefined} onDecision={(decision) => updateDigestDecision(card.id, decision)} onOpenDocumentEvidence={(documentId, start, quote) => { const document = sourceDocuments.find((item) => item.id === documentId); if (document) setDocumentEvidenceViewer({ documentId, locatorLabel: documentEvidenceLocator(document.content, start, quote).label, quote }); }} />)}
                </> : <div className="digest-filter-empty"><MagnifyingGlass size={19} /><strong>这个分类暂时没有审核项</strong><p>可以切换到其他分类或查看全部结果。</p></div>}
              </> : <div className="digest-runtime-state"><CheckCircle size={28} /><strong>没有发现值得写入的新知识</strong><p>所选对话可能以寒暄、操作过程或已有内容为主。知识图谱没有发生变化。</p></div>}</div>}
          <footer><div>{digestPreviewStatus === "ready" ? "采纳项会进入本次写入清单；结束审核时，尚未处理的候选将自动丢弃。" : digestPreviewStatus === "extracting" ? "任务会保存在当前知识库；刷新时会明确标记为中断，不会误写图谱。" : "生成阶段不会修改图谱，也不会归档对话。"}</div><div><button className="secondary-button" onClick={digestPreviewStatus === "extracting" ? cancelDigestExtraction : closeDigestPanel}>{digestPreviewStatus === "extracting" ? <><Stop size={15} weight="fill" />停止提炼</> : "取消"}</button>{digestPreviewStatus === "ready" && <button className="digest-footer-accept-all" onClick={acceptAllDigestCandidates} disabled={acceptedCount === digestCandidates.length}><CheckCircle size={15} weight="fill" />{acceptedCount === digestCandidates.length ? "已全部采纳" : "全部采纳"}</button>}{digestPreviewStatus === "ready" && <button className="primary-button" onClick={requestDigestCommitConfirmation}><CheckCircle size={16} weight="fill" />完成审核</button>}</div></footer>
        </section>
      </dialog>}

      {digestCommitConfirmOpen && <dialog open className="overlay confirmation-overlay" onCancel={(event) => { event.preventDefault(); setDigestCommitConfirmOpen(false); setDigestCommitFromCancel(false); setDigestDestructiveConfirmed(false); }}><section className={`small-dialog digest-commit-confirmation ${acceptedDestructiveCount ? "has-destructive" : ""}`} role="alertdialog" aria-labelledby="digest-commit-title" aria-describedby="digest-commit-description"><header><div className="confirmation-icon">{acceptedDestructiveCount ? <WarningCircle size={19} weight="fill" /> : <CheckCircle size={19} weight="fill" />}</div><div><span className="eyebrow">FINAL REVIEW</span><h2 id="digest-commit-title">{acceptedDestructiveCount ? "确认执行包含删除或合并的变更？" : digestCommitFromCancel ? "写入已采纳项并结束审核？" : "确认写入本次知识变更？"}</h2></div></header><p id="digest-commit-description">{digestCommitFromCancel ? "你已结束当前审核。未处理的候选已视为放弃，以下已采纳操作仍会写入当前知识图谱：" : "AI 只生成了候选。以下是你已采纳、即将写入当前知识图谱的操作："}</p><div className="digest-commit-summary"><span><strong>{acceptedDigestSummary.createNode}</strong>新增节点</span><span><strong>{acceptedDigestSummary.updateDocument}</strong>更新知识卡片</span><span><strong>{acceptedDigestSummary.addRelation}</strong>新增关系</span><span><strong>{acceptedDigestSummary.moveNode}</strong>调整层级</span>{acceptedDigestSummary.mergeNode > 0 && <span className="destructive"><strong>{acceptedDigestSummary.mergeNode}</strong>合并节点</span>}{acceptedDigestSummary.removeRelation > 0 && <span className="destructive"><strong>{acceptedDigestSummary.removeRelation}</strong>移除关系</span>}{acceptedDigestSummary.deleteNode > 0 && <span className="destructive"><strong>{acceptedDigestSummary.deleteNode}</strong>删除节点</span>}</div>{acceptedDestructiveCount > 0 && <div className="digest-destructive-ack"><input id="digest-destructive-confirmed" type="checkbox" aria-label="我已核对破坏性变更及影响范围" checked={digestDestructiveConfirmed} onChange={(event) => setDigestDestructiveConfirmed(event.target.checked)} /><label htmlFor="digest-destructive-confirmed"><strong>我已核对破坏性变更及影响范围</strong><small>删除只移除当前节点并上移下级；合并会把知识卡片、关系与来源迁移到保留节点。</small></label></div>}<small>确认后只执行已采纳项；否决和未处理项都不会写入。</small><footer><button className="secondary-button" onClick={() => { setDigestCommitConfirmOpen(false); setDigestCommitFromCancel(false); setDigestDestructiveConfirmed(false); }}>返回继续审核</button><button className={acceptedDestructiveCount ? "danger-confirm-button" : "primary-button"} onClick={confirmDigest} disabled={acceptedDestructiveCount > 0 && !digestDestructiveConfirmed}><CheckCircle size={15} weight="fill" />{acceptedDestructiveCount ? "确认并执行变更" : digestCommitFromCancel ? "写入已采纳项并退出" : "最终确认写入"}</button></footer></section></dialog>}

      {overlay === "graph" && <dialog open className="overlay" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOverlay(null); } }} onCancel={(event) => { event.preventDefault(); setOverlay(null); }}>
        <section className="graph-dialog">
          <header><div><span className="eyebrow"><Graph size={14} />MIND MAP</span><h2>{activeKnowledgeLibrary?.name ?? "知识图谱"} · 知识思维导图</h2><p>{digestGraphReview ? "正在复核本次消化变更；完成或撤销后可继续编辑图谱。" : "悬停查看释义；单击聚焦，右键编辑节点或连线，拖动边缘箭头调整图谱。"}</p></div><div className="graph-header-actions"><span className={`save-state ${saveStatus}`}>{saveStatus === "saving" ? "保存中…" : saveStatus === "error" ? "保存失败" : "已保存"}</span><button className="history-action" onClick={runUndo} disabled={!canUndo || Boolean(digestGraphReview)} aria-label="撤销上一步"><ArrowCounterClockwise size={15} /></button><button className="history-action" onClick={runRedo} disabled={!canRedo || Boolean(digestGraphReview)} aria-label="重做上一步"><ArrowClockwise size={15} /></button><button className="secondary-button" onClick={arrangeKnowledgeGraph} disabled={Boolean(digestGraphReview)}><TreeStructure size={15} />一键整理</button><button className="graph-close-button" onClick={() => setOverlay(null)} aria-label="退出知识图谱全屏"><X size={16} />退出全屏</button></div></header>
          <KnowledgeGraph nodes={knowledgeNodes} documents={knowledgeDocuments} importantNodeIds={importantNodeIds} onToggleImportant={toggleImportantNode} onOpenDetail={(id) => openKnowledgeDetail(id, true)} onUpdateNode={updateKnowledgeNode} onMoveNode={moveKnowledgeNode} onConnectNodes={connectKnowledgeNodes} onDisconnectNodes={disconnectKnowledgeNodes} onMakePrimary={makeKnowledgeRelationshipPrimary} onCreateNode={createBlankKnowledgeNode} onDeleteNode={deleteKnowledgeNode} digestReview={digestGraphReview} onFinishDigestReview={() => setDigestGraphReview(null)} onUndoDigestReview={undoLatestDigestAudit} arrangeRevision={graphArrangeRevision} expanded />
          <footer><span><i className="legend-line primary" />主要层级（可选中）</span><span><i className="legend-line related animated" />跨主题关联（可选中）</span><small>{connectedKnowledgeNodes.length} 个已连接节点{knowledgeNodes.length > connectedKnowledgeNodes.length ? ` · ${knowledgeNodes.length - connectedKnowledgeNodes.length} 个空白节点` : ""} · 选中连线后按 Delete 删除 · 悬停释义 · 右键编辑</small></footer>
        </section>
      </dialog>}
      {pendingDeleteNode && <dialog open className="overlay confirmation-overlay" onCancel={(event) => { event.preventDefault(); setPendingNodeDeleteId(null); }}>
        <section className="small-dialog destructive-confirmation" role="alertdialog" aria-labelledby="delete-node-title" aria-describedby="delete-node-description">
          <header><div className="confirmation-icon"><Trash size={19} /></div><div><span className="eyebrow">DELETE KNOWLEDGE</span><h2 id="delete-node-title">删除知识节点？</h2></div></header>
          <p id="delete-node-description">将删除“{pendingDeleteNode.title}”{pendingDeleteNodeIds.length > 1 ? `及其 ${pendingDeleteNodeIds.length - 1} 个下级知识点` : ""}，同时移除相关连线、星标和会话标签。</p>
          <small>此操作可以使用顶部的撤销按钮恢复。</small>
          <footer><button className="secondary-button" onClick={() => setPendingNodeDeleteId(null)}>取消</button><button className="danger-confirm-button" onClick={confirmDeleteKnowledgeNode}><Trash size={14} />确认删除</button></footer>
        </section>
      </dialog>}

      {overlay === "detail" && detailNode && <KnowledgeDetailPanel node={detailNode} path={detailPath} relatedNodes={detailRelatedNodes} liveConversations={detailLiveConversations} archivedConversations={detailArchivedConversations} sourceDocuments={detailSourceDocuments} description={knowledgeDocuments[detailNode.id]?.summary ?? knowledgeDescriptions[detailNode.id] ?? `“${detailNode.title}”是当前知识体系中的第 ${detailNode.depth + 1} 层知识点，可继续通过关联对话和文档补充定义、案例和来源。`} content={knowledgeDocuments[detailNode.id]} knowledgeDocuments={knowledgeDocuments} mediaScope={{ accountId: localAccount.id, libraryId: activeKnowledgeLibraryId || "legacy-library" }} visionConfiguration={visionModelConfiguration} focusAssetId={detailFocusAssetId} onAttachImages={(files) => attachKnowledgeCardImages(detailNode.id, files)} onUpdateImage={(assetId, changes) => updateKnowledgeCardImage(detailNode.id, assetId, changes)} onRemoveImage={(assetId) => removeKnowledgeCardImage(detailNode.id, assetId)} onApplyVisualMediaReview={applyVisualMediaReview} onClose={closeKnowledgeDetail} onShowInGraph={showKnowledgeGraphFromDetail} onAskKnowledge={askAboutKnowledgeFromDetail} onOpenNode={(id) => openKnowledgeDetail(id, detailReturnToGraph)} onOpenConversation={(id) => { selectConversation(id); setOverlay(null); setDetailNodeId(null); setDetailFocusAssetId(null); window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`); }} />}
      {documentImageReviewId && (() => {
        const document = sourceDocuments.find((item) => item.id === documentImageReviewId);
        return document ? <DocumentImageReviewDialog
          key={document.id}
          document={document}
          nodes={orderKnowledgeNodes(knowledgeNodes.filter((node) => !node.detached))}
          scope={{ accountId: localAccount.id, libraryId: activeKnowledgeLibraryId || "legacy-library" }}
          onConfirm={(decisions) => applyDocumentImageReview(document.id, decisions)}
          onClose={() => setDocumentImageReviewId(null)}
        /> : null;
      })()}
      {documentEvidenceViewer && (() => { const document = sourceDocuments.find((item) => item.id === documentEvidenceViewer.documentId); return document ? <DocumentEvidenceViewer key={`${document.id}:${documentEvidenceViewer.locatorLabel ?? ""}:${documentEvidenceViewer.quote ?? ""}`} document={document} locatorLabel={documentEvidenceViewer.locatorLabel} quote={documentEvidenceViewer.quote} onClose={() => setDocumentEvidenceViewer(null)} /> : null; })()}

      {overlay === "sources" && <dialog open className="overlay" onCancel={(event) => { event.preventDefault(); setOverlay(null); }}><section className="source-center-panel" aria-labelledby="source-center-title">
        <header><div><span className="eyebrow"><FileText size={14} />KNOWLEDGE SOURCES</span><h2 id="source-center-title">知识来源中心</h2><p>当前知识库：<strong>{activeKnowledgeLibrary?.name ?? "未选择"}</strong> · 所有材料按来源保留定位与处理记录，查看不会修改知识图谱。</p></div><button className="icon-button bordered" onClick={() => setOverlay(null)} aria-label="关闭知识来源中心"><X size={18} /></button></header>
        <div className="source-center-stats" aria-label="知识来源统计"><span><strong>{sourceCenterStats.total}</strong><small>来源</small></span><span><strong>{sourceCenterStats.fragments}</strong><small>可定位片段</small></span><span><strong>{sourceCenterStats.media}</strong><small>图片引用</small></span><span><strong>{sourceCenterStats.knowledgeCards}</strong><small>关联知识卡片</small></span></div>
        <div className="source-center-toolbar">
          <div className="source-center-tabs" role="tablist" aria-label="来源类型筛选">{([
            ["all", "全部", sourceDocuments.length],
            ["document", "文档与网页", sourceDocuments.filter((document) => sourceKindFilter(document) === "document").length],
            ["conversation", "智能体对话", sourceDocuments.filter((document) => sourceKindFilter(document) === "conversation").length],
            ["video", "字幕转写", sourceDocuments.filter((document) => sourceKindFilter(document) === "video").length],
          ] as [SourceCenterFilter, string, number][]).map(([id, label, count]) => <button key={id} role="tab" aria-selected={sourceCenterFilter === id} className={sourceCenterFilter === id ? "active" : ""} onClick={() => setSourceCenterFilter(id)}>{label}<b>{count}</b></button>)}</div>
          <label className="search-field source-center-search"><MagnifyingGlass size={15} /><input value={sourceCenterQuery} onChange={(event) => setSourceCenterQuery(event.target.value)} placeholder="搜索来源标题或正文" aria-label="搜索知识来源" />{sourceCenterQuery && <button onClick={() => setSourceCenterQuery("")} aria-label="清空来源搜索"><X size={13} /></button>}</label>
        </div>
        <div className="source-center-list">{filteredSourceDocuments.map((document) => {
          const linkedConversations = conversations.filter((conversation) => conversation.documentIds?.includes(document.id));
          const linkedCards = Object.entries(knowledgeDocuments).filter(([, card]) => card.sourceDocumentIds?.includes(document.id));
          const pendingImages = document.embeddedImages?.filter((image) => image.status === "pending-review").length ?? 0;
          return <article className="source-center-card" key={document.id}>
            <span className={`source-center-card-icon ${sourceKindFilter(document)}`}><FileText size={19} weight="duotone" /></span>
            <div className="source-center-card-copy"><div><span className="source-kind-badge">{sourceKindLabel(document)}</span>{document.retainedInLibrary && <span className="source-state-badge retained">知识库归档</span>}{document.ocr && <span className="source-state-badge">快速 OCR</span>}{pendingImages > 0 && <span className="source-state-badge review">{pendingImages} 张图片待审核</span>}</div><strong>{document.name}</strong><p>{sourceDocumentSummary(document)}</p><small>{document.processorVersion ? `处理器 ${document.processorVersion}` : "兼容旧版来源"}{document.contentHash ? ` · 哈希 ${document.contentHash.slice(0, 10)}` : ""}</small></div>
            <dl><div><dt>关联对话</dt><dd>{linkedConversations.length}</dd></div><div><dt>知识卡片</dt><dd>{linkedCards.length}</dd></div><div><dt>定位片段</dt><dd>{document.fragments?.length ?? document.paragraphCount ?? document.pageCount ?? 1}</dd></div></dl>
            <div className="source-center-card-actions">{pendingImages > 0 && <button onClick={() => { setOverlay(null); setDocumentImageReviewId(document.id); }}><ImageSquare size={14} />审核图片</button>}<button onClick={() => { setOverlay(null); setSourceDetailId(document.id); }}><ShareNetwork size={14} />关联详情</button><button className="primary" onClick={() => { setOverlay(null); setDocumentEvidenceViewer({ documentId: document.id }); }}><Eye size={14} />查看原文</button><button className="danger" onClick={() => setPendingSourceRemovalId(document.id)} aria-label={`从知识库移除 ${document.name}`}><Trash size={14} /></button></div>
          </article>;
        })}{!filteredSourceDocuments.length && <div className="source-center-empty"><FileText size={28} /><strong>{sourceDocuments.length ? "没有匹配的知识来源" : "还没有归档知识来源"}</strong><p>{sourceDocuments.length ? "可以切换来源类型或修改搜索词。" : "在对话输入框上传文档、网页导出、智能体对话或字幕文件后，会集中显示在这里。"}</p></div>}</div>
      </section></dialog>}

      {sourceDetailDocument && <dialog open className="overlay" onCancel={(event) => { event.preventDefault(); setSourceDetailId(null); }}><section className="source-detail-panel" aria-labelledby="source-detail-title">
        <header><div><span className="eyebrow"><ShareNetwork size={14} />SOURCE TRACE</span><h2 id="source-detail-title">{sourceDetailDocument.name}</h2><p>{sourceKindLabel(sourceDetailDocument)} · {sourceDocumentSummary(sourceDetailDocument)}</p></div><button className="icon-button bordered" onClick={() => setSourceDetailId(null)} aria-label="关闭来源详情"><X size={18} /></button></header>
        <div className="source-detail-overview"><span><strong>{sourceDetailDocument.fragments?.length ?? sourceDetailDocument.paragraphCount ?? sourceDetailDocument.pageCount ?? 1}</strong><small>可定位片段</small></span><span><strong>{sourceDetailConversations.length}</strong><small>关联对话</small></span><span><strong>{sourceDetailKnowledgeCards.length}</strong><small>关联知识卡片</small></span><span><strong>{(sourceDetailDocument.embeddedImages?.length ?? 0) + (sourceDetailDocument.externalMediaRefs?.length ?? 0)}</strong><small>图片引用</small></span></div>
        <div className="source-detail-content">
          <section className="source-detail-trace"><header><div><strong>来源追踪</strong><small>内容哈希与处理版本用于识别重复材料和解析差异。</small></div><button onClick={() => { setSourceDetailId(null); setDocumentEvidenceViewer({ documentId: sourceDetailDocument.id }); }}><Eye size={14} />查看完整原文</button></header><dl><div><dt>处理器</dt><dd>{sourceDetailDocument.processorVersion ?? "兼容旧版来源"}</dd></div><div><dt>内容哈希</dt><dd>{sourceDetailDocument.contentHash?.slice(0, 20) ?? "旧来源未记录"}</dd></div><div><dt>归档时间</dt><dd>{new Date(sourceDetailDocument.uploadedAt).toLocaleString("zh-CN", { hour12: false })}</dd></div></dl></section>
          <div className="source-detail-links">
            <section><header><strong>关联知识卡片</strong><small>{sourceDetailKnowledgeCards.length ? "进入卡片可核对已沉淀内容" : "尚未沉淀到知识卡片"}</small></header><div>{sourceDetailKnowledgeCards.map(({ node, card }) => <button key={node.id} onClick={() => { setSourceDetailId(null); openKnowledgeDetail(node.id); }}><span><BookOpenText size={16} /></span><div><strong>{node.title}</strong><small>{card.summary || "知识卡片"}</small></div><ArrowRight size={14} /></button>)}{!sourceDetailKnowledgeCards.length && <p>完成知识消化并采纳候选后，关联节点会显示在这里。</p>}</div></section>
            <section><header><strong>关联对话</strong><small>{sourceDetailConversations.length ? "打开上传或引用了该来源的对话" : "当前没有对话引用"}</small></header><div>{sourceDetailConversations.map((conversation) => <button key={conversation.id} onClick={() => { selectConversation(conversation.id); setSourceDetailId(null); }}><span><ChatCircleDots size={16} /></span><div><strong>{conversation.title}</strong><small>{conversation.messages.length} 条消息</small></div><ArrowRight size={14} /></button>)}{!sourceDetailConversations.length && <p>来源已经独立归档，不依赖某个对话继续保存。</p>}</div></section>
          </div>
          <section className="source-detail-fragments"><header><div><strong>可定位原文片段</strong><small>片段参与提炼时仍会回指同一原文位置。</small></div><b>{sourceDetailDocument.fragments?.length ?? 0}</b></header><div>{sourceDetailDocument.fragments?.slice(0, 12).map((fragment) => <button key={fragment.id} onClick={() => { setSourceDetailId(null); setDocumentEvidenceViewer({ documentId: sourceDetailDocument.id, locatorLabel: fragment.locator.label, quote: fragment.content }); }}><span>{fragment.locator.label}</span><p>{fragment.content}</p><Eye size={14} /></button>)}{!sourceDetailDocument.fragments?.length && <p className="source-detail-empty">旧来源没有片段级索引，仍可查看完整原文。</p>}</div>{(sourceDetailDocument.fragments?.length ?? 0) > 12 && <small>当前展示前 12 个片段；完整内容请进入原文查看器。</small>}</section>
        </div>
        <footer><button className="secondary-button" onClick={() => { setSourceDetailId(null); setOverlay("sources"); }}>返回来源中心</button><button className="primary-button" onClick={() => { setSourceDetailId(null); setDocumentEvidenceViewer({ documentId: sourceDetailDocument.id }); }}><Eye size={15} />核验原文</button></footer>
      </section></dialog>}

      {pendingSourceRemoval && pendingSourceRemovalImpact && <dialog open className="overlay confirmation-overlay" onCancel={(event) => { event.preventDefault(); setPendingSourceRemovalId(null); }}><section className="small-dialog source-removal-confirmation" role="alertdialog" aria-labelledby="source-removal-title" aria-describedby="source-removal-description"><header><div className="confirmation-icon"><Trash size={19} /></div><div><span className="eyebrow">REMOVE SOURCE</span><h2 id="source-removal-title">从知识库移除这份来源？</h2></div></header><p id="source-removal-description">将移除“{pendingSourceRemoval.name}”及其原文定位，并解除以下来源关联：</p><div className="source-removal-impact"><span><strong>{pendingSourceRemovalImpact.conversations}</strong>个对话</span><span><strong>{pendingSourceRemovalImpact.knowledgeCards}</strong>张知识卡片</span><span><strong>{pendingSourceRemovalImpact.media}</strong>张来源图片</span></div><div className="source-removal-safety"><ShieldCheck size={17} weight="fill" /><span><strong>已写入的知识内容不会删除</strong><small>知识卡片正文和已采纳图片会保留；没有其他引用的原图进入 30 天延迟回收。此操作可撤销。</small></span></div><footer><button className="secondary-button" onClick={() => setPendingSourceRemovalId(null)}>取消</button><button className="danger-confirm-button" onClick={removeKnowledgeSourceFromLibrary}><Trash size={14} />确认移除来源</button></footer></section></dialog>}

      {overlay === "archive" && <dialog open className="overlay" onCancel={(event) => { event.preventDefault(); setOverlay(null); }}><section className="archive-panel conversation-manager">
        <header><div><span className="eyebrow"><Archive size={14} />CONVERSATION LIBRARY</span><h2>对话管理</h2><p>当前知识库：<strong>{activeKnowledgeLibrary?.name ?? "未选择"}</strong> · 归档用于长期保存并继续作为知识来源；回收站内容不参与知识检索。</p></div><button className="icon-button bordered" onClick={() => setOverlay(null)} aria-label="关闭对话管理"><X size={18} /></button></header>
        <div className="conversation-manager-toolbar">
          <div className="conversation-manager-tabs" role="tablist" aria-label="对话管理分类"><button role="tab" aria-selected={conversationManagerTab === "archive"} className={conversationManagerTab === "archive" ? "active" : ""} onClick={() => setConversationManagerTab("archive")}><Archive size={14} />归档 <b>{archivedCount}</b></button><button role="tab" aria-selected={conversationManagerTab === "trash"} className={conversationManagerTab === "trash" ? "active" : ""} onClick={() => setConversationManagerTab("trash")}><Trash size={14} />回收站 <b>{trashedCount}</b></button></div>
          <label className="search-field manager-search"><MagnifyingGlass size={15} /><input value={conversationManagerQuery} onChange={(event) => setConversationManagerQuery(event.target.value)} placeholder="搜索标题或消息" />{conversationManagerQuery && <button onClick={() => setConversationManagerQuery("")} aria-label="清空管理搜索"><X size={13} /></button>}</label>
          {conversationManagerTab === "trash" && trashedCount > 0 && <button className="empty-trash-button" onClick={() => setConversationRemoval({ mode: "empty-trash" })}><Trash size={14} />清空回收站</button>}
        </div>
        <div className="archive-page-list">{managedConversationItems.map((conversation) => <article key={conversation.id} className={`archive-conversation-card ${conversation.trashedAt ? "trashed" : ""}`}><div className="archive-card-heading"><span className="archive-card-icon">{conversation.trashedAt ? <Trash size={17} /> : <Archive size={17} />}</span><div><strong>{conversation.title}</strong><small>{conversation.messages.length} 条消息 · {conversation.tags.length} 个知识点 · {conversation.trashedAt ? "可恢复" : conversation.updatedAt}</small></div><div className="archive-card-actions">{conversation.trashedAt ? <><button onClick={() => restoreTrashedConversation(conversation.id)}>恢复</button><button className="danger" onClick={() => requestPermanentConversationDelete(conversation.id)}>永久删除</button></> : <><button onClick={() => restoreConversation(conversation.id)}>恢复</button><button className="danger" onClick={() => moveConversationToTrash(conversation.id)}>移至回收站</button></>}</div></div><div className="archive-card-messages">{conversation.messages.map((message) => <div key={message.id}><b>{message.role === "user" ? "你" : "知径 AI"}</b><p>{message.text}</p></div>)}</div></article>)}{!managedConversationItems.length && <div className="archive-empty">{conversationManagerTab === "archive" ? <Archive size={28} /> : <Trash size={28} />}<strong>{normalizedManagerQuery ? "没有匹配的对话" : conversationManagerTab === "archive" ? "还没有归档对话" : "回收站为空"}</strong><p>{normalizedManagerQuery ? "试试搜索对话标题或正文中的其他关键词。" : conversationManagerTab === "archive" ? "完成消化或手动归档后，对话会出现在这里。" : "从历史列表删除的对话会暂存在这里。"}</p></div>}</div>
      </section></dialog>}

      {conversationRename && <dialog open className="overlay confirmation-overlay" onCancel={(event) => { event.preventDefault(); setConversationRename(null); }}><form className="small-dialog conversation-rename-dialog" onSubmit={(event) => { event.preventDefault(); saveConversationRename(); }}><header><div className="confirmation-icon neutral"><PencilSimple size={19} /></div><div><span className="eyebrow">RENAME CONVERSATION</span><h2>重命名对话</h2></div></header><label>对话名称<input ref={conversationRenameInputRef} value={conversationRename.draft} onChange={(event) => setConversationRename((state) => state ? { ...state, draft: event.target.value } : null)} /></label><footer><button type="button" className="secondary-button" onClick={() => setConversationRename(null)}>取消</button><button type="submit" className="primary-button" disabled={!conversationRename.draft.trim()}><Check size={14} />保存</button></footer></form></dialog>}

      {conversationRemoval && (conversationRemoval.mode === "empty-trash" || removalConversation) && <dialog open className="overlay confirmation-overlay" onCancel={(event) => { event.preventDefault(); setConversationRemoval(null); }}><section className="small-dialog destructive-confirmation" role="alertdialog" aria-labelledby="remove-conversation-title" aria-describedby="remove-conversation-description"><header><div className="confirmation-icon"><Trash size={19} /></div><div><span className="eyebrow">PERMANENT DELETE</span><h2 id="remove-conversation-title">{conversationRemoval.mode === "empty-trash" ? "清空回收站？" : "永久删除对话？"}</h2></div></header><p id="remove-conversation-description">{conversationRemoval.mode === "empty-trash" ? `将永久删除回收站中的 ${trashedCount} 个对话。` : `将永久删除“${removalConversation?.title}”。`}</p><small>永久删除后，对话内容和知识来源引用将无法通过回收站恢复。</small><footer><button className="secondary-button" onClick={() => setConversationRemoval(null)}>取消</button><button className="danger-confirm-button" onClick={confirmConversationRemoval}><Trash size={14} />确认永久删除</button></footer></section></dialog>}

      {overlay === "settings" && <dialog open className="overlay" onCancel={(event) => { event.preventDefault(); closeSettings(); }}><section className={`settings-panel ${returnToLibrarySetup ? "library-setup-settings" : ""}`}>
        <aside><div className="settings-logo"><BrandLogo variant="horizontal" className="settings-logo-lockup" alt="知径" size={154} /></div><button className={settingsTab === "general" ? "active" : ""} onClick={() => setSettingsTab("general")}><GearSix size={17} />常规设置</button><button className={settingsTab === "model" ? "active" : ""} onClick={() => setSettingsTab("model")}><Key size={17} />模型与供应商</button><button className={settingsTab === "data" ? "active" : ""} onClick={() => setSettingsTab("data")}><HardDrives size={17} />数据管理</button><small>归档对话请从左侧“归档”进入</small></aside>
        <div className="settings-content"><header><div><span className="eyebrow">WORKSPACE SETTINGS</span><h2>{settingsTab === "general" ? "常规设置" : settingsTab === "model" ? "模型与供应商" : "数据管理"}</h2></div><button className="icon-button bordered" onClick={closeSettings} aria-label="关闭设置"><X size={18} /></button></header>
          {settingsTab === "general" && <div className="settings-section"><div className="setting-card"><div><h3>界面语言</h3><p>工作台文本与 AI 输出语言。</p></div><select defaultValue="zh"><option value="zh">简体中文</option><option value="en">English</option></select></div><div className="setting-card theme-setting-card"><div className="theme-setting-heading"><div><h3>主题与 Logo 色板</h3><p>统一切换按钮、标签、知识图谱与知径 Logo 的色系。</p></div><BrandLogo variant="horizontal" className="theme-logo-preview" alt={`知径 · ${colorThemeOptions.find((theme) => theme.id === colorTheme)?.name ?? "当前主题"}`} size={108} /></div><div className="theme-color-options" role="radiogroup" aria-label="主题与 Logo 色板">{colorThemeOptions.map((theme) => <button key={theme.id} className={colorTheme === theme.id ? "active" : ""} data-theme-swatch={theme.id} role="radio" aria-checked={colorTheme === theme.id} onClick={() => changeColorTheme(theme.id)}><span /><strong>{theme.name}</strong><small>{theme.description}</small></button>)}</div></div><div className="setting-card"><div><h3>明暗模式</h3><p>选择适合当前环境的界面亮度。</p></div><select defaultValue="light"><option value="light">浅色</option><option value="system">跟随系统</option><option value="dark">深色（规划中）</option></select></div><div className="setting-card"><div><h3>默认启动视图</h3><p>进入工作台时优先打开的知识视图。</p></div><select defaultValue="list"><option value="list">知识列表</option><option value="graph">知识图谱</option></select></div></div>}
          {settingsTab === "model" && <div className={`settings-form provider-settings ${returnToLibrarySetup ? "setup-focus" : ""} ${showPersonalProviderSetup ? "show-advanced" : ""}`}>
            <div className="provider-config-intro"><div><span><Key size={18} weight="fill" /></span><div><strong>{returnToLibrarySetup ? "第 2 步：选择生成图谱的 AI 服务" : "选择 AI 服务"}</strong><small>{returnToLibrarySetup ? "推荐直接使用管理员配置：无需填写或测试 API Key，确认后即可回到新建页面生成图谱。" : "管理员配置可一键启用，无需填写 API Key；也可以改用自己的密钥。"}</small></div></div><button onClick={() => void refreshServerConfiguration()} disabled={providerCatalogStatus === "loading"}><ArrowClockwise size={14} />{providerCatalogStatus === "loading" ? "检查中" : "刷新状态"}</button></div>
            {providerCatalogStatus === "stale" && <div className="provider-catalog-error provider-catalog-stale" role="status"><WarningCircle size={18} weight="fill" /><span><strong>当前无法连接知径服务</strong><small>已保留上次确认的管理员配置；网络恢复后会自动复查。实际模型调用仍需要服务在线。</small></span><button onClick={() => void refreshServerConfiguration()}><ArrowClockwise size={14} />立即重试</button></div>}
            {providerCatalogStatus === "error" && <div className="provider-catalog-error" role="alert"><WarningCircle size={18} weight="fill" /><span><strong>暂时无法连接知径服务</strong><small>尚无可用的历史配置记录。这不代表管理员没有配置；请检查网络或后端服务后重试。</small></span><button onClick={() => void refreshServerConfiguration()}><ArrowClockwise size={14} />重新检查</button></div>}
            <div className="provider-mode-cards" role="tablist" aria-label="AI 服务配置方式">
              <button role="tab" aria-selected={!showPersonalProviderSetup} className={!showPersonalProviderSetup ? "active administrator" : "administrator"} onClick={() => { setShowPersonalProviderSetup(false); setProviderConfigMessage(""); setConnectionCheck(null); }}><span><ShieldCheck size={21} weight="fill" /></span><div><strong>管理员配置</strong><small>无需填写密钥，选择管理员开放的服务即可使用</small></div><b>{credentialModeForProvider(activeProviderId) === "admin" ? "当前方式" : "推荐"}</b></button>
              <button role="tab" aria-selected={showPersonalProviderSetup} className={showPersonalProviderSetup ? "active personal" : "personal"} onClick={() => openPersonalProviderSetup(providerConfigId)}><span><Key size={21} weight="fill" /></span><div><strong>个人 API Key</strong><small>自行填写密钥、读取并选择模型，确认后才会生效</small></div><b>{credentialModeForProvider(activeProviderId) === "personal" ? "当前方式" : "独立配置"}</b></button>
            </div>
            {!showPersonalProviderSetup && <section className="setup-admin-options" aria-label="管理员 AI 配置">
              <header><div><span className="eyebrow">ADMINISTRATOR SERVICES</span><h3>管理员配置</h3><p>{returnToLibrarySetup ? "选择一个服务即可继续生成图谱。" : "由管理员统一维护密钥和可用模型，用户无需填写、测试或保存 API Key。"}</p></div><b><ShieldCheck size={14} weight="fill" />开箱即用</b></header>
              <div>{providerCatalog.filter((provider) => provider.id === "deepseek" || provider.id === "bailian").map((provider) => {
                const model = provider.models.find((item) => provider.id === activeProviderId && item.id === activeModelId) ?? provider.models[0];
                const isActive = credentialModeForProvider(provider.id) === "admin" && provider.id === activeProviderId && model?.id === activeModelId;
                return <AdministratorProviderOption key={provider.id} provider={provider} catalogStatus={providerCatalogStatus} active={isActive} continueAfterSelection={returnToLibrarySetup} onActivate={() => activateAdministratorConfiguration(provider.id)} onPersonalSetup={() => openPersonalProviderSetup(provider.id)} onRetry={() => void refreshServerConfiguration()} />;
              })}</div>
              {providerCatalogStatus === "ready" && !providerCatalog.some((provider) => provider.configured && provider.models.length) && <div className="setup-admin-empty" role="alert"><WarningCircle size={18} /><span><strong>管理员配置暂不可用</strong><small>可以刷新状态，或展开个人 API Key 配置。</small></span></div>}
              {returnToLibrarySetup && <footer><span>选择管理员服务后会自动返回新建知识图谱。</span><button className="secondary-button" onClick={closeSettings}>返回填写主题</button></footer>}
            </section>}
            {showPersonalProviderSetup && <><div className="personal-config-heading"><div><span className="eyebrow">ADVANCED · BYOK</span><h3>个人 API Key</h3><p>仅在需要覆盖管理员配置或使用其他供应商时设置。</p></div><b>独立覆盖</b></div><div className="provider-picker" role="tablist" aria-label="选择模型供应商">{providerCatalog.map((provider) => {
              const personal = Boolean(userProviderConfigs[provider.id]?.apiKey);
              const credentialMode = providerCredentialModes[provider.id] ?? (personal ? "personal" : "admin");
              const selected = activeProviderId === provider.id;
              const status = selected && credentialMode === "personal" && personal ? "正在使用个人配置"
                : selected && credentialMode === "admin" && provider.configured ? "正在使用管理员配置"
                : personal ? "个人配置可用"
                : provider.sharedTest?.enabled ? provider.sharedTest.available ? "共享测试可用" : "共享已暂停"
                : provider.configured ? "管理员配置可用" : "需要个人 API Key";
              return <button key={provider.id} role="tab" aria-selected={providerConfigId === provider.id} className={providerConfigId === provider.id ? "active" : ""} onClick={() => { setProviderConfigId(provider.id); setProviderKeyVisible(false); setProviderConfigMessage(""); setConnectionCheck(null); }}><span>{provider.name.slice(0, 1)}</span><strong>{provider.name}</strong><small>{status}</small></button>;
            })}</div>
            <section className="provider-config-card" aria-label={`${configuringProvider?.name ?? providerConfigId} 配置`}>
              <header><div><strong>{configuringProvider?.name ?? providerConfigId}</strong><small>{configuringProvider?.description}</small></div><b className={configuringCredentialMode === "personal" && userProviderConfigs[providerConfigId]?.apiKey ? "personal" : configuringProvider?.configured ? "server" : "empty"}>{administratorConfigurationActive ? "正在使用管理员配置" : configuringCredentialMode === "personal" && userProviderConfigs[providerConfigId]?.apiKey ? "正在使用个人密钥" : configuringProvider?.sharedTest?.enabled ? configuringProvider.sharedTest.available ? "共享测试可用" : "共享测试已暂停" : configuringProvider?.configured ? "管理员配置可用" : "需要个人 API Key"}</b></header>
              {personalConfigurationRequired && !configuringProvider?.sharedTest?.available && providerConfigId !== "ollama" && <div className="provider-configuration-required" role="alert"><span><WarningCircle size={20} weight="fill" /></span><div><strong>该供应商需要个人 API Key</strong><small>填写密钥后依次完成“读取模型 → 勾选模型 → 确认并启用”。</small></div></div>}
              <div className={`personal-config-divider ${personalConfigurationRequired ? "required" : ""}`}><span>个人配置</span><small>{personalConfigurationRequired ? "该供应商必填" : "可选覆盖"}</small></div>
              {providerConfigId === "ollama" ? <div className="ollama-config-note"><HardDrives size={18} /><div><strong>Ollama 不需要 API Key</strong><small>浏览器不能访问用户电脑上的本地端口；需先在运行知径的服务器上启用 Ollama，再读取模型。</small></div></div> : <label className="provider-key-field"><span>{configuringProvider?.name} API Key {personalConfigurationRequired && <b>必填</b>}</span><div><input ref={providerPersonalKeyRef} type={providerKeyVisible ? "text" : "password"} value={configuringDraft.apiKey} onChange={(event) => updateProviderDraft(providerConfigId, { apiKey: event.target.value })} placeholder={`输入 ${configuringProvider?.name} API Key`} autoComplete="new-password" spellCheck={false} /><button type="button" onClick={() => setProviderKeyVisible((visible) => !visible)} aria-label={providerKeyVisible ? "隐藏 API Key" : "显示 API Key"}>{providerKeyVisible ? <EyeSlash size={17} /> : <Eye size={17} />}</button></div><small>{configuringProvider?.configured ? `这是可选覆盖；不填写时继续使用管理员提供的 ${configuringProvider.name} 服务。` : `填写有效密钥后读取并选择模型。`} 密钥仅发送到固定的 {configuringProvider?.name} 官方接口，不会写入对话或数据备份。</small></label>}
              {providerConfigId !== "ollama" && <fieldset className="credential-storage"><legend>保存方式</legend><label><input type="radio" name="credential-storage" aria-label="仅本次会话保存" checked={configuringDraft.storage === "session"} onChange={() => updateProviderDraft(providerConfigId, { storage: "session" })} /><span><strong>仅本次会话</strong><small>关闭浏览器标签页后清除</small></span></label><label><input type="radio" name="credential-storage" aria-label="记住此设备" checked={configuringDraft.storage === "device"} onChange={() => updateProviderDraft(providerConfigId, { storage: "device" })} /><span><strong>记住此设备</strong><small>保存在此浏览器；公共设备不建议</small></span></label></fieldset>}
              <div className="provider-catalog-heading"><div><strong>个人配置可用模型</strong><small>{onlineCatalogs[providerConfigId]?.message ?? "仅在填写自己的 API Key 后生效，不会修改管理员配置。"}</small></div><button onClick={() => void readProviderModels(providerConfigId)} disabled={onlineCatalogs[providerConfigId]?.status === "loading" || (providerConfigId === "ollama" ? !configuringProvider?.catalogReadable : !configuringDraft.apiKey.trim())}><ArrowClockwise size={14} />{onlineCatalogs[providerConfigId]?.status === "loading" ? "读取中…" : "读取模型列表"}</button></div>
              <div className="provider-model-checklist" role="group" aria-label={`${configuringProvider?.name ?? providerConfigId} 个人配置可用模型`}>{configuringCatalog.length ? configuringCatalog.map((model) => {
                const checked = configuringDraft.selectedModelIds.includes(model.id);
                return <label key={model.id} className={checked ? "selected" : ""}><input type="checkbox" checked={checked} onChange={() => toggleProviderModel(providerConfigId, model.id)} /><span><strong>{model.name}</strong><small>{model.id}</small></span>{checked && <Check size={15} weight="bold" />}</label>;
              }) : <div className="provider-model-empty"><Graph size={20} /><span>还没有读取到模型。填写密钥后点击“读取模型列表”。</span></div>}</div>
              {connectionCheck && connectionCheck.providerId === providerConfigId && <div className={`connection-check-result ${connectionCheck.status}`} role="status">{connectionCheck.status === "ready" ? <CheckCircle size={17} weight="fill" /> : connectionCheck.status === "error" ? <WarningCircle size={17} weight="fill" /> : <ArrowClockwise size={17} />}{connectionCheck.message}</div>}
              {providerConfigMessage && <div className="provider-config-message" role="status">{providerConfigMessage}</div>}
              <footer><div>{userProviderConfigs[providerConfigId]?.apiKey && <button className="remove-provider-config" onClick={() => removeUserProviderConfiguration(providerConfigId)}>移除个人配置</button>}</div><div><button className="secondary-button" onClick={() => { const modelId = configuringDraft.selectedModelIds[0]; if (modelId) void testModelConnection(providerConfigId, modelId, configuringDraft.apiKey); }} disabled={!configuringDraft.selectedModelIds.length || !configuringDraft.apiKey.trim() || connectionCheck?.status === "checking"}><ChatCircleDots size={15} />{connectionCheck?.status === "checking" ? "正在测试…" : "测试个人配置"}</button><button className="primary-button" onClick={() => saveProviderConfiguration(providerConfigId)} disabled={!configuringDraft.selectedModelIds.length || !configuringDraft.apiKey.trim() || providerConfigId === "ollama"}><Check size={15} />确认并启用个人配置</button></div></footer>
            </section><div className="model-security-note"><ShieldCheck size={16} /><span>点击“确认并启用个人配置”前不会切换当前模型。“仅本次会话”使用 sessionStorage；“记住此设备”使用 localStorage。共享电脑请勿选择记住，生产环境必须使用 HTTPS。</span></div></>}
          </div>}
          {settingsTab === "data" && <div className="data-actions">
            {recoveryNotice && <div className="data-recovery-notice" role="alert"><WarningCircle size={18} /><span><strong>已从异常数据中安全恢复</strong><small>{recoveryNotice}</small></span></div>}
            <div className={`data-local-summary storage-${localStoragePressure.level}`}><HardDrives size={20} /><span><strong>{localStoragePressure.level === "normal" ? `${localAccount.name}的本地数据正常` : "本地存储需要关注"}</strong><small>{backupSummary.libraries} 个知识库 · {backupSummary.conversations} 段对话 · {backupSummary.knowledgeNodes} 个知识点</small><small className="storage-pressure-message">{localStoragePressure.message}</small></span><b>约 {localDataSizeKb} KB</b></div>
            <section className={`media-storage-health status-${mediaStorageSummary.status}`} aria-label="图片存储管理"><header><div><span><ImageSquare size={18} weight="duotone" /></span><div><strong>图片存储</strong><small>当前知识库 · IndexedDB 本地原图</small></div></div><b className={mediaStorageSummary.eligible ? "attention" : mediaStorageSummary.status}>{mediaStorageSummary.status === "loading" ? "检查中" : mediaStorageSummary.status === "error" ? "读取失败" : mediaStorageSummary.eligible ? `${mediaStorageSummary.eligible} 张可清理` : mediaStorageSummary.total ? "状态正常" : "暂无图片"}</b></header><div className="media-storage-metrics"><span><strong>{mediaStorageSummary.active}</strong><small>正在引用</small></span><span><strong>{mediaStorageSummary.protected + mediaStorageSummary.untracked}</strong><small>30 天保护期</small></span><span><strong>{mediaStorageSummary.eligible}</strong><small>可安全清理</small></span><span><strong>{readableBytes(mediaStorageSummary.byteSize)}</strong><small>原图占用</small></span></div><p>{mediaStorageSummary.message ?? "解除最后一个引用后，图片先保留 30 天供撤销恢复；只有保护期结束且仍无引用的原图才允许物理删除。"}</p><footer><span><ShieldCheck size={14} weight="fill" />不会清理知识卡片或来源仍在使用的图片</span><button type="button" onClick={() => mediaStorageSummary.eligible ? setMediaCleanupConfirmOpen(true) : void runMediaRetentionMaintenance()} disabled={mediaStorageSummary.status === "loading" || mediaCleanupRunning || mediaStorageSummary.status === "error" || mediaStorageSummary.total === 0}><ArrowClockwise className={mediaCleanupRunning ? "spin" : undefined} size={14} />{mediaCleanupRunning ? "正在检查" : mediaStorageSummary.eligible ? `清理 ${mediaStorageSummary.eligible} 张` : mediaStorageSummary.untracked ? "同步保护状态" : "重新检查"}</button></footer></section>
            <section className="digest-audit-section" aria-label="知识消化审计记录"><header><div><strong>知识消化记录</strong><small>当前知识库 · 图谱版本 {knowledgeRevision}</small></div>{latestDigestAudit && <button className="secondary-button" onClick={undoLatestDigestAudit} disabled={!latestDigestAuditUndoable}><ArrowCounterClockwise size={14} />{latestDigestAudit.revertedAt ? "已撤销" : latestDigestAuditUndoable ? "撤销最近一次" : "图谱已有后续变更"}</button>}</header>{digestAudits.length ? <div className="digest-audit-list">{digestAudits.slice(0, 5).map((audit) => <article key={audit.id} className={audit.revertedAt ? "reverted" : ""}><span>{audit.revertedAt ? <ArrowCounterClockwise size={17} /> : <CheckCircle size={17} weight="fill" />}</span><div><strong>{audit.appliedCandidateIds.length} 项知识变更</strong><small>{new Date(audit.createdAt).toLocaleString("zh-CN")} · {audit.sourceConversationIds.length} 个对话 · {audit.sourceDocumentIds.length} 份文档</small><em>新增节点 {audit.summary.createNode} · 更新卡片 {audit.summary.updateDocument} · 新增关系 {audit.summary.addRelation} · 调整层级 {audit.summary.moveNode}{audit.summary.mergeNode ? ` · 合并节点 ${audit.summary.mergeNode}` : ""}{audit.summary.removeRelation ? ` · 移除关系 ${audit.summary.removeRelation}` : ""}{audit.summary.deleteNode ? ` · 删除节点 ${audit.summary.deleteNode}` : ""}</em></div><b>{audit.revertedAt ? "已撤销" : `v${audit.beforeRevision} → v${audit.afterRevision}`}</b></article>)}</div> : <div className="digest-audit-empty"><Sparkle size={18} /><span><strong>还没有消化写入记录</strong><small>完成一次审核写入后，这里会保存来源、变更摘要和撤销状态。</small></span></div>}</section>
            <button onClick={() => void exportData()}><DownloadSimple size={22} /><span><strong>导出当前账户全部数据</strong><small>包含知识库、对话、图片、归档和审计；统一 SHA-256 校验，不包含 API Key</small></span><CaretRight size={15} /></button>
            <label><UploadSimple size={22} /><span><strong>导入到当前账户</strong><small>支持含图片的 v4 与旧版备份；完整校验后才替换现有数据</small></span><CaretRight size={15} /><input type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importData(file); event.currentTarget.value = ""; }} /></label>
            <button className="danger-row" onClick={() => setConfirmDataClear(true)}><Trash size={22} /><span><strong>清空当前账户数据</strong><small>不会影响此浏览器中的其他本地账户</small></span><CaretRight size={15} /></button>
          </div>}
        </div>
      </section></dialog>}

      {confirmDataClear && <dialog open className="overlay confirmation-overlay" onCancel={(event) => { event.preventDefault(); setConfirmDataClear(false); }}><section className="small-dialog destructive-confirmation" role="alertdialog" aria-labelledby="clear-account-data-title" aria-describedby="clear-account-data-description"><header><div className="confirmation-icon"><Trash size={19} /></div><div><span className="eyebrow">CURRENT ACCOUNT ONLY</span><h2 id="clear-account-data-title">清空{localAccount.name}的本地数据？</h2></div></header><p id="clear-account-data-description">将删除当前账户的全部知识库、历史对话、归档、回收站、草稿与个人模型配置。</p><small>其他本地账户不会受影响。建议先导出备份；清空后无法从应用内撤销。</small><footer><button className="secondary-button" onClick={() => setConfirmDataClear(false)}>取消</button><button className="danger-confirm-button" onClick={clearCurrentAccountData}><Trash size={14} />确认清空</button></footer></section></dialog>}

      {mediaCleanupConfirmOpen && mediaStorageSummary.eligible > 0 && <dialog open className="overlay confirmation-overlay" onCancel={(event) => { event.preventDefault(); setMediaCleanupConfirmOpen(false); }}><section className="small-dialog destructive-confirmation media-cleanup-confirmation" role="alertdialog" aria-labelledby="media-cleanup-title" aria-describedby="media-cleanup-description"><header><div className="confirmation-icon"><Trash size={19} /></div><div><span className="eyebrow">MEDIA CLEANUP</span><h2 id="media-cleanup-title">清理 {mediaStorageSummary.eligible} 张无引用图片？</h2></div></header><p id="media-cleanup-description">这些原图已解除全部知识卡片和来源引用，并且超过 30 天恢复保护期。</p><small>只删除当前知识库中符合条件的本地二进制；正在使用、保护期内以及其他知识库的图片不会受影响。物理清理后无法撤销。</small><footer><button className="secondary-button" onClick={() => setMediaCleanupConfirmOpen(false)}>取消</button><button className="danger-confirm-button" onClick={() => void runMediaRetentionMaintenance()} disabled={mediaCleanupRunning}><Trash size={14} />{mediaCleanupRunning ? "正在清理" : "确认清理原图"}</button></footer></section></dialog>}

      {overlay === "profile" && <dialog open className="overlay" onCancel={(event) => { event.preventDefault(); setOverlay(null); }}><section className="profile-panel"><header><h2 aria-label="个人账户详情">个人中心</h2><button className="icon-button" onClick={() => setOverlay(null)} aria-label="关闭账户详情"><X size={20} /></button></header><div className="profile-hero"><span className="large-avatar">{localAccount.name.slice(0, 1).toLocaleUpperCase("zh-CN") || "知"}</span><div><h3>{localAccount.name} <span className="profile-badge">内测版</span></h3><p>{localAccount.email || "本地访客账户"} · 数据与其他账户隔离</p></div></div><div className="profile-grid"><div><strong>{knowledgeNodes.length}</strong><small>知识实体</small></div><div><strong>{knowledgeNodes.reduce((count, node) => count + (node.primaryParentId ? 1 : 0) + node.additionalParentIds.length, 0)}</strong><small>图谱关系</small></div><div><strong>{conversations.filter((conversation) => !conversation.trashedAt).length}</strong><small>历史会话</small></div></div><div className="profile-privacy"><ShieldCheck size={22} weight="duotone" /><div><strong>本地保存，按账户隔离</strong><p>知识库、对话、草稿与模型选择只属于当前账户；向 AI 提问时，消息会发送给设置中选定的模型供应商。</p><button onClick={() => { setOverlay("settings"); setSettingsTab("data"); }}>管理本地数据 <ArrowRight size={14} /></button></div></div><footer><button type="button" className="secondary-button" onClick={switchLocalAccount}>登录 / 切换账户</button><button className="primary-button" onClick={() => setOverlay(null)}>完成</button></footer></section></dialog>}

      {toast && <div className="toast" role="status"><CheckCircle size={17} weight="fill" />{toast}</div>}
    </main>
  );
}

function KnowledgeQaWorkspace({ libraryName, messages, draft, status, nodes, conversations, onDraftChange, onSend, onClose, onOpenNode, onOpenDocument }: { libraryName: string; messages: KnowledgeQaMessage[]; draft: string; status: "idle" | "loading"; nodes: KnowledgeNode[]; conversations: Conversation[]; onDraftChange: (value: string) => void; onSend: (question?: string) => void | Promise<void>; onClose: () => void; onOpenNode: (id: string, assetId?: string) => void; onOpenDocument: (documentId: string, locatorLabel?: string, quote?: string) => void }) {
  const suggestions = nodes.slice(0, 3).map((node, index) => index === 0 ? `请介绍“${node.title}”的核心知识框架` : `“${node.title}”与其他节点有什么关系？`);
  const archivedCount = conversations.filter((conversation) => conversation.archived && !conversation.trashedAt).length;
  const visibleMessages = messages.length > 1 ? messages.slice(1) : [];
  return <>
    <header className="knowledge-qa-header"><div className="knowledge-qa-title"><span className="knowledge-qa-title-icon"><MagnifyingGlass size={20} weight="bold" /></span><div><h2>知识库问答</h2><p>从你的知识图谱与可信来源中寻找答案</p></div></div><div className="knowledge-qa-header-actions"><span className={`rag-status ${status}`}><span />{status === "loading" ? "正在检索" : "检索就绪"}</span><button className="knowledge-qa-back" onClick={onClose}><ArrowRight size={15} />返回对话</button></div></header>
    <div className="knowledge-qa-scope"><div className="knowledge-qa-library"><span><BookOpenText size={17} weight="duotone" /></span><div><small>当前知识库</small><strong>{libraryName}</strong></div></div><div className="knowledge-qa-scope-meta"><span><Graph size={14} />{nodes.length} 个节点</span><span><Archive size={14} />{archivedCount} 个归档来源</span></div><span className="knowledge-qa-private"><ShieldCheck size={14} weight="fill" />仅限当前知识库</span></div>
    <div className="message-scroller knowledge-qa-messages">
      {visibleMessages.length ? visibleMessages.map((message) => <article key={message.id} className={`message-row ${message.role} ${message.status ?? ""}`}>{message.role === "ai" && <BrandLogo className="assistant-avatar" alt="知径 AI 头像" size={32} />}<div className="message-content"><div className="message-meta"><strong>{message.role === "user" ? "你" : "知识库助手"}</strong>{message.role === "ai" && <span>{message.status === "loading" ? "检索与生成中" : message.status === "error" ? "回答失败" : message.sources?.length ? "基于检索结果" : "知识库状态"}</span>}</div><div className="message-bubble"><Markdown remarkPlugins={[remarkGfm]}>{message.text}</Markdown></div>{message.grounding && <div className={`rag-grounding-check ${message.grounding.status}`}><ShieldCheck size={14} weight="fill" /><span><strong>{message.grounding.status === "covered" ? "引用覆盖完整" : "部分结论缺少引用"}</strong><small>{message.grounding.citedClaimCount}/{message.grounding.claimCount} 个可检测结论带有效来源编号{message.grounding.invalidCitationIndexes.length ? ` · ${message.grounding.invalidCitationIndexes.length} 个无效编号` : ""}</small></span></div>}{message.sourceDetails?.length ? <div className="rag-source-grid">{message.sourceDetails.map((source, index) => <button key={source.id} onClick={() => source.kind === "source-document" && source.documentId ? onOpenDocument(source.documentId, source.locatorLabel, source.excerpt) : onOpenNode(source.nodeId, source.kind === "image" ? source.assetId : undefined)}><span>{index + 1}</span><div><strong>{source.title}</strong><small>{source.kind === "archived-conversation" ? "已归档对话" : source.kind === "source-document" ? `来源文档${source.locatorLabel ? ` · ${source.locatorLabel}` : ""}` : source.kind === "image" ? "图片证据 · 定位原图" : "知识卡片"}</small></div><ArrowRight size={13} /></button>)}</div> : message.sources?.length ? <div className="rag-source-grid">{message.sources.map((sourceId, index) => { const source = nodes.find((node) => node.id === sourceId); if (!source) return null; const archivedSources = conversations.filter((conversation) => conversation.archived && !conversation.trashedAt && conversation.tags.includes(source.id)).length; return <button key={source.id} onClick={() => onOpenNode(source.id)}><span>{index + 1}</span><div><strong>{source.title}</strong><small>知识文档 · {archivedSources} 个归档来源</small></div><ArrowRight size={13} /></button>; })}</div> : null}</div></article>) : <section className="knowledge-qa-welcome"><span className="knowledge-qa-welcome-icon"><Sparkle size={21} weight="fill" /></span><div className="knowledge-qa-welcome-copy"><span>GROUNDED ANSWERS</span><h3>从已有知识开始提问</h3><p>回答会引用知识卡片、图片证据、来源文档和归档对话；资料不足时会直接告诉你。</p></div>{suggestions.length > 0 && <div className="knowledge-qa-suggestions">{suggestions.map((suggestion, index) => <button key={suggestion} onClick={() => void onSend(suggestion)}><span>{index === 0 ? <TreeStructure size={17} /> : index === 1 ? <LinkSimple size={17} /> : <Archive size={17} />}</span><strong>{suggestion}</strong><ArrowRight size={14} /></button>)}</div>}</section>}
    </div>
    <footer className="composer-area knowledge-qa-composer"><div className="composer-box"><textarea value={draft} disabled={status === "loading"} onChange={(event) => onDraftChange(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && status !== "loading") { event.preventDefault(); void onSend(); } }} placeholder={status === "loading" ? "正在整理知识来源…" : "向当前知识库提问"} aria-label="知识库问题输入框" /><div className="composer-actions"><div className="rag-composer-label"><ShieldCheck size={14} weight="fill" /><span>{status === "loading" ? "正在检索与生成" : "仅基于已写入内容"}</span></div><span className="knowledge-qa-enter-hint">Enter 发送</span><button className="send-button" onClick={() => void onSend()} disabled={!draft.trim() || status === "loading"} aria-label="发送知识库问题">{status === "loading" ? <ArrowClockwise size={17} /> : <PaperPlaneTilt size={17} weight="fill" />}</button></div></div></footer>
  </>;
}

type DocumentImageReviewDraft = { decision: "pending" | "attach" | "reject"; nodeId: string };

function DocumentImageReviewDialog({ document, nodes, scope, onConfirm, onClose }: { document: SourceDocument; nodes: KnowledgeNode[]; scope: { accountId: string; libraryId: string }; onConfirm: (decisions: DocumentImageReviewDecision[]) => void; onClose: () => void }) {
  const pendingImages = useMemo(() => document.embeddedImages?.filter((image) => image.status === "pending-review") ?? [], [document.embeddedImages]);
  const [drafts, setDrafts] = useState<Record<string, DocumentImageReviewDraft>>(() => Object.fromEntries(pendingImages.map((image) => [image.assetId, { decision: "pending", nodeId: "" }])));
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    const urls: string[] = [];
    void Promise.all(pendingImages.map(async (image) => {
      const asset = await getMediaAsset(scope.accountId, scope.libraryId, image.assetId).catch(() => undefined);
      if (!asset || !active) return;
      const url = URL.createObjectURL(asset.thumbnail ?? asset.blob);
      urls.push(url);
      setPreviewUrls((current) => ({ ...current, [image.assetId]: url }));
    }));
    return () => {
      active = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [pendingImages, scope.accountId, scope.libraryId]);

  const reviewedCount = Object.values(drafts).filter((draft) => draft.decision !== "pending").length;
  const incompleteAttachment = Object.values(drafts).some((draft) => draft.decision === "attach" && !draft.nodeId);
  const updateDraft = (assetId: string, changes: Partial<DocumentImageReviewDraft>) => setDrafts((current) => ({ ...current, [assetId]: { ...current[assetId], ...changes } }));
  const confirm = () => onConfirm(Object.entries(drafts).flatMap(([assetId, draft]) => draft.decision === "pending" ? [] : [{ assetId, decision: draft.decision, ...(draft.nodeId ? { nodeId: draft.nodeId } : {}) }]));

  return <dialog open className="overlay document-image-review-overlay" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <section className="document-image-review-dialog" aria-labelledby="document-image-review-title">
      <header><div><span className="eyebrow"><ImageSquare size={14} />DOCUMENT MEDIA</span><h2 id="document-image-review-title">审核文档图片</h2><p>只把有知识价值的图片归档到对应知识节点；未处理项会继续保留。</p></div><button className="icon-button bordered" onClick={onClose} aria-label="关闭文档图片审核"><X size={18} /></button></header>
      <div className="document-image-review-source"><FileText size={17} weight="fill" /><span><strong>{document.name}</strong><small>{pendingImages.length} 张图片等待审核</small></span></div>
      <div className="document-image-review-list">
        {pendingImages.map((image, index) => {
          const draft = drafts[image.assetId] ?? { decision: "pending", nodeId: "" };
          const label = image.altText || `文档图片 ${index + 1}`;
          return <article key={image.assetId} className={`decision-${draft.decision}`} aria-label={label}>
            <div className="document-image-review-preview">{previewUrls[image.assetId] ? <LocalKnowledgeMediaImage src={previewUrls[image.assetId]} alt={label} /> : <span><ImageSquare size={24} /><small>正在读取预览</small></span>}</div>
            <div className="document-image-review-content"><div><span className="document-image-index">图片 {index + 1}</span><strong>{label}</strong><small>{image.locatorLabel} · {image.width} × {image.height} · {Math.max(1, Math.round(image.byteSize / 1024))} KB</small></div>
              <div className="document-image-review-actions" role="group" aria-label={`${label}审核结论`}>
                <button className={draft.decision === "attach" ? "active accept" : "accept"} aria-pressed={draft.decision === "attach"} onClick={() => updateDraft(image.assetId, { decision: "attach" })}><CheckCircle size={15} weight="fill" />采纳</button>
                <button className={draft.decision === "reject" ? "active reject" : "reject"} aria-pressed={draft.decision === "reject"} onClick={() => updateDraft(image.assetId, { decision: "reject", nodeId: "" })}><X size={15} weight="bold" />否决</button>
                <button className={draft.decision === "pending" ? "active later" : "later"} aria-pressed={draft.decision === "pending"} onClick={() => updateDraft(image.assetId, { decision: "pending", nodeId: "" })}>稍后</button>
              </div>
              {draft.decision === "attach" && <label className="document-image-node-select"><span>归档到知识节点</span><select aria-label={`将 ${label} 归档到`} value={draft.nodeId} onChange={(event) => updateDraft(image.assetId, { nodeId: event.target.value })}><option value="">请选择节点</option>{nodes.map((node) => <option key={node.id} value={node.id}>{"—".repeat(Math.min(node.depth, 4))}{node.title}</option>)}</select></label>}
              {draft.decision === "reject" && <span className="document-image-review-result rejected"><X size={13} />确认后不写入知识卡片</span>}
            </div>
          </article>;
        })}
      </div>
      <footer><span><ShieldCheck size={15} weight="fill" />{reviewedCount ? `已决定 ${reviewedCount}/${pendingImages.length} 张` : "尚未作出修改"}</span><div><button className="secondary-button" onClick={onClose}>取消</button><button className="primary-button" onClick={confirm} disabled={!reviewedCount || incompleteAttachment}><Check size={15} weight="bold" />确认审核{reviewedCount ? `（${reviewedCount}）` : ""}</button></div></footer>
    </section>
  </dialog>;
}

function DocumentEvidenceViewer({ document, locatorLabel, quote, onClose }: { document: SourceDocument; locatorLabel?: string; quote?: string; onClose: () => void }) {
  const segments = useMemo(() => parseDocumentEvidenceSegments(document.content), [document.content]);
  const initialLabel = segments.find((segment) => segment.label === locatorLabel)?.label ?? segments[0]?.label ?? "全文";
  const [activeLabel, setActiveLabel] = useState(initialLabel);
  const activeSegment = segments.find((segment) => segment.label === activeLabel) ?? segments[0];
  const exactQuote = quote && activeSegment?.content.includes(quote) ? quote : "";
  const quoteStart = exactQuote && activeSegment ? activeSegment.content.indexOf(exactQuote) : -1;
  const renderedContent = activeSegment && quoteStart >= 0
    ? <>{activeSegment.content.slice(0, quoteStart)}<mark>{exactQuote}</mark>{activeSegment.content.slice(quoteStart + exactQuote.length)}</>
    : activeSegment?.content;
  const locationKind = activeSegment?.kind === "page" ? "页码" : activeSegment?.kind === "paragraph" ? "段落" : "全文";
  return <dialog open className="overlay document-evidence-overlay" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <section className="document-evidence-viewer" aria-labelledby="document-evidence-title">
      <header><div><span className="eyebrow"><FileText size={14} />SOURCE EVIDENCE</span><h2 id="document-evidence-title">{document.name}</h2><p>{sourceDocumentSummary(document)} · 当前定位：{activeSegment?.label ?? "全文"}</p></div><button className="icon-button bordered" onClick={onClose} aria-label="关闭来源证据"><X size={18} /></button></header>
      <div className="document-evidence-body">
        <nav aria-label={`${document.name}证据位置`}><div><strong>文档位置</strong><small>{segments.length} 个可定位{locationKind === "全文" ? "区域" : locationKind}</small></div><div className="document-evidence-locations">{segments.map((segment) => <button key={`${segment.label}-${segment.start}`} className={segment.label === activeSegment?.label ? "active" : ""} aria-current={segment.label === activeSegment?.label ? "location" : undefined} onClick={() => setActiveLabel(segment.label)}><span>{segment.index}</span><strong>{segment.label}</strong>{segment.label === locatorLabel && <small>引用位置</small>}</button>)}</div></nav>
        <article><div className="document-evidence-location"><span>{activeSegment?.label ?? "全文"}</span>{document.ocr && <b>快速 OCR · 可能有错字</b>}</div><div className="document-evidence-content">{renderedContent || "这一位置没有可显示的文本。"}</div>{quote && !exactQuote && <div className="document-evidence-note"><WarningCircle size={15} /><span>引用内容经过截取或空白规范化，已定位到对应{locationKind}，但无法逐字高亮。</span></div>}</article>
      </div>
      <footer><span><ShieldCheck size={15} weight="fill" />只读解析文本，用于核验模型引用；不会修改知识库</span><button className="primary-button" onClick={onClose}>完成核验</button></footer>
    </section>
  </dialog>;
}

function LocalKnowledgeMediaImage({ src, alt }: { src: string; alt: string }) {
  // IndexedDB object URLs never leave the browser and cannot use an external image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} />;
}

type KnowledgeMediaAnalysisState = { status: "screening" | "analyzing" | "ready" | "error"; result?: VisualKnowledgeAnalysis; error?: string };
type VisualReviewCandidate = VisualKnowledgeReviewCandidate | VisualRelationCandidate;

const blobDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("IMAGE_READ_FAILED"));
  reader.onerror = () => reject(reader.error ?? new Error("IMAGE_READ_FAILED"));
  reader.readAsDataURL(blob);
});

function KnowledgeCardMediaGallery({ content, currentNodeId, documents, graphNodes, scope, visionConfiguration, candidateNodes, focusAssetId, onUpdate, onRemove, onApplyVisualMediaReview }: { content: KnowledgeDocumentContent; currentNodeId: string; documents: Record<string, KnowledgeDocumentContent>; graphNodes: KnowledgeNode[]; scope: { accountId: string; libraryId: string }; visionConfiguration?: VisionModelConfiguration; candidateNodes: { id: string; title: string; summary?: string }[]; focusAssetId?: string | null; onUpdate: (assetId: string, changes: { caption: string; altText: string }) => void; onRemove: (assetId: string) => Promise<void>; onApplyVisualMediaReview: (candidates: VisualReviewCandidate[], decisions: Record<string, VisualKnowledgeReviewDecision>, editedContent: Record<string, string>) => number }) {
  const references = useMemo(() => content.mediaRefs ?? [], [content.mediaRefs]);
  const mediaFigureRefs = useRef<Record<string, HTMLElement | null>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ assetId: string; caption: string; altText: string } | null>(null);
  const [analysisStates, setAnalysisStates] = useState<Record<string, KnowledgeMediaAnalysisState>>({});
  const [pendingConsentAssetId, setPendingConsentAssetId] = useState<string | null>(null);
  const [visualReview, setVisualReview] = useState<{ assetId: string; candidates: VisualReviewCandidate[]; selectedIds: string[]; drafts: Record<string, string> } | null>(null);
  const [appliedReviewCounts, setAppliedReviewCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    let active = true;
    const createdUrls: string[] = [];
    Promise.all(references.map(async (reference) => {
      const asset = await getMediaAsset(scope.accountId, scope.libraryId, reference.assetId).catch(() => undefined);
      if (!asset) return null;
      const url = URL.createObjectURL(asset.thumbnail ?? asset.blob);
      createdUrls.push(url);
      return [reference.assetId, url] as const;
    })).then((entries) => {
      if (active) setUrls(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => Boolean(entry))));
    });
    return () => {
      active = false;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [references, scope.accountId, scope.libraryId]);

  useEffect(() => {
    if (!focusAssetId || !references.some((reference) => reference.assetId === focusAssetId)) return;
    const frame = window.requestAnimationFrame(() => {
      const figure = mediaFigureRefs.current[focusAssetId];
      figure?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      figure?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusAssetId, references]);

  const analyzeImage = async (assetId: string) => {
    if (!visionConfiguration) {
      setAnalysisStates((current) => ({ ...current, [assetId]: { status: "error", error: "当前没有已启用的图片理解模型，请先在设置中启用 DeepSeek Flash。" } }));
      return;
    }
    const consentKey = `zhijing-vision-consent:${scope.accountId}:${visionConfiguration.providerId}`;
    if (window.sessionStorage.getItem(consentKey) !== "granted") {
      setPendingConsentAssetId(assetId);
      return;
    }
    setAnalysisStates((current) => ({ ...current, [assetId]: { status: "screening" } }));
    try {
      const asset = await getMediaAsset(scope.accountId, scope.libraryId, assetId);
      if (!asset) throw new Error("图片原文件不存在，请重新上传。");
      const dataUrl = await blobDataUrl(asset.blob);
      const requestStage = async (stage: "screen" | "analyze" | "relate") => {
        const response = await fetch("/api/knowledge-assets/analyze", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ consent: true, stage, providerId: visionConfiguration.providerId, modelId: visionConfiguration.modelId, apiKey: visionConfiguration.apiKey, image: { name: asset.originalName, dataUrl }, candidateNodes }),
        });
        const payload = await response.json().catch(() => null) as { analysis?: VisualKnowledgeAnalysis; error?: string } | null;
        if (!response.ok || !payload?.analysis) throw new Error(payload?.error || "图片分析失败，请稍后重试。");
        return payload.analysis;
      };
      const screening = await requestStage("screen");
      if (!screening.useful) {
        setAnalysisStates((current) => ({ ...current, [assetId]: { status: "ready", result: screening } }));
        return;
      }
      setAnalysisStates((current) => ({ ...current, [assetId]: { status: "analyzing", result: screening } }));
      const analysis = await requestStage("analyze");
      const relationAnalysis = shouldExtractVisualRelations(analysis) ? await requestStage("relate") : null;
      const result = relationAnalysis ? { ...analysis, relations: relationAnalysis.relations, warnings: Array.from(new Set([...analysis.warnings, ...relationAnalysis.warnings])) } : analysis;
      setAnalysisStates((current) => ({ ...current, [assetId]: { status: "ready", result } }));
    } catch (error) {
      setAnalysisStates((current) => ({ ...current, [assetId]: { status: "error", error: error instanceof Error ? error.message : "图片分析失败，请稍后重试。" } }));
    }
  };

  const confirmImageTransfer = () => {
    if (!pendingConsentAssetId || !visionConfiguration) return;
    window.sessionStorage.setItem(`zhijing-vision-consent:${scope.accountId}:${visionConfiguration.providerId}`, "granted");
    const assetId = pendingConsentAssetId;
    setPendingConsentAssetId(null);
    void analyzeImage(assetId);
  };

  const confirmVisualReview = () => {
    if (!visualReview) return;
    const selected = new Set(visualReview.selectedIds);
    const decisions = Object.fromEntries(visualReview.candidates.map((candidate) => [candidate.id, !selected.has(candidate.id) ? "reject" : candidate.operation !== "attach_media" && candidate.operation !== "add_visual_relation" && visualReview.drafts[candidate.id]?.trim() !== candidate.proposedContent.trim() ? "edit" : "accept"])) as Record<string, VisualKnowledgeReviewDecision>;
    const applied = onApplyVisualMediaReview(visualReview.candidates, decisions, visualReview.drafts);
    setAppliedReviewCounts((current) => ({ ...current, [visualReview.assetId]: applied }));
    setVisualReview(null);
  };

  if (!references.length) return null;
  return <section className="knowledge-card-media" aria-label="知识卡片图片">
    <div className="detail-section-heading"><ImageSquare size={17} /><div><strong>视觉材料</strong><small>{references.length} 张图片 · 保留原始来源</small></div></div>
    <div className="knowledge-card-media-grid">{references.map((reference) => { const analysis = analysisStates[reference.assetId]; const reviewCandidates: VisualReviewCandidate[] = analysis?.status === "ready" && analysis.result ? [...createVisualKnowledgeReviewCandidates({ assetId: reference.assetId, currentNodeId, analysis: analysis.result, documents }), ...planVisualRelationFusion({ analysis: analysis.result, nodes: graphNodes, textEvidencePairs: deriveVisualTextEvidencePairs(graphNodes, documents) }).candidates] : []; const focused = focusAssetId === reference.assetId; return <figure key={reference.assetId} ref={(element) => { mediaFigureRefs.current[reference.assetId] = element; }} data-asset-id={reference.assetId} className={focused ? "is-source-focused" : undefined} aria-current={focused ? "true" : undefined} aria-label={`${reference.caption || "未命名图片"}${focused ? "，当前问答引用图片" : ""}`} tabIndex={-1}>
      {urls[reference.assetId] ? <LocalKnowledgeMediaImage src={urls[reference.assetId]} alt={reference.altText || reference.caption || "知识卡片图片"} /> : <div className="knowledge-card-media-loading"><ImageSquare size={22} /><span>正在读取图片</span></div>}
      {editing?.assetId === reference.assetId ? <div className="knowledge-card-media-editor"><label>图片说明<input value={editing.caption} maxLength={120} onChange={(event) => setEditing({ ...editing, caption: event.target.value })} /></label><label>替代文本<textarea value={editing.altText} maxLength={240} onChange={(event) => setEditing({ ...editing, altText: event.target.value })} /></label><div><button type="button" onClick={() => setEditing(null)}><X size={13} />取消</button><button type="button" className="save" disabled={!editing.caption.trim()} onClick={() => { onUpdate(reference.assetId, { caption: editing.caption.trim(), altText: editing.altText.trim() || editing.caption.trim() }); setEditing(null); }}><Check size={13} />完成</button></div></div> : <figcaption><span><strong>{reference.caption || "未命名图片"}</strong><small>{reference.altText || "视觉知识材料"}</small></span><div><button type="button" className="vision" aria-label={`AI 分析图片 ${reference.caption || "未命名图片"}`} disabled={analysis?.status === "screening" || analysis?.status === "analyzing"} onClick={() => void analyzeImage(reference.assetId)}>{analysis?.status === "screening" || analysis?.status === "analyzing" ? <ArrowClockwise className="spin" size={14} /> : <Sparkle size={14} />}</button><button type="button" aria-label={`编辑图片说明 ${reference.caption || "未命名图片"}`} onClick={() => setEditing({ assetId: reference.assetId, caption: reference.caption, altText: reference.altText })}><PencilSimple size={14} /></button><button type="button" aria-label={`移除图片 ${reference.caption || "未命名图片"}`} onClick={() => { if (window.confirm("从这张知识卡片中移除图片？")) void onRemove(reference.assetId); }}><Trash size={14} /></button></div></figcaption>}
      {analysis && <div className={`knowledge-media-analysis ${analysis.status}`} role="status">{analysis.status === "screening" ? <><ArrowClockwise className="spin" size={15} /><span><strong>正在判断知识价值</strong><small>先用低清图片筛选，减少不必要的模型消耗</small></span></> : analysis.status === "analyzing" ? <><Sparkle size={15} /><span><strong>正在提取视觉证据</strong><small>读取图中文字、实体和明确关系</small></span></> : analysis.status === "error" ? <><WarningCircle size={15} /><span><strong>分析未完成</strong><small>{analysis.error}</small></span></> : analysis.result?.useful ? <><CheckCircle size={15} weight="fill" /><span><strong>{analysis.result.caption || "发现可归档的视觉知识"}</strong><small>{analysis.result.summary || `相关度 ${Math.round(analysis.result.relevanceScore * 100)}%`}</small>{analysis.result.suggestedNodes.length > 0 && <em>建议关联：{analysis.result.suggestedNodes.map((suggestion) => candidateNodes.find((candidate) => candidate.id === suggestion.nodeId)?.title ?? suggestion.nodeId).join("、")}</em>}<b>仅预览，尚未写入知识卡片或图谱</b></span></> : <><WarningCircle size={15} /><span><strong>暂不建议生成知识改动</strong><small>{analysis.result?.summary || "图片信息量或与当前知识图谱的相关度不足。"}</small><b>原图仍保留在当前知识卡片中</b></span></>}</div>}
      {reviewCandidates.length > 0 && !appliedReviewCounts[reference.assetId] && <div className="knowledge-media-review-entry"><span>发现 {reviewCandidates.length} 项可审核知识建议</span><button type="button" onClick={() => setVisualReview({ assetId: reference.assetId, candidates: reviewCandidates, selectedIds: [], drafts: Object.fromEntries(reviewCandidates.flatMap((candidate) => candidate.operation === "attach_media" || candidate.operation === "add_visual_relation" ? [] : [[candidate.id, candidate.proposedContent]])) })}><ShieldCheck size={13} />审核写入建议</button></div>}
      {Boolean(appliedReviewCounts[reference.assetId]) && <div className="knowledge-media-review-applied"><CheckCircle size={13} weight="fill" />已确认写入 {appliedReviewCounts[reference.assetId]} 项知识内容</div>}
    </figure>; })}</div>
    {pendingConsentAssetId && visionConfiguration && <div className="knowledge-vision-consent" role="alertdialog" aria-labelledby="vision-consent-title"><section><span className="knowledge-vision-consent-icon"><ShieldCheck size={20} weight="fill" /></span><div><h4 id="vision-consent-title">允许发送图片给 {visionConfiguration.providerName}？</h4><p>将发送当前图片和最多 12 个候选节点名称，用于低清筛选与必要时的高精度分析。不会发送其他知识库或历史对话。</p><small>个人 API Key 仅交给知径后端调用所选供应商，不进入分析文本或日志。本次会话只确认一次；结果不会自动修改图谱。</small></div><footer><button type="button" className="secondary-button" onClick={() => setPendingConsentAssetId(null)}>取消</button><button type="button" className="primary-button" onClick={confirmImageTransfer}><Sparkle size={14} />允许并分析</button></footer></section></div>}
    {visualReview && <div className="knowledge-vision-consent knowledge-media-review-dialog" role="alertdialog" aria-labelledby="visual-review-title"><section><span className="knowledge-vision-consent-icon"><ImageSquare size={20} weight="fill" /></span><div><h4 id="visual-review-title">审核图片知识建议</h4><p>逐项勾选需要写入的内容；摘要、可见事实和 OCR 可在确认前直接修改，关系仍需最终确认。</p><div className="knowledge-media-review-list">{visualReview.candidates.map((candidate) => { const nodeTitle = candidateNodes.find((node) => node.id === candidate.targetNodeId)?.title ?? candidate.targetNodeId; const sourceTitle = candidate.operation === "add_visual_relation" ? graphNodes.find((node) => node.id === candidate.sourceNodeId)?.title ?? candidate.sourceNodeId : ""; const title = candidate.operation === "attach_media" ? `挂载到「${nodeTitle}」` : candidate.operation === "add_visual_relation" ? `${candidate.kind === "hierarchy" ? "建立父子关系" : "建立跨节点关联"}：${sourceTitle} → ${nodeTitle}` : candidate.operation === "add_visual_summary" ? "补充视觉摘要" : candidate.operation === "add_visual_facts" ? "补充图片可见事实" : "保存 OCR 原文（待核对）"; const checked = visualReview.selectedIds.includes(candidate.id); return <article key={candidate.id}><label><input type="checkbox" aria-label={title} checked={checked} onChange={() => setVisualReview((current) => current ? { ...current, selectedIds: checked ? current.selectedIds.filter((id) => id !== candidate.id) : [...current.selectedIds, candidate.id] } : null)} /><span><strong>{title}</strong><small>{Math.round(candidate.confidence * 100)}% 置信度 · {candidate.reason}</small>{candidate.operation === "add_visual_relation" && <em>视觉证据：{candidate.visualEvidence}{candidate.textEvidenceCount ? ` · 文字证据 ${candidate.textEvidenceCount} 条` : ""}</em>}</span></label>{candidate.operation !== "attach_media" && candidate.operation !== "add_visual_relation" && <textarea aria-label={`编辑${title}`} value={visualReview.drafts[candidate.id] ?? candidate.proposedContent} onChange={(event) => setVisualReview((current) => current ? { ...current, drafts: { ...current.drafts, [candidate.id]: event.target.value } } : null)} maxLength={candidate.operation === "add_visual_ocr" ? 6000 : 1200} />}</article>; })}</div><small>本操作只复用当前知识库中的原图，不再次发送图片；完成后可使用工作台撤销恢复。</small></div><footer><button type="button" className="secondary-button" onClick={() => setVisualReview(null)}>取消</button><button type="button" className="primary-button" onClick={confirmVisualReview} disabled={!visualReview.selectedIds.length}><CheckCircle size={14} weight="fill" />确认写入 {visualReview.selectedIds.length} 项</button></footer></section></div>}
  </section>;
}

function KnowledgeDetailPanel({ node, path, relatedNodes, liveConversations, archivedConversations, sourceDocuments, description, content, knowledgeDocuments, mediaScope, visionConfiguration, focusAssetId, onAttachImages, onUpdateImage, onRemoveImage, onApplyVisualMediaReview, onClose, onShowInGraph, onAskKnowledge, onOpenNode, onOpenConversation }: { node: KnowledgeNode; path: KnowledgeNode[]; relatedNodes: KnowledgeNode[]; liveConversations: Conversation[]; archivedConversations: Conversation[]; sourceDocuments: SourceDocument[]; description: string; content?: KnowledgeDocumentContent; knowledgeDocuments: Record<string, KnowledgeDocumentContent>; mediaScope: { accountId: string; libraryId: string }; visionConfiguration?: VisionModelConfiguration; focusAssetId?: string | null; onAttachImages: (files: File[]) => Promise<{ saved: number; failed: number }>; onUpdateImage: (assetId: string, changes: { caption: string; altText: string }) => void; onRemoveImage: (assetId: string) => Promise<void>; onApplyVisualMediaReview: (candidates: VisualReviewCandidate[], decisions: Record<string, VisualKnowledgeReviewDecision>, editedContent: Record<string, string>) => number; onClose: () => void; onShowInGraph: () => void; onAskKnowledge: () => void; onOpenNode: (id: string) => void; onOpenConversation: (id: string) => void }) {
  const documentContent = migrateKnowledgeCardToV2(content ?? { sections: [{ title: "概念说明", body: description }, { title: "继续完善", body: "这个知识点还可以通过关联对话补充定义、案例、边界条件和可靠来源。" }], keyPoints: ["确认概念定义", "补充真实案例", "保留来源对话"] });
  const relationLabel = (related: KnowledgeNode) => related.id === node.primaryParentId ? "主要父级" : related.primaryParentId === node.id ? "直接下级" : "双向关联";
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [imageUploadState, setImageUploadState] = useState<"idle" | "uploading">("idle");
  const [imageUploadMessage, setImageUploadMessage] = useState("");
  const uploadImages = async (files: File[]) => {
    if (!files.length || imageUploadState === "uploading") return;
    setImageUploadState("uploading");
    setImageUploadMessage("");
    const result = await onAttachImages(files);
    setImageUploadState("idle");
    setImageUploadMessage(result.saved ? `已加入 ${result.saved} 张图片${result.failed ? `，${result.failed} 张未通过格式或大小校验` : ""}` : "没有图片通过格式与大小校验");
    if (imageInputRef.current) imageInputRef.current.value = "";
  };

  return <dialog open className="overlay knowledge-document-overlay" onCancel={(event) => { event.preventDefault(); onClose(); }}><section className="knowledge-detail-panel knowledge-document-panel">
    <header><div><span className="eyebrow"><BookOpenText size={14} />KNOWLEDGE DOCUMENT</span><h2>{node.title}</h2><p>{description}</p></div><button className="icon-button bordered" onClick={onClose} aria-label="关闭知识文档"><X size={18} /></button></header>
    <nav className="knowledge-breadcrumb" aria-label="知识层级路径">{path.map((item, index) => <span key={item.id}><button onClick={() => item.id !== node.id && onOpenNode(item.id)} disabled={item.id === node.id}>{item.title}</button>{index < path.length - 1 && <CaretRight size={12} />}</span>)}</nav>
    <div className="knowledge-detail-stats"><div><small>知识层级</small><strong>L{node.depth}</strong></div><div><small>关联节点</small><strong>{relatedNodes.length}</strong></div><div><small>全部来源</small><strong>{liveConversations.length + archivedConversations.length + sourceDocuments.length}</strong></div><div><small>来源文档</small><strong>{sourceDocuments.length}</strong></div></div>
    <div className="knowledge-document-layout">
      <article className="knowledge-document-article">
        <div className="document-lead"><div><span>知识正文</span><p>{description}</p></div><div className="knowledge-media-upload"><input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => void uploadImages(Array.from(event.target.files ?? []))} /><button type="button" className="secondary-button" disabled={imageUploadState === "uploading"} onClick={() => imageInputRef.current?.click()}><ImageSquare size={15} />{imageUploadState === "uploading" ? "正在保存…" : "添加图片"}</button></div></div>
        {imageUploadMessage && <div className="knowledge-media-upload-message" role="status">{imageUploadMessage}</div>}
        <KnowledgeCardMediaGallery content={documentContent} currentNodeId={node.id} documents={knowledgeDocuments} graphNodes={[node, ...relatedNodes]} scope={mediaScope} visionConfiguration={visionConfiguration} candidateNodes={[node, ...relatedNodes].map((candidate) => ({ id: candidate.id, title: candidate.title, summary: candidate.id === node.id ? description : undefined }))} focusAssetId={focusAssetId} onUpdate={onUpdateImage} onRemove={onRemoveImage} onApplyVisualMediaReview={onApplyVisualMediaReview} />
        {documentContent.sections.map((section) => <section className="knowledge-prose-section" key={section.title}><h3>{section.title}</h3><p>{section.body}</p></section>)}
        <section className="knowledge-takeaways"><div className="detail-section-heading"><CheckCircle size={17} weight="fill" /><div><strong>学习要点</strong><small>用于复习和继续追问</small></div></div><ul>{documentContent.keyPoints.map((point) => <li key={point}>{point}</li>)}</ul></section>
      </article>
      <aside className="knowledge-document-context">
        <section><div className="detail-section-heading"><LinkSimple size={16} /><div><strong>关联节点</strong><small>父级、下级与跨主题关系</small></div></div>{relatedNodes.length ? <div className="document-related-list">{relatedNodes.map((related) => <button key={related.id} onClick={() => onOpenNode(related.id)}><span><small>{relationLabel(related)}</small><strong>{related.title}</strong></span><ArrowRight size={13} /></button>)}</div> : <div className="detail-empty">暂无关联节点</div>}</section>
        <section className="document-source-section"><div className="detail-section-heading"><FileText size={16} /><div><strong>来源文档</strong><small>参与对话与知识卡片更新</small></div></div>{sourceDocuments.length ? <div className="document-source-list">{sourceDocuments.map((document) => <div key={document.id}><FileText size={15} /><span><strong>{document.name}</strong><small>{document.truncated ? "读取前 6 万字" : `${Math.max(1, Math.round(document.size / 1024))} KB`} · 已保留来源</small></span></div>)}</div> : <div className="detail-empty">暂无关联文档</div>}</section>
        <section className="archived-source-section"><div className="detail-section-heading"><Archive size={16} /><div><strong>已归档对话</strong><small>只读保留的知识来源</small></div></div>{archivedConversations.length ? <div className="archived-source-list">{archivedConversations.map((conversation) => <details key={conversation.id}><summary><span><strong>{conversation.title}</strong><small>{conversation.messages.length} 条消息 · {conversation.updatedAt}</small></span><CaretRight size={13} /></summary><div className="archived-message-preview">{conversation.messages.map((message) => <div key={message.id}><b>{message.role === "user" ? "你" : "知径 AI"}</b><p>{message.text}</p></div>)}</div></details>)}</div> : <div className="detail-empty">暂无关联的已归档对话</div>}</section>
        <section><div className="detail-section-heading"><ChatCircleDots size={16} /><div><strong>当前关联会话</strong><small>仍在工作台中的讨论</small></div></div>{liveConversations.length ? <div className="detail-conversation-list">{liveConversations.map((conversation) => <button key={conversation.id} onClick={() => onOpenConversation(conversation.id)}><span><strong>{conversation.title}</strong><small>{conversation.messages.length} 条消息 · {conversation.updatedAt}</small></span><ArrowRight size={13} /></button>)}</div> : <div className="detail-empty">暂无进行中的关联会话</div>}</section>
      </aside>
    </div>
    <footer><div className="detail-source-state"><BookOpenText size={15} /><span>知识卡片 · {liveConversations.length + archivedConversations.length} 个对话 · {sourceDocuments.length} 份文档 · {documentContent.mediaRefs?.length ?? 0} 张图片</span></div><div><button className="secondary-button" onClick={onShowInGraph}><Graph size={15} />查看知识图谱</button><button className="primary-button" onClick={onAskKnowledge}><ChatCircleDots size={15} />基于此知识提问</button></div></footer>
  </section></dialog>;
}

type MindMapNodeData = {
  label: string;
  meta: string;
  isRoot: boolean;
  important: boolean;
  detached: boolean;
  level: number;
};
type MindMapFlowNode = Node<MindMapNodeData, "mindmap">;
type GraphPreviewState = { nodeId: string; left: number; top: number; width: number; placement: "left" | "right" | "stacked-above" | "stacked-below" };
type GraphContextMenuState = { nodeId: string; x: number; y: number; mode: "menu" | "rename" | "child"; draft: string };
type GraphEdgeContextMenuState = { edgeId: string; x: number; y: number };
type GraphTraceDirection = "upstream" | "downstream";
type GraphRelationship = { id: string; source: string; target: string };
type GraphReachability = { direction: GraphTraceDirection; originId: string; nodeIds: string[]; edgeIds: string[]; depths: Map<string, number>; maxDepth: number };
type GraphCameraReason = "node" | "search" | "trace" | "overview";
type GraphCameraOptions = { reason: GraphCameraReason; includeNeighbors?: boolean; padding: number; minZoom: number; maxZoom: number; duration: number; targetId?: string };

function graphMotionDuration(duration: number) {
  if (typeof window === "undefined" || document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  return duration;
}

const graphCameraEase = (progress: number) => 1 - Math.pow(1 - progress, 3);

// Adapted from Archify's authored-reachability contract (MIT): traverse only
// persisted directed relationships and never infer topology from canvas geometry.
function computeGraphReachability(originId: string, direction: GraphTraceDirection, relationships: GraphRelationship[]): GraphReachability {
  const adjacency = new Map<string, { next: string; edgeId: string }[]>();
  relationships.forEach((relationship) => {
    const from = direction === "downstream" ? relationship.source : relationship.target;
    const next = direction === "downstream" ? relationship.target : relationship.source;
    const bucket = adjacency.get(from) ?? [];
    if (!bucket.some((item) => item.next === next && item.edgeId === relationship.id)) bucket.push({ next, edgeId: relationship.id });
    adjacency.set(from, bucket);
  });

  const depths = new Map<string, number>([[originId, 0]]);
  const nodeIds = [originId];
  const queue = [originId];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    (adjacency.get(current) ?? []).forEach(({ next }) => {
      if (depths.has(next)) return;
      depths.set(next, (depths.get(current) ?? 0) + 1);
      nodeIds.push(next);
      queue.push(next);
    });
  }

  const reached = new Set(nodeIds);
  const edgeIds = relationships.filter((relationship) => reached.has(relationship.source) && reached.has(relationship.target)).map((relationship) => relationship.id);
  const maxDepth = nodeIds.reduce((maximum, id) => Math.max(maximum, depths.get(id) ?? 0), 0);
  return { direction, originId, nodeIds, edgeIds, depths, maxDepth };
}

function MindMapNode({ data, isConnectable }: NodeProps<MindMapFlowNode>) {
  return <div className={`mindmap-node-card level-${Math.min(data.level, 4)} ${data.isRoot ? "root" : ""} ${data.detached ? "detached" : ""}`}>
    <Handle id="top" type="source" position={Position.Top} isConnectable={isConnectable} title={isConnectable ? "从上方拉出连线" : undefined}>{isConnectable && <span><ArrowRight size={16} weight="bold" /></span>}</Handle>
    <Handle id="bottom" type="source" position={Position.Bottom} isConnectable={isConnectable} title={isConnectable ? "从下方拉出连线" : undefined}>{isConnectable && <span><ArrowRight size={16} weight="bold" /></span>}</Handle>
    <Handle id="left" type="source" position={Position.Left} isConnectable={isConnectable} title={isConnectable ? "从左侧拉出连线" : undefined}>{isConnectable && <span><ArrowRight size={16} weight="bold" /></span>}</Handle>
    <Handle id="right" type="source" position={Position.Right} isConnectable={isConnectable} title={isConnectable ? "从右侧拉出连线" : undefined}>{isConnectable && <span><ArrowRight size={16} weight="bold" /></span>}</Handle>
    <span className="graph-node-hover-action" aria-hidden="true"><BookOpenText size={15} weight="duotone" /></span>
    {data.important && <span className="graph-priority-mark" title="重点知识点"><Star size={16} weight="fill" /></span>}
    <div className="flow-node-label"><strong>{data.label}</strong><small>{data.meta}</small></div>
  </div>;
}

function GraphNodePreview({ node, description, preview, onOpenDetail, onPointerEnter, onPointerLeave }: { node: KnowledgeNode; description?: string; preview: GraphPreviewState; onOpenDetail: (id: string) => void; onPointerEnter: () => void; onPointerLeave: () => void }) {
  return <aside className={`mindmap-node-preview ${preview.placement}`} style={{ left: preview.left, top: preview.top, width: preview.width }} role="region" aria-label={`${node.title} 知识卡预览`} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave} onPointerDown={(event) => event.stopPropagation()}>
    <header><span><BookOpenText size={12} weight="fill" />知识释义</span><small>{node.detached ? "未连接" : node.primaryParentId ? `${node.depth}级` : "中心"}</small></header>
    <strong>{node.title}</strong>
    <p>{description ?? knowledgeDescriptions[node.id] ?? `“${node.title}”的知识卡片正在持续完善。`}</p>
    <button className="graph-preview-detail-button" onClick={() => onOpenDetail(node.id)}><BookOpenText size={13} />查看知识文档<CaretRight size={12} /></button>
  </aside>;
}

const mindMapNodeTypes = { mindmap: MindMapNode };

function KnowledgeGraph({ nodes, documents, importantNodeIds, onToggleImportant, onOpenDetail, onUpdateNode, onMoveNode, onConnectNodes, onDisconnectNodes, onMakePrimary, onCreateNode, onDeleteNode, onExpand, digestReview = null, onFinishDigestReview, onUndoDigestReview, arrangeRevision = 0, expanded = false, active = true }: {
  nodes: KnowledgeNode[];
  documents: Record<string, KnowledgeDocumentContent>;
  importantNodeIds: string[];
  onToggleImportant: (id: string) => void;
  onOpenDetail: (id: string) => void;
  onUpdateNode: (id: string, changes: { title: string; primaryParentId?: string; additionalParentIds: string[] }) => boolean;
  onMoveNode: (id: string, position: { x: number; y: number }) => void;
  onConnectNodes: (sourceId: string, targetId: string) => void;
  onDisconnectNodes: (parentId: string, childId: string) => void;
  onMakePrimary: (parentId: string, childId: string) => void;
  onCreateNode: (position: { x: number; y: number }, parentId?: string) => string;
  onDeleteNode: (id: string) => boolean;
  onExpand?: () => void;
  digestReview?: DigestGraphReview | null;
  onFinishDigestReview?: () => void;
  onUndoDigestReview?: () => void;
  arrangeRevision?: number;
  expanded?: boolean;
  active?: boolean;
}) {
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const [traceDirection, setTraceDirection] = useState<GraphTraceDirection | null>(null);
  const [traceOriginId, setTraceOriginId] = useState<string | null>(null);
  const [graphQuery, setGraphQuery] = useState("");
  const [cameraMoving, setCameraMoving] = useState(false);
  const [cameraTargetId, setCameraTargetId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [graphContextMenu, setGraphContextMenu] = useState<GraphContextMenuState | null>(null);
  const [graphEdgeContextMenu, setGraphEdgeContextMenu] = useState<GraphEdgeContextMenuState | null>(null);
  const graphSearchRef = useRef<HTMLInputElement>(null);
  const graphRelationships = useMemo<GraphRelationship[]>(() => nodes.flatMap((node) => {
    const primary = node.primaryParentId ? [{ id: `primary-${node.primaryParentId}-${node.id}`, source: node.primaryParentId, target: node.id }] : [];
    const related = node.additionalParentIds.map((parentId) => ({ id: `related-${parentId}-${node.id}`, source: parentId, target: node.id }));
    return [...primary, ...related];
  }), [nodes]);
  const traceResult = useMemo(() => traceDirection && traceOriginId ? computeGraphReachability(traceOriginId, traceDirection, graphRelationships) : null, [graphRelationships, traceDirection, traceOriginId]);
  const traceNodeIds = useMemo(() => new Set(traceResult?.nodeIds ?? []), [traceResult]);
  const traceEdgeIds = useMemo(() => new Set(traceResult?.edgeIds ?? []), [traceResult]);
  const digestReviewNodeIds = useMemo(() => new Set(digestReview?.nodeIds ?? []), [digestReview]);
  const digestReviewEdgeIds = useMemo(() => new Set(digestReview?.edgeIds ?? []), [digestReview]);
  const sourceNodes = useMemo<MindMapFlowNode[]>(() => nodes.map((node) => ({
    id: node.id,
    type: "mindmap",
    position: { x: node.position.x - (knowledgeNodeWidth(node.title, node.depth) - 168) / 2, y: node.position.y },
    data: {
      label: node.title,
      meta: node.detached ? "未连接节点" : !node.primaryParentId ? "中心主题" : `${node.depth}级节点`,
      isRoot: !node.primaryParentId && !node.detached,
      important: importantNodeIds.includes(node.id),
      detached: Boolean(node.detached),
      level: node.depth,
    },
    className: `flow-node ${node.detached ? "detached" : ""} ${traceResult ? traceNodeIds.has(node.id) ? "trace-match" : "trace-muted" : ""} ${digestReview ? digestReviewNodeIds.has(node.id) ? "digest-review-changed" : "digest-review-muted" : ""} ${traceOriginId === node.id && traceResult ? "trace-origin" : ""} ${cameraTargetId === node.id ? "camera-target" : ""} ${selectedNodeId === node.id ? "node-selected" : ""}`,
    style: { width: knowledgeNodeWidth(node.title, node.depth) },
    selected: selectedNodeId === node.id,
    deletable: false,
    zIndex: 2,
  })), [cameraTargetId, digestReview, digestReviewNodeIds, importantNodeIds, nodes, selectedNodeId, traceNodeIds, traceOriginId, traceResult]);
  const baseEdges = useMemo<Edge[]>(() => nodes.flatMap((node) => {
    const primaryParent = node.primaryParentId ? nodeById.get(node.primaryParentId) : undefined;
    const primary = primaryParent ? [{
      id: `primary-${primaryParent.id}-${node.id}`,
      source: primaryParent.id,
      target: node.id,
      sourceHandle: "bottom",
      targetHandle: "top",
      type: Math.abs(node.position.x - primaryParent.position.x) < 1 ? "straight" : "step",
      className: "primary-edge",
      deletable: false,
      selectable: true,
      interactionWidth: 52,
      zIndex: 0,
      pathOptions: { borderRadius: 8, offset: 20 },
    }] : [];
    const related = node.additionalParentIds.flatMap((parentId) => {
      const parent = nodeById.get(parentId);
      if (!parent) return [];
      const targetOnRight = node.position.x >= parent.position.x;
      return [{
        id: `related-${parentId}-${node.id}`,
        source: parentId,
        target: node.id,
        sourceHandle: targetOnRight ? "right" : "left",
        targetHandle: targetOnRight ? "left" : "right",
        type: "default",
        className: "related-edge",
        animated: true,
        deletable: false,
        selectable: true,
        interactionWidth: 52,
        zIndex: 0,
      }];
    });
    return [...primary, ...related];
  }), [nodeById, nodes]);
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState(sourceNodes);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [graphPreview, setGraphPreview] = useState<GraphPreviewState | null>(null);
  const [graphZoom, setGraphZoom] = useState(expanded ? 0.85 : 0.72);
  const minimumGraphZoom = expanded ? 0.5 : 0.28;
  const overviewPadding = expanded ? 0.14 : 0.18;
  const overviewMinZoom = expanded ? 0.62 : minimumGraphZoom;
  const flowCanvasRef = useRef<HTMLDivElement>(null);
  const flowInstanceRef = useRef<ReactFlowInstance<MindMapFlowNode> | null>(null);
  const cameraGenerationRef = useRef(0);
  const cameraFrameTimerRef = useRef<number | null>(null);
  const cameraSettlingTimerRef = useRef<number | null>(null);
  const previewCloseTimerRef = useRef<number | null>(null);
  const previewOpenTimerRef = useRef<number | null>(null);
  const previewPointerInsideRef = useRef(false);
  const appliedArrangeRevisionRef = useRef(arrangeRevision);
  const graphContextInputRef = useRef<HTMLInputElement>(null);
  const edges = useMemo<Edge[]>(() => baseEdges.map((edge) => ({
    ...edge,
    className: `${edge.className ?? ""} ${traceResult ? traceEdgeIds.has(edge.id) ? "trace-match" : "trace-muted" : ""} ${digestReview ? digestReviewEdgeIds.has(edge.id) ? "digest-review-changed" : "digest-review-muted" : ""}`.trim(),
    selected: edge.id === selectedEdgeId,
  })), [baseEdges, digestReview, digestReviewEdgeIds, selectedEdgeId, traceEdgeIds, traceResult]);

  useEffect(() => setFlowNodes(sourceNodes), [sourceNodes, setFlowNodes]);
  useEffect(() => {
    if (!active || !nodes.length) return;
    // The compact graph remains mounted behind library/settings overlays. Wait
    // until the revealed panel has a measurable size, then frame the full map.
    const timer = window.setTimeout(() => {
      void flowInstanceRef.current?.fitView({
        padding: overviewPadding,
        minZoom: overviewMinZoom,
        maxZoom: expanded ? 1 : 0.9,
        duration: graphMotionDuration(320),
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [active, expanded, nodes.length, overviewMinZoom, overviewPadding]);
  useEffect(() => {
    if (!expanded || arrangeRevision === appliedArrangeRevisionRef.current) return;
    appliedArrangeRevisionRef.current = arrangeRevision;
    setFlowNodes(sourceNodes);
    setSelectedEdgeId(null);
    setSelectedNodeId(null);
    setEditingId(null);
    setGraphPreview(null);
    const timer = window.setTimeout(() => {
      void flowInstanceRef.current?.fitView({ padding: 0.12, minZoom: 0.65, maxZoom: 1, duration: graphMotionDuration(360) });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [arrangeRevision, expanded, setFlowNodes, sourceNodes]);
  useEffect(() => () => {
    if (cameraFrameTimerRef.current !== null) window.clearTimeout(cameraFrameTimerRef.current);
    if (cameraSettlingTimerRef.current !== null) window.clearTimeout(cameraSettlingTimerRef.current);
    if (previewCloseTimerRef.current !== null) window.clearTimeout(previewCloseTimerRef.current);
    if (previewOpenTimerRef.current !== null) window.clearTimeout(previewOpenTimerRef.current);
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const canvas = flowCanvasRef.current;
    if (!canvas) return;
    const suppressPreviewForConnection = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest(".react-flow__handle")) return;
      previewPointerInsideRef.current = false;
      if (previewOpenTimerRef.current !== null) window.clearTimeout(previewOpenTimerRef.current);
      if (previewCloseTimerRef.current !== null) window.clearTimeout(previewCloseTimerRef.current);
      setGraphPreview(null);
    };
    canvas.addEventListener("pointerover", suppressPreviewForConnection);
    return () => canvas.removeEventListener("pointerover", suppressPreviewForConnection);
  }, [expanded]);
  useEffect(() => {
    if (!graphContextMenu || graphContextMenu.mode === "menu") return;
    const frame = window.requestAnimationFrame(() => graphContextInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [graphContextMenu]);
  useEffect(() => {
    if (!expanded || !selectedEdgeId) return;
    const deleteSelectedEdge = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      const edge = baseEdges.find((item) => item.id === selectedEdgeId);
      if (!edge) return;
      event.preventDefault();
      onDisconnectNodes(edge.source, edge.target);
      setSelectedEdgeId(null);
    };
    window.addEventListener("keydown", deleteSelectedEdge);
    return () => window.removeEventListener("keydown", deleteSelectedEdge);
  }, [baseEdges, expanded, onDisconnectNodes, selectedEdgeId]);
  useEffect(() => {
    if (!expanded || !selectedNodeId || selectedEdgeId) return;
    const requestSelectedNodeDelete = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      if (onDeleteNode(selectedNodeId)) {
        setSelectedNodeId(null);
        setEditingId(null);
      }
    };
    window.addEventListener("keydown", requestSelectedNodeDelete);
    return () => window.removeEventListener("keydown", requestSelectedNodeDelete);
  }, [expanded, onDeleteNode, selectedEdgeId, selectedNodeId]);
  const graphStructureKey = useMemo(() => nodes.map((node) => `${node.id}:${node.title}:${node.primaryParentId ?? "root"}:${node.detached ? "detached" : "connected"}`).join("|"), [nodes]);
  useEffect(() => {
    if (!nodes.length || !flowInstanceRef.current) return;
    const timer = window.setTimeout(() => {
      void flowInstanceRef.current?.fitView({ padding: overviewPadding, minZoom: overviewMinZoom, maxZoom: expanded ? 1 : 0.9, duration: graphMotionDuration(360) });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [expanded, graphStructureKey, nodes.length, overviewMinZoom, overviewPadding]);
  useEffect(() => {
    if (!expanded) return;
    const handleGraphShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isField = target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (event.key === "/" && !isField) {
        event.preventDefault();
        graphSearchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleGraphShortcut);
    return () => window.removeEventListener("keydown", handleGraphShortcut);
  }, [expanded]);
  const editingNode = nodes.find((node) => node.id === editingId);
  const editingUpstream = useMemo(() => editingNode ? computeGraphReachability(editingNode.id, "upstream", graphRelationships) : null, [editingNode, graphRelationships]);
  const editingDownstream = useMemo(() => editingNode ? computeGraphReachability(editingNode.id, "downstream", graphRelationships) : null, [editingNode, graphRelationships]);
  const normalizedGraphQuery = graphQuery.trim().toLocaleLowerCase("zh-CN");
  const graphSearchResults = useMemo(() => {
    if (!normalizedGraphQuery) return [];
    return nodes.filter((node) => `${node.id} ${node.title} ${documents[node.id]?.summary ?? knowledgeDescriptions[node.id] ?? ""}`.toLocaleLowerCase("zh-CN").includes(normalizedGraphQuery)).slice(0, 6);
  }, [documents, nodes, normalizedGraphQuery]);

  const clearTrace = () => {
    setTraceDirection(null);
    setTraceOriginId(null);
  };

  // Archify-inspired semantic camera: frame authored knowledge regions without
  // changing node geometry. A newer move supersedes stale UI state from older moves.
  const interruptGraphCamera = () => {
    cameraGenerationRef.current += 1;
    if (cameraFrameTimerRef.current !== null) window.clearTimeout(cameraFrameTimerRef.current);
    if (cameraSettlingTimerRef.current !== null) window.clearTimeout(cameraSettlingTimerRef.current);
    cameraFrameTimerRef.current = null;
    cameraSettlingTimerRef.current = null;
    setCameraMoving(false);
    setCameraTargetId(null);
  };

  const frameGraphNodes = (requestedIds: string[], options: GraphCameraOptions) => {
    const instance = flowInstanceRef.current;
    if (!instance) return;
    const availableIds = new Set(nodes.map((node) => node.id));
    const framedIds = new Set(requestedIds.filter((id) => availableIds.has(id)));
    if (options.includeNeighbors) {
      graphRelationships.forEach((relationship) => {
        if (framedIds.has(relationship.source) || framedIds.has(relationship.target)) {
          framedIds.add(relationship.source);
          framedIds.add(relationship.target);
        }
      });
    }
    const targetIds = [...framedIds];
    if (!targetIds.length && options.reason !== "overview") return;

    const generation = cameraGenerationRef.current + 1;
    cameraGenerationRef.current = generation;
    if (cameraFrameTimerRef.current !== null) window.clearTimeout(cameraFrameTimerRef.current);
    if (cameraSettlingTimerRef.current !== null) window.clearTimeout(cameraSettlingTimerRef.current);
    const duration = graphMotionDuration(options.duration);
    setGraphPreview(null);
    setCameraMoving(duration > 0);
    setCameraTargetId(options.targetId ?? null);
    cameraFrameTimerRef.current = window.setTimeout(() => {
      const fitOptions = {
        padding: options.padding,
        minZoom: options.minZoom,
        maxZoom: options.maxZoom,
        duration,
        ease: graphCameraEase,
        interpolate: "smooth" as const,
      };
      void (targetIds.length ? instance.fitView({ ...fitOptions, nodes: targetIds.map((id) => ({ id })) }) : instance.fitView(fitOptions));
      cameraSettlingTimerRef.current = window.setTimeout(() => {
        if (cameraGenerationRef.current !== generation) return;
        setCameraMoving(false);
        setCameraTargetId(null);
      }, duration + (duration ? 240 : 0));
    }, 16);
  };

  const openEditor = (id: string) => {
    const node = nodes.find((item) => item.id === id);
    if (!node) return;
    if (traceOriginId && traceOriginId !== id) clearTrace();
    setEditingId(id);
    setSelectedNodeId(id);
    setEditTitle(node.title);
    setGraphPreview(null);
  };

  const focusGraphNode = (id: string) => {
    setGraphQuery("");
    setSelectedEdgeId(null);
    clearTrace();
    if (expanded) openEditor(id);
    else setSelectedNodeId(id);
    frameGraphNodes([id], { reason: "search", includeNeighbors: true, padding: 0.62, minZoom: 0.78, maxZoom: 1.16, duration: 440, targetId: id });
  };

  const applyTrace = (direction: GraphTraceDirection) => {
    if (!editingNode) return;
    if (traceDirection === direction && traceOriginId === editingNode.id) {
      clearTrace();
      frameGraphNodes(nodes.map((node) => node.id), { reason: "overview", padding: expanded ? 0.12 : 0.16, minZoom: expanded ? 0.65 : 0.72, maxZoom: expanded ? 1 : 0.9, duration: 420 });
      return;
    }
    const result = computeGraphReachability(editingNode.id, direction, graphRelationships);
    if (result.nodeIds.length <= 1) return;
    setTraceOriginId(editingNode.id);
    setTraceDirection(direction);
    setSelectedEdgeId(null);
    setGraphPreview(null);
    frameGraphNodes(result.nodeIds, { reason: "trace", padding: 0.3, minZoom: 0.62, maxZoom: 1.06, duration: 480, targetId: editingNode.id });
  };

  const resetGraphView = () => {
    setGraphQuery("");
    clearTrace();
    setSelectedEdgeId(null);
    setGraphPreview(null);
    frameGraphNodes(nodes.map((node) => node.id), { reason: "overview", padding: overviewPadding, minZoom: overviewMinZoom, maxZoom: expanded ? 1 : 0.9, duration: 420 });
  };

  const saveEditor = () => {
    if (!editingNode) return;
    onUpdateNode(editingNode.id, { title: editTitle, primaryParentId: editingNode.primaryParentId, additionalParentIds: editingNode.additionalParentIds });
  };

  const connect = (connection: Connection) => {
    if (connection.source && connection.target) {
      clearTrace();
      onConnectNodes(connection.source, connection.target);
    }
  };

  const createNode = (parentId?: string) => {
    const canvas = flowCanvasRef.current;
    const instance = flowInstanceRef.current;
    const rect = canvas?.getBoundingClientRect();
    const projected = instance && rect ? instance.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }) : { x: 0, y: 0 };
    const parent = parentId ? nodes.find((node) => node.id === parentId) : undefined;
    const position = parent ? { x: parent.position.x, y: parent.position.y + 142 } : { x: projected.x - 70, y: projected.y - 32 };
    const id = onCreateNode(position, parentId);
    setEditingId(id);
    setSelectedNodeId(id);
    setEditTitle("未命名知识点");
    setGraphPreview(null);
  };

  const removeSelectedNode = () => {
    if (editingNode && onDeleteNode(editingNode.id)) setEditingId(null);
  };

  const deleteGraphNodes = (deletedNodes: MindMapFlowNode[]) => {
    const node = deletedNodes[0];
    if (!node) return;
    if (!onDeleteNode(node.id)) setFlowNodes(sourceNodes);
    if (editingId === node.id) setEditingId(null);
  };

  const selectGraphEdge = (event: ReactMouseEvent, edge: Edge) => {
    event.stopPropagation();
    setSelectedEdgeId(edge.id);
    setGraphEdgeContextMenu(null);
    setEditingId(null);
    clearTrace();
    setGraphPreview(null);
  };

  const openGraphEdgeContextMenu = (event: ReactMouseEvent, edge: Edge) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
    setEditingId(null);
    setGraphContextMenu(null);
    setGraphPreview(null);
    setGraphEdgeContextMenu({ edgeId: edge.id, x: Math.min(event.clientX, window.innerWidth - 205), y: Math.min(event.clientY, window.innerHeight - 230) });
  };

  const showGraphPreview = (event: ReactMouseEvent, nodeId: string) => {
    previewPointerInsideRef.current = false;
    if (previewCloseTimerRef.current !== null) window.clearTimeout(previewCloseTimerRef.current);
    if (previewOpenTimerRef.current !== null) window.clearTimeout(previewOpenTimerRef.current);
    const canvas = flowCanvasRef.current;
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    const nodeRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const gap = 34;
    const estimatedHeight = 158;
    const width = Math.min(216, Math.max(176, canvasRect.width - 16));
    const nodeLeft = nodeRect.left - canvasRect.left;
    const nodeRight = nodeRect.right - canvasRect.left;
    const roomRight = canvasRect.width - nodeRight;
    const roomLeft = nodeLeft;
    let placement: GraphPreviewState["placement"] = "right";
    let left = nodeRight + gap;
    let top = Math.max(8, Math.min(nodeRect.top + nodeRect.height / 2 - canvasRect.top - estimatedHeight / 2, canvasRect.height - estimatedHeight - 8));
    if (roomRight < width + gap && roomLeft >= width + gap) {
      placement = "left";
      left = nodeLeft - width - gap;
    } else if (roomRight < width + gap) {
      placement = "stacked-below";
      left = Math.max(8, (canvasRect.width - width) / 2);
      const below = nodeRect.bottom - canvasRect.top + gap;
      if (below + estimatedHeight <= canvasRect.height - 8) top = below;
      else {
        placement = "stacked-above";
        top = Math.max(8, nodeRect.top - canvasRect.top - estimatedHeight - gap);
      }
    }
    const nextPreview = { nodeId, left, top, width, placement } satisfies GraphPreviewState;
    previewOpenTimerRef.current = window.setTimeout(() => {
      previewOpenTimerRef.current = null;
      if (expanded && flowCanvasRef.current?.querySelector(".react-flow__handle:hover")) return;
      setGraphPreview(nextPreview);
    }, 320);
  };

  const scheduleGraphPreviewClose = () => {
    if (previewOpenTimerRef.current !== null) {
      window.clearTimeout(previewOpenTimerRef.current);
      previewOpenTimerRef.current = null;
    }
    if (previewCloseTimerRef.current !== null) window.clearTimeout(previewCloseTimerRef.current);
    previewCloseTimerRef.current = window.setTimeout(() => {
      if (!previewPointerInsideRef.current) setGraphPreview(null);
    }, 420);
  };

  const keepGraphPreviewOpen = () => {
    previewPointerInsideRef.current = true;
    if (previewOpenTimerRef.current !== null) window.clearTimeout(previewOpenTimerRef.current);
    if (previewCloseTimerRef.current !== null) window.clearTimeout(previewCloseTimerRef.current);
  };

  const releaseGraphPreview = () => {
    previewPointerInsideRef.current = false;
    scheduleGraphPreviewClose();
  };

  const openGraphContextMenu = (event: ReactMouseEvent, nodeId: string) => {
    event.preventDefault();
    event.stopPropagation();
    const node = nodes.find((item) => item.id === nodeId);
    if (!node) return;
    setSelectedNodeId(nodeId);
    if (expanded) openEditor(nodeId);
    setGraphPreview(null);
    setGraphContextMenu({ nodeId, x: Math.min(event.clientX, window.innerWidth - 184), y: Math.min(event.clientY, window.innerHeight - 238), mode: "menu", draft: node.title });
  };

  const contextMenuNode = graphContextMenu ? nodes.find((node) => node.id === graphContextMenu.nodeId) : undefined;

  const submitGraphContextAction = () => {
    if (!graphContextMenu || !contextMenuNode) return;
    const title = graphContextMenu.draft.trim();
    if (!title) return;
    if (graphContextMenu.mode === "rename") {
      onUpdateNode(contextMenuNode.id, { title, primaryParentId: contextMenuNode.primaryParentId, additionalParentIds: contextMenuNode.additionalParentIds });
      setEditTitle(title);
    } else if (graphContextMenu.mode === "child") {
      const id = onCreateNode({ x: contextMenuNode.position.x, y: contextMenuNode.position.y + 142 }, contextMenuNode.id);
      onUpdateNode(id, { title, primaryParentId: contextMenuNode.id, additionalParentIds: [] });
      setSelectedNodeId(id);
    }
    setGraphContextMenu(null);
  };

  const previewNode = graphPreview ? nodes.find((node) => node.id === graphPreview.nodeId) : undefined;
  const selectedEdge = selectedEdgeId ? baseEdges.find((edge) => edge.id === selectedEdgeId) : undefined;
  const contextEdge = graphEdgeContextMenu ? baseEdges.find((edge) => edge.id === graphEdgeContextMenu.edgeId) : undefined;
  const contextEdgeSource = contextEdge ? nodeById.get(contextEdge.source) : undefined;
  const contextEdgeTarget = contextEdge ? nodeById.get(contextEdge.target) : undefined;

  const setGraphScale = (value: number) => {
    const nextZoom = Math.round(Math.min(1.6, Math.max(minimumGraphZoom, value)) * 100) / 100;
    setGraphPreview(null);
    setGraphZoom(nextZoom);
    interruptGraphCamera();
    void flowInstanceRef.current?.zoomTo(nextZoom, { duration: graphMotionDuration(160) });
  };

  const initializeGraph = (instance: ReactFlowInstance<MindMapFlowNode>) => {
    flowInstanceRef.current = instance;
    window.setTimeout(() => {
      void instance.fitView({ padding: overviewPadding, minZoom: overviewMinZoom, maxZoom: expanded ? 1 : 0.9, duration: 0 });
    }, 60);
  };

  const graphFinder = <div className={`graph-node-finder ${expanded ? "" : "compact"}`}>
    <MagnifyingGlass size={13} />
    <input ref={graphSearchRef} type="search" value={graphQuery} onChange={(event) => setGraphQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && graphSearchResults[0]) { event.preventDefault(); focusGraphNode(graphSearchResults[0].id); } }} placeholder="搜索知识节点" aria-label="搜索知识图谱节点" autoComplete="off" />
    {graphQuery && <button onClick={() => { setGraphQuery(""); graphSearchRef.current?.focus(); }} aria-label="清空节点搜索"><X size={12} /></button>}
    {graphQuery && <div className="graph-finder-results" role="listbox" aria-label="知识节点搜索结果">
      {graphSearchResults.length ? graphSearchResults.map((node) => <button key={node.id} role="option" aria-selected="false" onClick={() => focusGraphNode(node.id)}><span><strong>{node.title}</strong><small>{node.detached ? "未连接节点" : node.primaryParentId ? `${node.depth}级节点` : "中心主题"} · {[...getAncestors(nodes, node.id), node.id].map((id) => nodes.find((item) => item.id === id)?.title).filter(Boolean).join(" / ")}</small></span><CaretRight size={13} /></button>) : <p>没有匹配的知识节点</p>}
    </div>}
  </div>;

  const zoomControls = <div className="graph-zoom-control" onPointerDown={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()} aria-label="知识图谱缩放控制">
    <button onClick={() => setGraphScale(graphZoom + 0.15)} aria-label="放大知识图谱" title="放大 15%"><Plus size={13} /></button>
    <input type="range" min={minimumGraphZoom} max="1.6" step="0.05" value={graphZoom} onChange={(event) => setGraphScale(Number(event.target.value))} aria-label="知识图谱缩放" aria-valuetext={`${Math.round(graphZoom * 100)}%`} />
    <button onClick={() => setGraphScale(graphZoom - 0.15)} aria-label="缩小知识图谱" title="缩小 15%"><Minus size={13} /></button>
    <output>{Math.round(graphZoom * 100)}%</output>
  </div>;

  return <div className={`knowledge-graph flow-graph ${expanded ? "expanded" : ""} ${traceResult ? "trace-active" : ""} ${digestReview ? "digest-review-active" : ""} ${cameraMoving ? "camera-moving" : ""}`}>
    {digestReview && <section className="digest-graph-review" role="status" aria-label="本次消化变更复核"><span><Sparkle size={17} weight="fill" /><strong>已写入 {digestReview.appliedCount} 项变更</strong></span><div><button className="digest-review-undo" onClick={onUndoDigestReview}><ArrowCounterClockwise size={14} />全部撤销</button><button className="digest-review-finish" onClick={onFinishDigestReview}><CheckCircle size={14} weight="fill" />完成复核</button></div></section>}
    {expanded && <div className="graph-workbench-toolbar">
      <button className="graph-create-button" onClick={() => createNode()} disabled={Boolean(digestReview)} title={digestReview ? "完成本次消化复核后可继续编辑" : undefined}><Plus size={14} weight="bold" />新建空白节点</button>
      {graphFinder}
      <button className="graph-map-button" onClick={resetGraphView} title="清除追踪并显示完整图谱"><TreeStructure size={14} />显示全图</button>
      {cameraMoving ? <b className="graph-camera-chip"><i />镜头平滑聚焦中</b> : traceResult ? <b className="graph-trace-chip">{traceResult.direction === "upstream" ? "上游" : "下游"}追踪 · {Math.max(0, traceResult.nodeIds.length - 1)} 个节点 · {traceResult.edgeIds.length} 条关系</b> : selectedEdge ? <b className={`selected-edge-chip ${String(selectedEdge.className).includes("primary-edge") ? "primary" : "related"}`}><i />已选中{String(selectedEdge.className).includes("primary-edge") ? "层级线" : "关联线"} · Delete 删除</b> : <span>搜索定位节点；单击任意连线可选中</span>}
      {zoomControls}
    </div>}
    <div ref={flowCanvasRef} className="flow-canvas">
      {!expanded && graphFinder}
      {!expanded && <span className="graph-browse-badge"><BookOpenText size={12} />浏览模式 · 全屏后可编辑</span>}
      {!expanded && <button className="graph-compact-fit-button" onClick={resetGraphView} aria-label="显示完整知识图谱" title="恢复缩放并显示全部节点"><TreeStructure size={13} />显示全图</button>}
      <ReactFlow
        nodeTypes={mindMapNodeTypes}
        nodes={flowNodes}
        edges={edges}
        onInit={initializeGraph}
        onViewportChange={(viewport) => setGraphZoom(viewport.zoom)}
        onNodesChange={onNodesChange}
        onNodesDelete={expanded && !digestReview ? deleteGraphNodes : undefined}
        onNodeMouseEnter={(event, node) => showGraphPreview(event, node.id)}
        onNodeMouseLeave={scheduleGraphPreviewClose}
        onNodeContextMenu={expanded && !digestReview ? (event, node) => openGraphContextMenu(event, node.id) : undefined}
        onEdgeContextMenu={expanded && !digestReview ? openGraphEdgeContextMenu : undefined}
        onMoveStart={(event) => { setGraphPreview(null); setGraphContextMenu(null); setGraphEdgeContextMenu(null); if (event) interruptGraphCamera(); }}
        onNodeClick={(_, node) => { setSelectedEdgeId(null); setGraphEdgeContextMenu(null); setSelectedNodeId(node.id); if (expanded) openEditor(node.id); frameGraphNodes([node.id], { reason: "node", includeNeighbors: true, padding: expanded ? 0.58 : 0.72, minZoom: expanded ? 0.76 : 0.72, maxZoom: expanded ? 1.14 : 1.08, duration: 400, targetId: node.id }); }}
        onNodeDragStart={() => { setGraphPreview(null); setGraphContextMenu(null); setGraphEdgeContextMenu(null); interruptGraphCamera(); }}
        onNodeDragStop={expanded && !digestReview ? (_, node) => {
          const source = nodes.find((item) => item.id === node.id);
          const width = source ? knowledgeNodeWidth(source.title, source.depth) : 168;
          onMoveNode(node.id, { x: node.position.x + (width - 168) / 2, y: node.position.y });
        } : undefined}
        onConnect={expanded && !digestReview ? connect : undefined}
        onEdgeClick={expanded ? selectGraphEdge : undefined}
        onPaneClick={() => { setSelectedEdgeId(null); setSelectedNodeId(null); setGraphPreview(null); setGraphContextMenu(null); setGraphEdgeContextMenu(null); }}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={64}
        deleteKeyCode={expanded && !digestReview ? ["Backspace", "Delete"] : null}
        nodesDraggable={expanded && !digestReview}
        nodesConnectable={expanded && !digestReview}
        elementsSelectable={expanded}
        edgesFocusable={expanded}
        minZoom={minimumGraphZoom}
        maxZoom={1.6}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#ddd8e5" />
        {expanded && <MiniMap pannable zoomable nodeColor="#d7d2df" />}
      </ReactFlow>
      {graphPreview && previewNode && <GraphNodePreview node={previewNode} description={documents[previewNode.id]?.summary} preview={graphPreview} onOpenDetail={(id) => { setGraphPreview(null); onOpenDetail(id); }} onPointerEnter={keepGraphPreviewOpen} onPointerLeave={releaseGraphPreview} />}
      {graphEdgeContextMenu && contextEdge && contextEdgeSource && contextEdgeTarget && <div className="graph-context-menu edge-context-menu" style={{ left: graphEdgeContextMenu.x, top: graphEdgeContextMenu.y }} onPointerDown={(event) => event.stopPropagation()} role="menu" aria-label={`${contextEdgeSource.title} 到 ${contextEdgeTarget.title} 连线操作`}>
        <header><strong>{String(contextEdge.className).includes("primary-edge") ? "主要层级" : "跨主题关联"}</strong><small>{contextEdgeSource.title} → {contextEdgeTarget.title}</small></header>
        <button onClick={() => { setGraphEdgeContextMenu(null); focusGraphNode(contextEdge.source); }}><Graph size={14} />聚焦起点</button>
        <button onClick={() => { setGraphEdgeContextMenu(null); focusGraphNode(contextEdge.target); }}><Graph size={14} />聚焦终点</button>
        {String(contextEdge.className).includes("related-edge") && <button onClick={() => { onMakePrimary(contextEdge.source, contextEdge.target); setGraphEdgeContextMenu(null); setSelectedEdgeId(null); }}><TreeStructure size={14} />设为主要层级</button>}
        <button className="danger" onClick={() => { onDisconnectNodes(contextEdge.source, contextEdge.target); setGraphEdgeContextMenu(null); setSelectedEdgeId(null); }}><Trash size={14} />删除这条连线</button>
      </div>}
      {graphContextMenu && contextMenuNode && <div className="graph-context-menu" style={{ left: graphContextMenu.x, top: graphContextMenu.y }} onPointerDown={(event) => event.stopPropagation()} role="menu" aria-label={`${contextMenuNode.title} 节点操作`}>
        {graphContextMenu.mode === "menu" ? <>
          <header><strong>{contextMenuNode.title}</strong><small>{contextMenuNode.detached ? "未连接节点" : contextMenuNode.primaryParentId ? `${contextMenuNode.depth}级节点` : "中心主题"}</small></header>
          <button onClick={() => setGraphContextMenu((menu) => menu ? { ...menu, mode: "rename", draft: contextMenuNode.title } : null)}><PencilSimple size={14} />编辑名称</button>
          <button onClick={() => setGraphContextMenu((menu) => menu ? { ...menu, mode: "child", draft: "" } : null)}><Plus size={14} />新增下级</button>
          <button onClick={() => { onToggleImportant(contextMenuNode.id); setGraphContextMenu(null); }}><Star size={14} weight={importantNodeIds.includes(contextMenuNode.id) ? "fill" : "regular"} />{importantNodeIds.includes(contextMenuNode.id) ? "取消重点" : "标记重点"}</button>
          <button className="danger" onClick={() => { if (onDeleteNode(contextMenuNode.id)) { setGraphContextMenu(null); setSelectedNodeId(null); setEditingId(null); } }} disabled={!contextMenuNode.primaryParentId && !contextMenuNode.detached}><Trash size={14} />删除节点</button>
        </> : <form onSubmit={(event) => { event.preventDefault(); submitGraphContextAction(); }}>
          <label>{graphContextMenu.mode === "rename" ? "编辑节点名称" : `在“${contextMenuNode.title}”下新增`}<input ref={graphContextInputRef} value={graphContextMenu.draft} onChange={(event) => setGraphContextMenu((menu) => menu ? { ...menu, draft: event.target.value } : null)} placeholder={graphContextMenu.mode === "rename" ? "输入节点名称" : "输入下级知识点名称"} /></label>
          <div><button type="button" onClick={() => setGraphContextMenu((menu) => menu ? { ...menu, mode: "menu", draft: contextMenuNode.title } : null)}>返回</button><button type="submit" className="confirm" disabled={!graphContextMenu.draft.trim()}><Check size={13} />确认</button></div>
        </form>}
      </div>}
      {!expanded && zoomControls}
      {!expanded && onExpand && <button className="graph-expand-button" onClick={onExpand} aria-label="进入全屏编辑知识图谱"><ArrowsOut size={16} />全屏编辑</button>}
    </div>
    {expanded && <aside className={`graph-node-editor ${editingNode ? "open" : ""}`}>
      {editingNode ? <>
        <header><div><span className="eyebrow">NODE PROPERTIES</span><h3>知识节点属性</h3></div><button className="icon-button" onClick={() => setEditingId(null)} aria-label="收起节点编辑器"><X size={16} /></button></header>
        <div className="graph-editor-overview"><span>{editingNode.detached ? "尚未加入知识层级" : [...getAncestors(nodes, editingNode.id), editingNode.id].map((id) => nodes.find((node) => node.id === id)?.title).filter(Boolean).join(" / ")}</span><div>{editingNode.detached ? "拖动任意方向的箭头连接到已有节点，第一次连接会将它设为下级" : <><b>{editingNode.primaryParentId ? editingNode.depth : 0}</b> 级 · {editingNode.primaryParentId ? `${nodes.find((node) => node.id === editingNode.primaryParentId)?.title ?? "未知"} 的下级` : "中心主题"}</>}</div></div>
        {!editingNode.detached && <section className="graph-trace-panel"><header><div><strong>关系追踪</strong><small>仅依据已保存的有向关系计算</small></div>{traceResult && <button onClick={clearTrace}>清除</button>}</header><div><button className={traceDirection === "upstream" && traceOriginId === editingNode.id ? "active upstream" : ""} onClick={() => applyTrace("upstream")} disabled={!editingUpstream || editingUpstream.nodeIds.length <= 1} aria-pressed={traceDirection === "upstream" && traceOriginId === editingNode.id}><span>上游知识</span><b>{Math.max(0, (editingUpstream?.nodeIds.length ?? 1) - 1)}</b><small>父级与关联来源</small></button><button className={traceDirection === "downstream" && traceOriginId === editingNode.id ? "active downstream" : ""} onClick={() => applyTrace("downstream")} disabled={!editingDownstream || editingDownstream.nodeIds.length <= 1} aria-pressed={traceDirection === "downstream" && traceOriginId === editingNode.id}><span>下游知识</span><b>{Math.max(0, (editingDownstream?.nodeIds.length ?? 1) - 1)}</b><small>子级与关联去向</small></button></div>{traceResult && traceOriginId === editingNode.id && <p>已显示 {traceResult.nodeIds.length} 个节点、{traceResult.edgeIds.length} 条关系，最远 {traceResult.maxDepth} 跳。</p>}</section>}
        <label>节点名称<input type="text" value={editTitle} onChange={(event) => setEditTitle(event.target.value)} onKeyDown={(event) => event.key === "Enter" && saveEditor()} /></label>
        <button className="primary-button" onClick={saveEditor} disabled={!editTitle.trim()}><CheckCircle size={15} />保存名称</button>
        <div className="graph-editor-actions">
          <button className={`secondary-button graph-editor-priority ${importantNodeIds.includes(editingNode.id) ? "active" : ""}`} aria-pressed={importantNodeIds.includes(editingNode.id)} onClick={() => onToggleImportant(editingNode.id)}><Star size={15} weight={importantNodeIds.includes(editingNode.id) ? "fill" : "regular"} />{importantNodeIds.includes(editingNode.id) ? "已标记重点" : "标记为重点"}</button>
          <button className="secondary-button" onClick={() => onOpenDetail(editingNode.id)}><BookOpenText size={14} />查看知识点详情</button>
          <button className="secondary-button" onClick={() => createNode()}><Plus size={14} />新建空白节点</button>
          <button className="danger-button" onClick={removeSelectedNode} disabled={!editingNode.primaryParentId && !editingNode.detached}><Trash size={14} />删除当前节点</button>
        </div>
        <p className="graph-relation-hint"><LinkSimple size={14} />节点关系直接在画布上编辑。将鼠标移到节点边缘，会出现方向箭头；右键连线可打开关系菜单。</p>
      </> : <div className="editor-empty"><PencilSimple size={22} /><strong>单击节点编辑属性</strong><p>悬停预览知识卡；新建空白节点后，通过第一次连线把它放入知识层级。</p></div>}
    </aside>}
  </div>;
}

function DigestCard({ card, destination, sourceLabels, nodeTitle, decision, draft, selected, onDecision, onToggleSelected, onCompleteEdit, onOpenDocumentEvidence }: { card: DigestCandidate; destination: string; sourceLabels: Record<string, string>; nodeTitle: string; decision?: DigestDecision; draft: string; selected: boolean; onDecision: (decision: DigestDecision) => void; onToggleSelected: () => void; onCompleteEdit: (nodeTitle: string, summary: string) => void; onOpenDocumentEvidence: (documentId: string, start: number, quote: string) => void }) {
  const editable = card.operation === "create_node" || card.operation === "update_document";
  const destructive = card.operation === "delete_node" || card.operation === "remove_relation" || card.operation === "merge_node";
  const operationLabel = ({ create_node: "新增节点和卡片", update_document: "更新知识卡片", add_relation: "新增关联", move_node: "调整层级", delete_node: "删除节点", remove_relation: "移除关系", merge_node: "合并节点" } as const)[card.operation];
  const [editing, setEditing] = useState(false);
  const [titleValue, setTitleValue] = useState(nodeTitle);
  const [summaryValue, setSummaryValue] = useState(draft);
  const confidence = Math.round(card.confidence * 100);
  const confidenceTone = confidence >= 90 ? "strong" : confidence >= 75 ? "good" : "caution";
  const riskLabel = card.risk === "high" ? "高风险 · 默认不采纳" : card.risk === "medium" ? "需要重点确认" : "低风险";
  const decisionLabel = decision === "accept" ? "已采纳" : decision === "edit" ? "已修改并采纳" : decision === "reject" ? "已否决" : "待审核";
  const displayTitle = editable && nodeTitle ? card.operation === "create_node" ? `新建知识点：${nodeTitle}` : `补充「${nodeTitle}」` : card.title;
  const sources = Array.from(new Set(card.evidence.map((item) => item.sourceType === "document"
    ? `文档《${item.documentName ?? item.documentId ?? "未命名"}》`
    : `对话《${sourceLabels[item.conversationId] ?? "未命名对话"}》`))).join("、");
  const documentEvidence = card.evidence.filter((item) => item.sourceType === "document" && item.documentId)
    .filter((item, index, items) => items.findIndex((candidate) => candidate.documentId === item.documentId && candidate.start === item.start && candidate.quote === item.quote) === index);
  const beginEditing = () => {
    setTitleValue(nodeTitle);
    setSummaryValue(draft);
    setEditing(true);
  };
  const completeEditing = () => {
    if (!titleValue.trim() || !summaryValue.trim()) return;
    onCompleteEdit(titleValue, summaryValue);
    setEditing(false);
  };
  return <article className={`digest-card ${decision ?? "pending"} ${selected ? "selected" : ""} ${editing ? "editing" : ""} ${destructive ? "destructive" : ""}`}>
    <label className="digest-card-selector" title="选择此项进行批量操作"><input type="checkbox" checked={selected} onChange={onToggleSelected} aria-label={`选择审核项 ${displayTitle}`} /><span aria-hidden="true">{selected && <Check size={14} weight="bold" />}</span></label>
    <div className="digest-card-content"><div className="digest-card-head"><div className="digest-card-title"><div><span className={`digest-operation-pill ${card.operation}`}>{operationLabel}</span><span className="digest-destination">写入：{destination}</span></div><strong>{displayTitle}</strong></div><span className={`digest-decision-state ${decision ?? "pending"}`}><i />{decisionLabel}</span></div>
      <AnimatePresence initial={false} mode="wait">{editing ? <motion.div key="editor" className="digest-card-editor" initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: .16 }}>
        <header><span><PencilSimple size={16} /><strong>编辑候选内容</strong></span><small>修改只作用于当前审核项，完成后仍需最终确认写入</small></header>
        <label>节点名称<input value={titleValue} onChange={(event) => setTitleValue(event.target.value)} aria-label={`编辑节点名称 ${card.title}`} maxLength={80} /><small>{titleValue.trim().length}/80 · 使用简短、明确的知识术语</small></label>
        <label>知识卡片描述<textarea value={summaryValue} onChange={(event) => setSummaryValue(event.target.value)} aria-label={`编辑知识卡片描述 ${card.title}`} maxLength={600} /><small>{summaryValue.trim().length}/600 · 保留定义、机制或适用条件</small></label>
        <footer><button className="secondary-button" onClick={() => setEditing(false)}>取消编辑</button><button className="primary-button" onClick={completeEditing} disabled={!titleValue.trim() || !summaryValue.trim()}><Check size={14} weight="bold" />完成编辑并采纳</button></footer>
      </motion.div> : <motion.div key="proposal" className="digest-proposal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .14 }}><span>建议写入内容</span><p>{draft}</p></motion.div>}</AnimatePresence>
      {card.impact && <div className="digest-impact" aria-label="变更影响范围"><span><strong>{card.impact.childCount}</strong>直接下级</span><span><strong>{card.impact.relationCount}</strong>相关关系</span><span><strong>{card.impact.knowledgeCardCount}</strong>知识卡片</span></div>}
      <div className="digest-signal-row"><span className={`digest-confidence ${confidenceTone}`}><small>置信度</small><strong>{confidence}%</strong></span><span className={`digest-risk ${card.risk}`}><ShieldCheck size={14} weight="fill" /><strong>{riskLabel}</strong></span></div>
      <div className="digest-recommendation"><Sparkle size={15} weight="fill" /><span><strong>AI 建议</strong><small>{card.reason}</small></span></div>
      <div className="digest-source"><BookOpenText size={14} /><span>证据来源：{sources}</span>{documentEvidence.map((evidence) => <button key={`${evidence.documentId}-${evidence.start}-${evidence.fingerprint}`} onClick={() => onOpenDocumentEvidence(evidence.documentId!, evidence.start, evidence.quote)}><MagnifyingGlass size={13} />查看原文</button>)}</div>
      {!editing && <div className="digest-card-bottom"><span>{decision ? "审核结论已记录，可随时调整" : "请为当前建议选择一个审核结论"}</span><div className="decision-row"><button className={`accept-action ${decision === "accept" ? "active accept" : ""}`} aria-pressed={decision === "accept"} onClick={() => onDecision("accept")}><CheckCircle size={15} weight="fill" />采纳</button>{editable && <button className={`edit-action ${decision === "edit" ? "active edit" : ""}`} aria-pressed={decision === "edit"} onClick={beginEditing}><PencilSimple size={15} />{decision === "edit" ? "继续编辑" : "编辑后采纳"}</button>}<button className={`reject-action ${decision === "reject" ? "active reject" : ""}`} aria-pressed={decision === "reject"} onClick={() => onDecision("reject")}><X size={15} weight="bold" />否决</button></div></div>}
    </div>
  </article>;
}
