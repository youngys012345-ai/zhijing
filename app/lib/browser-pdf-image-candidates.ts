export const PDF_IMAGE_SCAN_PAGE_LIMIT = 20;
export const PDF_IMAGE_CANDIDATE_LIMIT = 4;
export const PDF_IMAGE_TARGET_WIDTH = 1200;

export type PdfImageCandidateProgress = { page: number; total: number };
export type PdfPageImageCandidate = { blob: Blob; pageNumber: number; locatorLabel: string; altText: string };

export const planPdfImageCandidates = (pageCount: number, firstPageWidth: number) => ({
  pagesToScan: Math.min(PDF_IMAGE_SCAN_PAGE_LIMIT, Math.max(0, Math.floor(pageCount))),
  maximumCandidates: PDF_IMAGE_CANDIDATE_LIMIT,
  scale: Math.min(2, Math.max(.65, PDF_IMAGE_TARGET_WIDTH / Math.max(1, firstPageWidth))),
});

const canvasBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PDF_PAGE_IMAGE_ENCODE_FAILED")), "image/jpeg", .86);
});

const significantImageOperation = (args: unknown[]) => {
  const object = args.find((value) => value && typeof value === "object" && !Array.isArray(value)) as { width?: unknown; height?: unknown } | undefined;
  const objectWidth = typeof object?.width === "number" ? object.width : 0;
  const objectHeight = typeof object?.height === "number" ? object.height : 0;
  const numbers = args.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);
  const width = objectWidth || numbers.at(-2) || 0;
  const height = objectHeight || numbers.at(-1) || 0;
  // Unknown dimensions remain reviewable; known tiny icons are discarded.
  return !width || !height || width * height >= 16_384 || Math.max(width, height) >= 192;
};

export async function extractPdfPageImageCandidates(file: File, onProgress?: (progress: PdfImageCandidateProgress) => void, signal?: AbortSignal): Promise<PdfPageImageCandidate[]> {
  const abortIfNeeded = () => { if (signal?.aborted) throw new DOMException("PDF 图片提取已取消", "AbortError"); };
  abortIfNeeded();
  const [{ getDocumentProxy }, { OPS }] = await Promise.all([import("unpdf"), import("unpdf/pdfjs")]);
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()), { maxImageSize: 12_000_000 });
  try {
    const firstPage = await pdf.getPage(1);
    const firstViewport = firstPage.getViewport({ scale: 1 });
    const plan = planPdfImageCandidates(pdf.numPages, firstViewport.width);
    // Keep the installed PDF.js numeric fallbacks because some browser bundlers
    // tree-shake enum properties while leaving the operator list numeric.
    const imageOperations = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup, OPS.paintImageXObjectRepeat, 85, 86, 87, 88]);
    const candidates: PdfPageImageCandidate[] = [];
    for (let pageNumber = 1; pageNumber <= plan.pagesToScan && candidates.length < plan.maximumCandidates; pageNumber += 1) {
      abortIfNeeded();
      onProgress?.({ page: pageNumber, total: plan.pagesToScan });
      const page = pageNumber === 1 ? firstPage : await pdf.getPage(pageNumber);
      const operations = await page.getOperatorList();
      const hasReviewableImage = operations.fnArray.some((operation, index) => imageOperations.has(operation) && significantImageOperation(operations.argsArray[index] ?? []));
      if (!hasReviewableImage) continue;
      const viewport = page.getViewport({ scale: plan.scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("PDF_PAGE_IMAGE_CANVAS_UNAVAILABLE");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      candidates.push({ blob: await canvasBlob(canvas), pageNumber, locatorLabel: `第 ${pageNumber} 页`, altText: `${file.name} 第 ${pageNumber} 页图像内容` });
      canvas.width = 1;
      canvas.height = 1;
    }
    return candidates;
  } finally {
    const destroy = (pdf as { destroy?: () => Promise<void> }).destroy;
    if (destroy) await destroy.call(pdf).catch(() => undefined);
  }
}
