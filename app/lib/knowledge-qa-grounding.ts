export type KnowledgeQaGroundingCheck = {
  claimCount: number;
  citedClaimCount: number;
  citationCoverage: number;
  citedSourceIndexes: number[];
  invalidCitationIndexes: number[];
  status: "covered" | "caution";
};

const citationPattern = /\[(\d+)\]/g;

export function evaluateKnowledgeQaGrounding(answer: string, sourceCount: number): KnowledgeQaGroundingCheck {
  const citedSourceIndexes = new Set<number>();
  const invalidCitationIndexes = new Set<number>();
  for (const match of answer.matchAll(citationPattern)) {
    const index = Number(match[1]);
    if (index >= 1 && index <= sourceCount) citedSourceIndexes.add(index);
    else invalidCitationIndexes.add(index);
  }
  const claims = (answer.replace(/```[\s\S]*?```/g, " ").match(/[^。！？\n]+(?:[。！？](?:\s*\[\d+\])*)?/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.replace(citationPattern, "").replace(/[#>*_`\-\s]/g, "").length >= 8)
    .filter((sentence) => !sentence.includes("当前知识库资料不足"));
  const citedClaimCount = claims.filter((claim) => [...claim.matchAll(citationPattern)].some((match) => {
    const index = Number(match[1]);
    return index >= 1 && index <= sourceCount;
  })).length;
  const citationCoverage = claims.length ? citedClaimCount / claims.length : 1;
  return {
    claimCount: claims.length,
    citedClaimCount,
    citationCoverage,
    citedSourceIndexes: [...citedSourceIndexes].sort((left, right) => left - right),
    invalidCitationIndexes: [...invalidCitationIndexes].sort((left, right) => left - right),
    status: citationCoverage >= 0.8 && invalidCitationIndexes.size === 0 ? "covered" : "caution",
  };
}
