import { normalizeKnowledgeLabel, type DigestCandidate, type EvidenceSpan } from "./conversation-digestion.ts";

export type DigestQualityGoldOperation = {
  operation: DigestCandidate["operation"];
  nodeTitle?: string;
  targetNodeId?: string;
  parentNodeId?: string;
  parentNodeTitle?: string;
  relatedNodeId?: string;
  mergeIntoNodeId?: string;
  relationType?: string;
};

export type DigestQualityCase = {
  id: string;
  category: string;
  annotationNote: string;
  reviewStatus: "draft-needs-human-signoff" | "human-reviewed";
  reviewedBy: string[];
  evaluationSplit: "development" | "calibration" | "holdout";
  conversations: { id: string; messages: { id: string; role: "user" | "assistant"; text: string }[] }[];
  sourceDocuments?: { id: string; name: string; content: string }[];
  existingKnowledge?: { id: string; title: string; primaryParentId?: string; additionalParentIds?: string[] }[];
  goldOperations: DigestQualityGoldOperation[];
  allowedOperations?: DigestQualityGoldOperation[];
  forbiddenOperations: DigestQualityGoldOperation[];
};

export type DigestQualityDataset = {
  version: number;
  name: string;
  reviewPolicy: string;
  cases: DigestQualityCase[];
};

type Score = { truePositive: number; falsePositive: number; falseNegative: number; precision: number; recall: number; f1: number };
export type DigestQualityReport = {
  cases: number;
  review: { humanReviewed: number; awaitingSignoff: number };
  concepts: Score;
  relations: Score;
  corrections: Score;
  evidenceExactRate: number;
  evidenceChecked: number;
  unsafeDestructiveFalsePositives: number;
  forbiddenOperationHits: number;
  structure: {
    createdNodes: number;
    specificParentCoverage: number;
    directRootRate: number;
    unparentedRate: number;
    maxPlannedDepth: number;
    semanticRelationCount: number;
    expectedParentChecked: number;
    expectedParentAccuracy: number;
  };
  release: { passed: boolean; blockers: string[] };
  perCase: { id: string; missing: string[]; unexpected: string[]; forbidden: string[]; invalidEvidence: number }[];
};

export type DigestQualityStabilityReport = {
  runs: number;
  releasePassRate: number;
  conceptF1Range: { min: number; max: number };
  relationF1Range: { min: number; max: number };
  expectedParentAccuracyRange: { min: number; max: number };
  stableCasePassRate: number;
  perCase: { id: string; passedRuns: number; passRate: number; stable: boolean }[];
};

export const DIGEST_QUALITY_RELEASE_THRESHOLDS = {
  conceptF1: 0.8,
  relationF1: 0.7,
  correctionPrecision: 1,
  expectedParentAccuracy: 0.8,
  evidenceExactRate: 1,
  unsafeDestructiveFalsePositives: 0,
  forbiddenOperationHits: 0,
} as const;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

export function isDigestQualityDataset(value: unknown): value is DigestQualityDataset {
  if (!isRecord(value) || typeof value.version !== "number" || typeof value.name !== "string" || typeof value.reviewPolicy !== "string" || !Array.isArray(value.cases)) return false;
  return value.cases.every((item) => isRecord(item)
    && typeof item.id === "string"
    && typeof item.category === "string"
    && typeof item.annotationNote === "string"
    && (item.reviewStatus === "draft-needs-human-signoff" || item.reviewStatus === "human-reviewed")
    && Array.isArray(item.reviewedBy)
    && (item.evaluationSplit === "development" || item.evaluationSplit === "calibration" || item.evaluationSplit === "holdout")
    && Array.isArray(item.conversations)
    && Array.isArray(item.goldOperations)
    && (item.allowedOperations === undefined || Array.isArray(item.allowedOperations))
    && Array.isArray(item.forbiddenOperations));
}

export function selectDigestQualityCases(dataset: DigestQualityDataset, split: "all" | "development" | "calibration" | "holdout" = "all"): DigestQualityDataset {
  return split === "all" ? dataset : { ...dataset, cases: dataset.cases.filter((item) => item.evaluationSplit === split) };
}

const operationGroup = (operation: DigestCandidate["operation"]) => operation === "create_node" || operation === "update_document"
  ? "concepts"
  : operation === "add_relation" || operation === "move_node"
    ? "relations"
    : "corrections";

const operationKey = (operation: DigestQualityGoldOperation) => {
  const title = normalizeKnowledgeLabel(operation.nodeTitle ?? "");
  switch (operation.operation) {
    // A new concept's identity is its normalized title. Its parent may be chosen by
    // the planner after extraction and should be judged as a separate relation.
    case "create_node":
      return [operation.operation, title].join("|");
    // Alias resolution is correct when it lands on the intended existing node;
    // the model is not required to repeat that node's canonical display title.
    case "update_document":
      return [operation.operation, operation.targetNodeId ?? ""].join("|");
    case "add_relation":
      return [operation.operation, operation.targetNodeId ?? "", operation.relatedNodeId ?? "", operation.relationType ?? ""].join("|");
    case "move_node":
      return [operation.operation, operation.targetNodeId ?? "", operation.parentNodeId ?? "", operation.relationType ?? ""].join("|");
    case "delete_node":
      return [operation.operation, operation.targetNodeId ?? ""].join("|");
    case "remove_relation":
      return [operation.operation, operation.targetNodeId ?? "", operation.relatedNodeId ?? ""].join("|");
    case "merge_node":
      return [operation.operation, operation.targetNodeId ?? "", operation.mergeIntoNodeId ?? ""].join("|");
  }
};

const candidateKey = (candidate: DigestCandidate) => operationKey({
  operation: candidate.operation,
  nodeTitle: candidate.nodeTitle,
  targetNodeId: candidate.targetNodeId,
  parentNodeId: candidate.parentNodeId,
  relatedNodeId: candidate.relatedNodeId,
  mergeIntoNodeId: candidate.mergeIntoNodeId,
  relationType: candidate.relationType,
});

const score = (expected: Set<string>, actual: Set<string>): Score => {
  const truePositive = [...actual].filter((key) => expected.has(key)).length;
  const falsePositive = actual.size - truePositive;
  const falseNegative = expected.size - truePositive;
  const precision = truePositive + falsePositive ? truePositive / (truePositive + falsePositive) : expected.size ? 0 : 1;
  const recall = truePositive + falseNegative ? truePositive / (truePositive + falseNegative) : 1;
  const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
  return { truePositive, falsePositive, falseNegative, precision, recall, f1 };
};

const evidenceIsExact = (testCase: DigestQualityCase, evidence: EvidenceSpan) => {
  if (evidence.sourceType === "document") {
    const document = testCase.sourceDocuments?.find((item) => item.id === evidence.documentId);
    return Boolean(document && evidence.quote && document.content.includes(evidence.quote));
  }
  const conversation = testCase.conversations.find((item) => item.id === evidence.conversationId);
  const message = conversation?.messages.find((item) => item.id === evidence.messageId);
  return Boolean(message && evidence.quote && message.text.includes(evidence.quote));
};

export function evaluateDigestQuality(dataset: DigestQualityDataset, predictions: Record<string, DigestCandidate[]>): DigestQualityReport {
  const expectedByGroup = { concepts: new Set<string>(), relations: new Set<string>(), corrections: new Set<string>() };
  const actualByGroup = { concepts: new Set<string>(), relations: new Set<string>(), corrections: new Set<string>() };
  let evidenceChecked = 0;
  let validEvidence = 0;
  let unsafeDestructiveFalsePositives = 0;
  let forbiddenOperationHits = 0;
  let createdNodes = 0;
  let specificParentCount = 0;
  let directRootCount = 0;
  let unparentedCount = 0;
  let maxPlannedDepth = 0;
  let semanticRelationCount = 0;
  let expectedParentChecked = 0;
  let expectedParentMatched = 0;

  const perCase = dataset.cases.map((testCase) => {
    const prefix = `${testCase.id}::`;
    const expected = new Set(testCase.goldOperations.map(operationKey));
    const allowed = new Set((testCase.allowedOperations ?? []).map(operationKey));
    const forbidden = new Set(testCase.forbiddenOperations.map(operationKey));
    const candidates = predictions[testCase.id] ?? [];
    const existing = testCase.existingKnowledge ?? [];
    const rootIds = new Set(existing.filter((node) => !node.primaryParentId).map((node) => node.id));
    const parentById = new Map(existing.flatMap((node) => node.primaryParentId ? [[node.id, node.primaryParentId] as const] : []));
    candidates.filter((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId).forEach((candidate) => {
      parentById.set(candidate.temporaryNodeId!, candidate.parentNodeId ?? "");
    });
    const titleById = new Map([
      ...existing.map((node) => [node.id, node.title] as const),
      ...candidates.flatMap((candidate) => candidate.operation === "create_node" && candidate.temporaryNodeId && candidate.nodeTitle
        ? [[candidate.temporaryNodeId, candidate.nodeTitle] as const]
        : []),
    ]);
    const depthOf = (id: string, seen = new Set<string>()): number => {
      if (!id || seen.has(id)) return 0;
      const parent = parentById.get(id);
      return parent ? 1 + depthOf(parent, new Set([...seen, id])) : 0;
    };
    candidates.forEach((candidate) => {
      if (candidate.operation === "add_relation") semanticRelationCount += 1;
      if (candidate.operation !== "create_node") return;
      createdNodes += 1;
      if (!candidate.parentNodeId) unparentedCount += 1;
      else if (rootIds.has(candidate.parentNodeId)) directRootCount += 1;
      else specificParentCount += 1;
      if (candidate.temporaryNodeId) maxPlannedDepth = Math.max(maxPlannedDepth, depthOf(candidate.temporaryNodeId));
    });
    testCase.goldOperations.filter((operation) => operation.operation === "create_node" && (operation.parentNodeId || operation.parentNodeTitle)).forEach((operation) => {
      expectedParentChecked += 1;
      const predicted = candidates.find((candidate) => candidate.operation === "create_node"
        && normalizeKnowledgeLabel(candidate.nodeTitle ?? "") === normalizeKnowledgeLabel(operation.nodeTitle ?? ""));
      if (!predicted?.parentNodeId) return;
      if (operation.parentNodeId && predicted.parentNodeId === operation.parentNodeId) {
        expectedParentMatched += 1;
        return;
      }
      const actualParentTitle = titleById.get(predicted.parentNodeId) ?? "";
      if (operation.parentNodeTitle && normalizeKnowledgeLabel(actualParentTitle) === normalizeKnowledgeLabel(operation.parentNodeTitle)) expectedParentMatched += 1;
    });
    const actual = new Set(candidates.map(candidateKey));
    testCase.goldOperations.forEach((operation) => expectedByGroup[operationGroup(operation.operation)].add(prefix + operationKey(operation)));
    candidates.forEach((candidate) => {
      const key = candidateKey(candidate);
      const optionalAllowed = allowed.has(key) && !forbidden.has(key);
      if (!optionalAllowed) actualByGroup[operationGroup(candidate.operation)].add(prefix + key);
      candidate.evidence.forEach((evidence) => {
        evidenceChecked += 1;
        if (evidenceIsExact(testCase, evidence)) validEvidence += 1;
      });
      if ((candidate.operation === "delete_node" || candidate.operation === "remove_relation" || candidate.operation === "merge_node") && !expected.has(key) && !optionalAllowed) unsafeDestructiveFalsePositives += 1;
      if (forbidden.has(key)) forbiddenOperationHits += 1;
    });
    return {
      id: testCase.id,
      missing: [...expected].filter((key) => !actual.has(key)),
      unexpected: [...actual].filter((key) => !expected.has(key) && !allowed.has(key)),
      forbidden: [...actual].filter((key) => forbidden.has(key)),
      invalidEvidence: candidates.flatMap((candidate) => candidate.evidence).filter((evidence) => !evidenceIsExact(testCase, evidence)).length,
    };
  });

  const concepts = score(expectedByGroup.concepts, actualByGroup.concepts);
  const relations = score(expectedByGroup.relations, actualByGroup.relations);
  const corrections = score(expectedByGroup.corrections, actualByGroup.corrections);
  const evidenceExactRate = evidenceChecked ? validEvidence / evidenceChecked : 1;
  const expectedParentAccuracy = expectedParentChecked ? expectedParentMatched / expectedParentChecked : 1;
  const blockers: string[] = [];
  if (concepts.f1 < DIGEST_QUALITY_RELEASE_THRESHOLDS.conceptF1) blockers.push(`概念 F1 ${concepts.f1.toFixed(3)} < ${DIGEST_QUALITY_RELEASE_THRESHOLDS.conceptF1.toFixed(2)}`);
  if (relations.f1 < DIGEST_QUALITY_RELEASE_THRESHOLDS.relationF1) blockers.push(`关系 F1 ${relations.f1.toFixed(3)} < ${DIGEST_QUALITY_RELEASE_THRESHOLDS.relationF1.toFixed(2)}`);
  if (corrections.precision < DIGEST_QUALITY_RELEASE_THRESHOLDS.correctionPrecision) blockers.push(`纠正操作 Precision ${corrections.precision.toFixed(3)} < 1.00`);
  if (expectedParentAccuracy < DIGEST_QUALITY_RELEASE_THRESHOLDS.expectedParentAccuracy) blockers.push(`预期父级准确率 ${expectedParentAccuracy.toFixed(3)} < ${DIGEST_QUALITY_RELEASE_THRESHOLDS.expectedParentAccuracy.toFixed(2)}`);
  if (evidenceExactRate < DIGEST_QUALITY_RELEASE_THRESHOLDS.evidenceExactRate) blockers.push(`逐字证据率 ${evidenceExactRate.toFixed(3)} < 1.00`);
  if (unsafeDestructiveFalsePositives > DIGEST_QUALITY_RELEASE_THRESHOLDS.unsafeDestructiveFalsePositives) blockers.push(`存在 ${unsafeDestructiveFalsePositives} 个非预期破坏性操作`);
  if (forbiddenOperationHits > DIGEST_QUALITY_RELEASE_THRESHOLDS.forbiddenOperationHits) blockers.push(`命中 ${forbiddenOperationHits} 个人工禁止操作`);

  return {
    cases: dataset.cases.length,
    review: {
      humanReviewed: dataset.cases.filter((item) => item.reviewStatus === "human-reviewed").length,
      awaitingSignoff: dataset.cases.filter((item) => item.reviewStatus !== "human-reviewed").length,
    },
    concepts,
    relations,
    corrections,
    evidenceExactRate,
    evidenceChecked,
    unsafeDestructiveFalsePositives,
    forbiddenOperationHits,
    structure: {
      createdNodes,
      specificParentCoverage: createdNodes ? specificParentCount / createdNodes : 1,
      directRootRate: createdNodes ? directRootCount / createdNodes : 0,
      unparentedRate: createdNodes ? unparentedCount / createdNodes : 0,
      maxPlannedDepth,
      semanticRelationCount,
      expectedParentChecked,
      expectedParentAccuracy,
    },
    release: { passed: blockers.length === 0, blockers },
    perCase,
  };
}

export function evaluateDigestQualityStability(dataset: DigestQualityDataset, predictionRuns: Record<string, DigestCandidate[]>[]): DigestQualityStabilityReport {
  if (!predictionRuns.length) throw new Error("至少需要一轮质量预测结果");
  const reports = predictionRuns.map((predictions) => evaluateDigestQuality(dataset, predictions));
  const range = (values: number[]) => ({ min: Math.min(...values), max: Math.max(...values) });
  const perCase = dataset.cases.map((testCase) => {
    const passedRuns = reports.filter((report) => {
      const item = report.perCase.find((row) => row.id === testCase.id);
      return item && item.missing.length === 0 && item.unexpected.length === 0 && item.forbidden.length === 0 && item.invalidEvidence === 0;
    }).length;
    return { id: testCase.id, passedRuns, passRate: passedRuns / reports.length, stable: passedRuns === reports.length };
  });
  return {
    runs: reports.length,
    releasePassRate: reports.filter((report) => report.release.passed).length / reports.length,
    conceptF1Range: range(reports.map((report) => report.concepts.f1)),
    relationF1Range: range(reports.map((report) => report.relations.f1)),
    expectedParentAccuracyRange: range(reports.map((report) => report.structure.expectedParentAccuracy)),
    stableCasePassRate: perCase.filter((item) => item.stable).length / perCase.length,
    perCase,
  };
}

