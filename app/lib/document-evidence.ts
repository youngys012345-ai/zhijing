export type DocumentEvidenceSegment = {
  label: string;
  index: number;
  kind: "page" | "paragraph" | "document";
  content: string;
  start: number;
  end: number;
};

const markerPattern = /^\[(第\s*(\d+)\s*(页|段)(?:\s*·\s*OCR)?)\]\s*$/gm;

export function parseDocumentEvidenceSegments(content: string): DocumentEvidenceSegment[] {
  const markers = [...content.matchAll(markerPattern)];
  if (!markers.length) {
    return [{ label: "全文", index: 1, kind: "document", content: content.trim(), start: 0, end: content.length }];
  }
  return markers.map((marker, position) => {
    const markerStart = marker.index ?? 0;
    const bodyStart = markerStart + marker[0].length;
    const end = markers[position + 1]?.index ?? content.length;
    return {
      label: marker[1].replace(/\s+/g, " "),
      index: Number(marker[2]),
      kind: marker[3] === "页" ? "page" : "paragraph",
      content: content.slice(bodyStart, end).trim(),
      start: markerStart,
      end,
    };
  });
}

export function documentEvidenceLocator(content: string, offset = 0, quote = "") {
  const segments = parseDocumentEvidenceSegments(content);
  const exactQuoteOffset = quote ? content.indexOf(quote, Math.max(0, offset - 8)) : -1;
  const targetOffset = exactQuoteOffset >= 0 ? exactQuoteOffset : Math.max(0, offset);
  return segments.find((segment) => targetOffset >= segment.start && targetOffset < segment.end) ?? segments[0];
}

export function bestDocumentEvidenceSegment(content: string, terms: string[]) {
  const segments = parseDocumentEvidenceSegments(content);
  const normalizedTerms = terms.map((term) => term.toLocaleLowerCase("zh-CN"));
  return segments
    .map((segment) => {
      const normalized = segment.content.toLocaleLowerCase("zh-CN");
      const score = normalizedTerms.reduce((total, term) => total + (normalized.includes(term) ? Math.min(8, term.length + 2) : 0), 0);
      const firstMatch = normalizedTerms.map((term) => normalized.indexOf(term)).filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? 0;
      return { ...segment, score, firstMatch };
    })
    .sort((left, right) => right.score - left.score || left.index - right.index)[0];
}
