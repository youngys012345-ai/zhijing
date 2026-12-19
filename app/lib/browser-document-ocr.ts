export type LightweightOcrProgress = {
  phase: "loading" | "rendering" | "recognizing";
  page: number;
  total: number;
  progress: number;
};

export type LightweightOcrResult = {
  content: string;
  pageCount: number;
  ocrPageCount: number;
  truncated: boolean;
  warnings: string[];
  pageImages: { blob: Blob; pageNumber: number; locatorLabel: string; altText: string }[];
};

export const LIGHTWEIGHT_OCR_PAGE_LIMIT = 8;
export const LIGHTWEIGHT_OCR_TARGET_WIDTH = 1100;
export const LIGHTWEIGHT_OCR_IMAGE_CANDIDATE_LIMIT = 4;
const OCR_CONTENT_LIMIT = 60_000;

export const planLightweightOcr = (pageCount: number, pageWidth: number) => ({
  pageCount: Math.max(0, Math.floor(pageCount)),
  pagesToProcess: Math.min(LIGHTWEIGHT_OCR_PAGE_LIMIT, Math.max(0, Math.floor(pageCount))),
  imageCandidatesToCapture: Math.min(LIGHTWEIGHT_OCR_IMAGE_CANDIDATE_LIMIT, Math.max(0, Math.floor(pageCount))),
  scale: Math.min(1.8, Math.max(0.65, LIGHTWEIGHT_OCR_TARGET_WIDTH / Math.max(1, pageWidth))),
});

const canvasBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("OCR_PAGE_IMAGE_ENCODE_FAILED")), "image/jpeg", .84);
});

const cleanOcrText = (value: string) => value
  .replace(/\0/g, "")
  .replace(/\r\n?/g, "\n")
  .replace(/[ \t]+\n/g, "\n")
  .replace(/\n{3,}/g, "\n\n")
  .trim();

const abortIfNeeded = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException("OCR 已取消", "AbortError");
};

export function awaitOcrOperation<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(new DOMException("OCR 已取消", "AbortError"));
    };
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export async function recognizeScannedPdf(
  file: File,
  onProgress?: (progress: LightweightOcrProgress) => void,
  signal?: AbortSignal,
): Promise<LightweightOcrResult> {
  abortIfNeeded(signal);
  onProgress?.({ phase: "loading", page: 0, total: 0, progress: 0 });

  const [{ getDocumentProxy }, { createWorker }] = await Promise.all([
    import("unpdf"),
    import("tesseract.js"),
  ]);
  abortIfNeeded(signal);

  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()), { maxImageSize: 12_000_000 });
  const firstPage = await pdf.getPage(1);
  const initialViewport = firstPage.getViewport({ scale: 1 });
  const plan = planLightweightOcr(pdf.numPages, initialViewport.width);
  let currentPage = 0;
  const loadingSignal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(60_000)]);
  const workerPromise = createWorker("chi_sim", 1, {
    workerPath: new URL("/ocr/runtime/worker.min.js", window.location.origin).href,
    corePath: new URL("/ocr/runtime/", window.location.origin).href,
    langPath: new URL("/ocr/runtime/", window.location.origin).href,
    gzip: false,
    logger: (message) => {
      if (message.status === "recognizing text" && currentPage) {
        onProgress?.({ phase: "recognizing", page: currentPage, total: plan.pagesToProcess, progress: message.progress });
      } else if (!currentPage) {
        onProgress?.({ phase: "loading", page: 0, total: plan.pagesToProcess, progress: message.progress });
      }
    },
  });
  let cancelLoading: (() => void) | undefined;
  let worker: Awaited<ReturnType<typeof createWorker>>;
  try {
    worker = await Promise.race([workerPromise, new Promise<never>((_resolve, reject) => {
      cancelLoading = () => reject(new DOMException(loadingSignal.aborted && signal?.aborted ? "OCR 已取消" : "OCR 资源加载超时，请检查网络后重试。", signal?.aborted ? "AbortError" : "TimeoutError"));
      if (loadingSignal.aborted) cancelLoading();
      else loadingSignal.addEventListener("abort", cancelLoading, { once: true });
    })]);
  } catch (error) {
    void workerPromise.then((lateWorker) => lateWorker.terminate()).catch(() => undefined);
    const destroy = (pdf as { destroy?: () => Promise<void> }).destroy;
    if (destroy) await destroy.call(pdf).catch(() => undefined);
    throw error;
  } finally {
    if (cancelLoading) loadingSignal.removeEventListener("abort", cancelLoading);
  }
  const stopWorker = () => { void worker.terminate().catch(() => undefined); };
  signal?.addEventListener("abort", stopWorker, { once: true });

  const blocks: string[] = [];
  const pageImages: LightweightOcrResult["pageImages"] = [];
  const warnings: string[] = ["内容由快速 OCR 识别，可能存在错字，请对照原文件核验重要信息。"];
  if (pdf.numPages > plan.pagesToProcess) warnings.push(`为控制耗时，仅识别前 ${plan.pagesToProcess} 页；原文件共 ${pdf.numPages} 页。`);

  try {
    for (let pageNumber = 1; pageNumber <= plan.pagesToProcess; pageNumber += 1) {
      abortIfNeeded(signal);
      currentPage = pageNumber;
      onProgress?.({ phase: "rendering", page: pageNumber, total: plan.pagesToProcess, progress: 0 });
      const page = pageNumber === 1 ? firstPage : await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: plan.scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("浏览器无法创建 OCR 画布");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context, canvas, viewport }).promise;
      abortIfNeeded(signal);
      if (pageImages.length < plan.imageCandidatesToCapture) {
        pageImages.push({ blob: await canvasBlob(canvas), pageNumber, locatorLabel: `第 ${pageNumber} 页 · OCR`, altText: `${file.name} 第 ${pageNumber} 页扫描内容` });
      }
      const result = await awaitOcrOperation(worker.recognize(canvas), signal);
      const text = cleanOcrText(result.data.text);
      if (text) blocks.push(`[第 ${pageNumber} 页 · OCR]\n${text}`);
      canvas.width = 1;
      canvas.height = 1;
    }
  } finally {
    signal?.removeEventListener("abort", stopWorker);
    await worker.terminate().catch(() => undefined);
    const destroy = (pdf as { destroy?: () => Promise<void> }).destroy;
    if (destroy) await destroy.call(pdf).catch(() => undefined);
  }

  const raw = blocks.join("\n\n");
  if (raw.replace(/\[[^\]]+\]/g, "").trim().length < 8) throw new Error("快速 OCR 没有识别出足够的文字，请改用文字版 PDF 或更清晰的扫描件。");
  const truncated = raw.length > OCR_CONTENT_LIMIT;
  if (truncated) warnings.push("OCR 文本超过 6 万字，仅保留了前部内容。");
  return {
    content: raw.slice(0, OCR_CONTENT_LIMIT),
    pageCount: pdf.numPages,
    ocrPageCount: plan.pagesToProcess,
    truncated,
    warnings,
    pageImages,
  };
}
