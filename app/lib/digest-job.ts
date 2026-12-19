import type { DigestCandidate } from "./conversation-digestion";

export type DigestJobStatus = "extracting" | "ready" | "interrupted" | "error" | "cancelled" | "committed" | "discarded";
export type DigestJobDecision = "accept" | "edit" | "reject";
export type DigestOrchestrationRun = {
  frameworkVersion: string;
  workflowId: string;
  durationMs: number;
  events: string[];
};
export type DigestOrchestrationSummary = {
  mode: "disabled" | "optional" | "required";
  framework: "direct" | "openjiuwen";
  runs: DigestOrchestrationRun[];
};

export type DigestJobRecord = {
  id: string;
  libraryId: string;
  createdAt: string;
  updatedAt: string;
  status: DigestJobStatus;
  sourceConversationIds: string[];
  sourceDocumentIds: string[];
  baseRevision: number;
  providerId: string;
  modelId: string;
  candidates: DigestCandidate[];
  decisions: Record<string, DigestJobDecision>;
  drafts: Record<string, string>;
  titleDrafts?: Record<string, string>;
  orchestration?: DigestOrchestrationSummary;
  error?: string;
};

const statuses = new Set<DigestJobStatus>(["extracting", "ready", "interrupted", "error", "cancelled", "committed", "discarded"]);
const operations = new Set(["create_node", "update_document", "add_relation", "move_node", "delete_node", "remove_relation", "merge_node"]);
const decisions = new Set<DigestJobDecision>(["accept", "edit", "reject"]);
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const isStringRecord = (value: unknown) => isRecord(value) && Object.values(value).every((item) => typeof item === "string");
const isDigestOrchestration = (value: unknown) => {
  if (!isRecord(value)) return false;
  return ["disabled", "optional", "required"].includes(String(value.mode))
    && ["direct", "openjiuwen"].includes(String(value.framework))
    && Array.isArray(value.runs)
    && value.runs.every((run) => isRecord(run)
      && typeof run.frameworkVersion === "string"
      && typeof run.workflowId === "string"
      && typeof run.durationMs === "number"
      && Array.isArray(run.events)
      && run.events.every((event) => typeof event === "string"));
};

export function isDigestJobRecord(value: unknown): value is DigestJobRecord {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && typeof value.libraryId === "string"
    && typeof value.createdAt === "string"
    && typeof value.updatedAt === "string"
    && typeof value.status === "string" && statuses.has(value.status as DigestJobStatus)
    && Array.isArray(value.sourceConversationIds) && value.sourceConversationIds.every((id) => typeof id === "string")
    && Array.isArray(value.sourceDocumentIds) && value.sourceDocumentIds.every((id) => typeof id === "string")
    && typeof value.baseRevision === "number"
    && typeof value.providerId === "string"
    && typeof value.modelId === "string"
    && Array.isArray(value.candidates) && value.candidates.every((candidate) => isRecord(candidate)
      && typeof candidate.id === "string"
      && typeof candidate.operation === "string"
      && operations.has(candidate.operation))
    && isRecord(value.decisions) && Object.values(value.decisions).every((decision) => typeof decision === "string" && decisions.has(decision as DigestJobDecision))
    && isStringRecord(value.drafts)
    && (value.titleDrafts === undefined || isStringRecord(value.titleDrafts))
    && (value.orchestration === undefined || isDigestOrchestration(value.orchestration))
    && (value.error === undefined || typeof value.error === "string");
}

export function interruptRunningDigestJobs(jobs: DigestJobRecord[], now = new Date().toISOString()) {
  let changed = false;
  const next = jobs.map((job) => {
    if (job.status !== "extracting") return job;
    changed = true;
    return {
      ...job,
      status: "interrupted" as const,
      updatedAt: now,
      error: "页面刷新或关闭导致提炼中断。图谱没有被修改，你可以使用原来源重新提炼。",
    };
  });
  return { jobs: next, changed };
}

export function latestRecoverableDigestJob(jobs: DigestJobRecord[], libraryId: string) {
  return jobs
    .filter((job) => job.libraryId === libraryId && (job.status === "ready" || job.status === "interrupted"))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
}

export function canResumeDigestJob(job: DigestJobRecord | undefined, input: {
  baseRevision: number;
  providerId: string;
  modelId: string;
  sourceConversationIds: string[];
  sourceDocumentIds: string[];
}) {
  if (!job || (job.status !== "interrupted" && job.status !== "error")) return false;
  if (job.baseRevision !== input.baseRevision || job.providerId !== input.providerId || job.modelId !== input.modelId) return false;
  const sameIds = (left: string[], right: string[]) => left.length === right.length && left.every((id) => right.includes(id));
  return sameIds(job.sourceConversationIds, input.sourceConversationIds) && sameIds(job.sourceDocumentIds, input.sourceDocumentIds);
}

