import type { ChatProviderId } from "./chat-models";
import type { KnowledgeCardContent } from "./conversation-digestion";
import type { KnowledgeNode } from "./knowledge-graph-domain";

export type DigestAuditSummary = {
  createNode: number;
  updateDocument: number;
  addRelation: number;
  moveNode: number;
  deleteNode?: number;
  removeRelation?: number;
  mergeNode?: number;
};

export type DigestRollbackSnapshot = {
  knowledgeNodes: KnowledgeNode[];
  knowledgeDocuments: Record<string, KnowledgeCardContent>;
  conversationTags: Record<string, string[]>;
  conversationArchived?: Record<string, boolean>;
  importantNodeIds?: string[];
  collapsedNodeIds?: string[];
};

export type DigestAuditRecord = {
  id: string;
  libraryId: string;
  jobId: string;
  createdAt: string;
  providerId: ChatProviderId;
  modelId: string;
  sourceConversationIds: string[];
  sourceDocumentIds: string[];
  appliedCandidateIds: string[];
  summary: DigestAuditSummary;
  beforeRevision: number;
  afterRevision: number;
  rollback: DigestRollbackSnapshot;
  revertedAt?: string;
  revertedRevision?: number;
};

export const canUndoDigestAudit = (audit: DigestAuditRecord, currentRevision: number, activeLibraryId: string) => (
  !audit.revertedAt
  && audit.libraryId === activeLibraryId
  && audit.afterRevision === currentRevision
);

export const restoreDigestAudit = (
  audit: DigestAuditRecord,
  currentRevision: number,
  activeLibraryId: string,
) => {
  if (!canUndoDigestAudit(audit, currentRevision, activeLibraryId)) {
    throw new Error("DIGEST_AUDIT_REVISION_CONFLICT");
  }
  const revertedAt = new Date().toISOString();
  return {
    knowledgeNodes: audit.rollback.knowledgeNodes,
    knowledgeDocuments: audit.rollback.knowledgeDocuments,
    conversationTags: audit.rollback.conversationTags,
    conversationArchived: audit.rollback.conversationArchived,
    importantNodeIds: audit.rollback.importantNodeIds,
    collapsedNodeIds: audit.rollback.collapsedNodeIds,
    knowledgeRevision: currentRevision + 1,
    audit: { ...audit, revertedAt, revertedRevision: currentRevision + 1 },
  };
};

export const isDigestAuditRecord = (value: unknown): value is DigestAuditRecord => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const audit = value as Partial<DigestAuditRecord>;
  const rollback = audit.rollback as Partial<DigestRollbackSnapshot> | undefined;
  return typeof audit.id === "string"
    && typeof audit.libraryId === "string"
    && typeof audit.jobId === "string"
    && typeof audit.createdAt === "string"
    && typeof audit.providerId === "string"
    && typeof audit.modelId === "string"
    && Array.isArray(audit.sourceConversationIds)
    && audit.sourceConversationIds.every((id) => typeof id === "string")
    && Array.isArray(audit.sourceDocumentIds)
    && audit.sourceDocumentIds.every((id) => typeof id === "string")
    && Array.isArray(audit.appliedCandidateIds)
    && audit.appliedCandidateIds.every((id) => typeof id === "string")
    && typeof audit.beforeRevision === "number"
    && typeof audit.afterRevision === "number"
    && Boolean(rollback)
    && Array.isArray(rollback?.knowledgeNodes)
    && Boolean(rollback?.knowledgeDocuments && typeof rollback.knowledgeDocuments === "object")
    && Boolean(rollback?.conversationTags && typeof rollback.conversationTags === "object")
    && (rollback?.conversationArchived === undefined || (typeof rollback.conversationArchived === "object" && Object.values(rollback.conversationArchived).every((archived) => typeof archived === "boolean")))
    && (rollback?.importantNodeIds === undefined || (Array.isArray(rollback.importantNodeIds) && rollback.importantNodeIds.every((id) => typeof id === "string")))
    && (rollback?.collapsedNodeIds === undefined || (Array.isArray(rollback.collapsedNodeIds) && rollback.collapsedNodeIds.every((id) => typeof id === "string")))
    && (audit.revertedAt === undefined || typeof audit.revertedAt === "string")
    && (audit.revertedRevision === undefined || typeof audit.revertedRevision === "number");
};
