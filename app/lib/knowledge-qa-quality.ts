import type { KnowledgeQaSource } from "./knowledge-qa.ts";

export type KnowledgeQaQualityCase = {
  id: string;
  question: string;
  expectedNodeIds: string[];
  forbiddenNodeIds?: string[];
  expectNoMatch?: boolean;
};

export type KnowledgeQaQualityMetrics = {
  total: number;
  answerable: number;
  recallAtK: number;
  meanReciprocalRank: number;
  noMatchAccuracy: number;
  isolationViolations: number;
};

export function evaluateKnowledgeQaRetrieval(
  cases: KnowledgeQaQualityCase[],
  retrieve: (question: string) => KnowledgeQaSource[],
): KnowledgeQaQualityMetrics {
  let expectedCount = 0;
  let foundCount = 0;
  let reciprocalRank = 0;
  let noMatchCount = 0;
  let correctNoMatch = 0;
  let isolationViolations = 0;
  for (const testCase of cases) {
    const results = retrieve(testCase.question);
    const rankedNodeIds = results.map((result) => result.nodeId);
    if (testCase.expectNoMatch) {
      noMatchCount += 1;
      if (!results.length) correctNoMatch += 1;
    } else {
      expectedCount += testCase.expectedNodeIds.length;
      foundCount += testCase.expectedNodeIds.filter((nodeId) => rankedNodeIds.includes(nodeId)).length;
      const firstRank = rankedNodeIds.findIndex((nodeId) => testCase.expectedNodeIds.includes(nodeId));
      if (firstRank >= 0) reciprocalRank += 1 / (firstRank + 1);
    }
    isolationViolations += (testCase.forbiddenNodeIds ?? []).filter((nodeId) => rankedNodeIds.includes(nodeId)).length;
  }
  const answerable = cases.length - noMatchCount;
  return {
    total: cases.length,
    answerable,
    recallAtK: expectedCount ? foundCount / expectedCount : 1,
    meanReciprocalRank: answerable ? reciprocalRank / answerable : 1,
    noMatchAccuracy: noMatchCount ? correctNoMatch / noMatchCount : 1,
    isolationViolations,
  };
}
