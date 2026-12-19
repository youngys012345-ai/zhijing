import type { VisualKnowledgeAnalysis, VisualKnowledgeCandidateNode } from "./visual-knowledge-analysis.ts";

export type VisualQualityCase = {
  id: string;
  split: "development" | "calibration" | "holdout";
  provenance: "synthetic-contract" | "user-authorized-real";
  approval: "pending" | "approved";
  outboundApproved: boolean;
  imagePath: string;
  source: {
    documentName: string;
    pageNumber: number;
  };
  imageType: VisualKnowledgeAnalysis["imageType"];
  candidateNodes: VisualKnowledgeCandidateNode[];
  gold: {
    useful: boolean;
    suggestedNodeIds: string[];
    relations: {
      source: string;
      target: string;
      type: string;
      sourceAliases?: string[];
      targetAliases?: string[];
      typeAliases?: string[];
    }[];
    relationsExhaustive?: boolean;
    relationScope?: {
      description: string;
      endpoints: { name: string; aliases?: string[] }[];
    };
    ocrTerms: string[];
  };
};

export type VisualQualityDataset = {
  schemaVersion: 1;
  title: string;
  cases: VisualQualityCase[];
};

type Counts = { truePositive: number; predicted: number; expected: number };
const normalize = (value: string) => value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("zh-CN");
const conceptKey = (value: string) => normalize(value).replace(/[\p{P}\p{S}\s]+/gu, "").replace(/(?:智能体|大模型|模型|系统)$/u, "");
const conceptMatches = (left: string, right: string) => {
  const leftKey = conceptKey(left);
  const rightKey = conceptKey(right);
  return leftKey === rightKey || (Math.min(leftKey.length, rightKey.length) >= 2 && (leftKey.includes(rightKey) || rightKey.includes(leftKey)));
};
const conceptMatchesExactly = (left: string, right: string) => conceptKey(left) === conceptKey(right);
type GoldRelation = VisualQualityCase["gold"]["relations"][number];
const matchesAnyConcept = (value: string, canonical: string, aliases: string[] = []) => [canonical, ...aliases].some((candidate) => conceptMatches(value, candidate));
const relationMatches = (predicted: VisualKnowledgeAnalysis["relations"][number], expected: GoldRelation) => (
  matchesAnyConcept(predicted.source, expected.source, expected.sourceAliases)
  && matchesAnyConcept(predicted.target, expected.target, expected.targetAliases)
  && matchesAnyConcept(predicted.type, expected.type, expected.typeAliases)
  && Boolean(predicted.evidence.trim())
);
const endpointIsInScope = (value: string, item: VisualQualityCase) => {
  const endpoints = item.gold.relationScope?.endpoints;
  return !endpoints?.length || endpoints.some((endpoint) => [endpoint.name, ...(endpoint.aliases ?? [])].some((candidate) => conceptMatchesExactly(value, candidate)));
};
const oneToOneRelationMatches = (predicted: VisualKnowledgeAnalysis["relations"], expected: GoldRelation[]) => {
  const usedPredictions = new Set<number>();
  let matched = 0;
  expected.forEach((gold) => {
    const predictionIndex = predicted.findIndex((candidate, index) => !usedPredictions.has(index) && relationMatches(candidate, gold));
    if (predictionIndex < 0) return;
    usedPredictions.add(predictionIndex);
    matched += 1;
  });
  return matched;
};
const metrics = (counts: Counts) => {
  const precision = counts.predicted ? counts.truePositive / counts.predicted : counts.expected ? 0 : 1;
  const recall = counts.expected ? counts.truePositive / counts.expected : counts.predicted ? 0 : 1;
  return { ...counts, precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
};

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

export function isVisualQualityDataset(value: unknown): value is VisualQualityDataset {
  if (!isRecord(value) || value.schemaVersion !== 1 || typeof value.title !== "string" || !Array.isArray(value.cases)) return false;
  const ids = new Set<string>();
  return value.cases.every((item) => {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim() || ids.has(item.id)) return false;
    ids.add(item.id);
    if (!new Set(["development", "calibration", "holdout"]).has(String(item.split))) return false;
    if (!new Set(["synthetic-contract", "user-authorized-real"]).has(String(item.provenance))) return false;
    if (!new Set(["pending", "approved"]).has(String(item.approval)) || typeof item.outboundApproved !== "boolean") return false;
    if (typeof item.imagePath !== "string" || typeof item.imageType !== "string" || !isRecord(item.source) || !isRecord(item.gold)) return false;
    if (typeof item.source.documentName !== "string" || !Number.isInteger(item.source.pageNumber) || Number(item.source.pageNumber) < 1) return false;
    if (!Array.isArray(item.candidateNodes) || !item.candidateNodes.length || item.candidateNodes.length > 12) return false;
    if (!item.candidateNodes.every((node) => isRecord(node) && typeof node.id === "string" && typeof node.title === "string" && (node.summary === undefined || typeof node.summary === "string"))) return false;
    return typeof item.gold.useful === "boolean"
      && isStringArray(item.gold.suggestedNodeIds)
      && isStringArray(item.gold.ocrTerms)
      && (item.gold.relationsExhaustive === undefined || typeof item.gold.relationsExhaustive === "boolean")
      && (item.gold.relationScope === undefined || (isRecord(item.gold.relationScope)
        && typeof item.gold.relationScope.description === "string"
        && Array.isArray(item.gold.relationScope.endpoints)
        && item.gold.relationScope.endpoints.length >= 2
        && item.gold.relationScope.endpoints.every((endpoint) => isRecord(endpoint) && typeof endpoint.name === "string" && (endpoint.aliases === undefined || isStringArray(endpoint.aliases)))))
      && (!item.gold.relationsExhaustive || Boolean(item.gold.relationScope))
      && Array.isArray(item.gold.relations)
      && item.gold.relations.every((relation) => isRecord(relation)
        && typeof relation.source === "string"
        && typeof relation.target === "string"
        && typeof relation.type === "string"
        && (relation.sourceAliases === undefined || isStringArray(relation.sourceAliases))
        && (relation.targetAliases === undefined || isStringArray(relation.targetAliases))
        && (relation.typeAliases === undefined || isStringArray(relation.typeAliases)));
  });
}

export function evaluateVisualQuality(dataset: VisualQualityDataset, predictions: Record<string, VisualKnowledgeAnalysis>) {
  const approvedCases = dataset.cases.filter((item) => item.approval === "approved");
  const realApprovedCases = approvedCases.filter((item) => item.provenance === "user-authorized-real" && item.outboundApproved);
  const holdoutCases = realApprovedCases.filter((item) => item.split === "holdout");
  const nodeCounts: Counts = { truePositive: 0, predicted: 0, expected: 0 };
  const relationCounts: Counts = { truePositive: 0, predicted: 0, expected: 0 };
  let usefulCorrect = 0;
  let ocrTermsFound = 0;
  let ocrTermsExpected = 0;
  let relationsWithoutEvidence = 0;
  let keyRelationsMatched = 0;
  let keyRelationsExpected = 0;
  let exhaustiveRelationCases = 0;
  const exhaustiveRelationDiagnostics: { id: string; matched: number; predicted: number; expected: number; precision: number; recall: number }[] = [];
  const missingPredictionIds: string[] = [];

  for (const item of approvedCases) {
    const prediction = predictions[item.id];
    if (!prediction) {
      missingPredictionIds.push(item.id);
      continue;
    }
    if (prediction.useful === item.gold.useful) usefulCorrect += 1;
    const predictedNodes = new Set(prediction.suggestedNodes.map((node) => node.nodeId));
    const expectedNodes = new Set(item.gold.suggestedNodeIds);
    nodeCounts.predicted += predictedNodes.size;
    nodeCounts.expected += expectedNodes.size;
    nodeCounts.truePositive += [...predictedNodes].filter((id) => expectedNodes.has(id)).length;

    keyRelationsExpected += item.gold.relations.length;
    keyRelationsMatched += oneToOneRelationMatches(prediction.relations, item.gold.relations);
    if (item.gold.relationsExhaustive) {
      exhaustiveRelationCases += 1;
      const inScopePredictions = prediction.relations.filter((relation) => endpointIsInScope(relation.source, item) && endpointIsInScope(relation.target, item));
      const matched = oneToOneRelationMatches(inScopePredictions, item.gold.relations);
      relationCounts.predicted += inScopePredictions.length;
      relationCounts.expected += item.gold.relations.length;
      relationCounts.truePositive += matched;
      exhaustiveRelationDiagnostics.push({
        id: item.id,
        matched,
        predicted: inScopePredictions.length,
        expected: item.gold.relations.length,
        precision: inScopePredictions.length ? matched / inScopePredictions.length : item.gold.relations.length ? 0 : 1,
        recall: item.gold.relations.length ? matched / item.gold.relations.length : inScopePredictions.length ? 0 : 1,
      });
    }
    relationsWithoutEvidence += prediction.relations.filter((relation) => !relation.evidence.trim()).length;

    const ocr = normalize(prediction.ocrText);
    ocrTermsExpected += item.gold.ocrTerms.length;
    ocrTermsFound += item.gold.ocrTerms.filter((term) => ocr.includes(normalize(term))).length;
  }

  const evaluatedCount = approvedCases.length - missingPredictionIds.length;
  const report = {
    dataset: { total: dataset.cases.length, approved: approvedCases.length, realApproved: realApprovedCases.length, holdout: holdoutCases.length, exhaustiveRelationCases, evaluated: evaluatedCount, requiredRealApproved: 30, requiredHoldout: 6, requiredExhaustiveRelationCases: 6 },
    usefulnessAccuracy: evaluatedCount ? usefulCorrect / evaluatedCount : 0,
    nodeAttachment: metrics(nodeCounts),
    relations: metrics(relationCounts),
    exhaustiveRelationDiagnostics,
    keyRelations: { matched: keyRelationsMatched, expected: keyRelationsExpected, recall: keyRelationsExpected ? keyRelationsMatched / keyRelationsExpected : 1 },
    ocrTermRecall: ocrTermsExpected ? ocrTermsFound / ocrTermsExpected : 1,
    relationsWithoutEvidence,
    missingPredictionIds,
  };
  return {
    ...report,
    calibration: {
      passed: realApprovedCases.length >= 30
        && !missingPredictionIds.length
        && report.usefulnessAccuracy >= .85
        && report.nodeAttachment.precision >= .85
        && report.keyRelations.recall >= .65
        && report.relationsWithoutEvidence === 0,
    },
    release: {
      passed: realApprovedCases.length >= 30
        && holdoutCases.length >= 6
        && exhaustiveRelationCases >= 6
        && !missingPredictionIds.length
        && report.usefulnessAccuracy >= .85
        && report.nodeAttachment.precision >= .85
        && report.keyRelations.recall >= .65
        && report.relations.precision >= .9
        && report.relationsWithoutEvidence === 0,
      blockers: [
        ...(realApprovedCases.length < 30 ? [`真实且授权的人工审核图片不足 30 张（当前 ${realApprovedCases.length} 张）`] : []),
        ...(holdoutCases.length < 6 ? [`未参与调参的独立 holdout 图片不足 6 张（当前 ${holdoutCases.length} 张）`] : []),
        ...(exhaustiveRelationCases < 6 ? [`穷举标注关系的图片不足 6 张（当前 ${exhaustiveRelationCases} 张），不能计算可信的关系精确率`] : []),
        ...(missingPredictionIds.length ? [`${missingPredictionIds.length} 张图片缺少模型预测`] : []),
        ...(report.usefulnessAccuracy < .85 ? ["图片价值判断准确率低于 0.85"] : []),
        ...(report.nodeAttachment.precision < .85 ? ["知识卡片挂载精确率低于 0.85"] : []),
        ...(report.keyRelations.recall < .65 ? ["关键视觉关系召回率低于 0.65"] : []),
        ...(exhaustiveRelationCases >= 6 && report.relations.precision < .9 ? ["穷举标注集上的视觉关系精确率低于 0.90"] : []),
        ...(report.relationsWithoutEvidence ? [`${report.relationsWithoutEvidence} 条关系缺少可见证据`] : []),
      ],
    },
  };
}
