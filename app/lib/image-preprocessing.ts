import { inspectImageBlob, type SupportedImageMimeType } from "./media-asset-store";

export type PreparedKnowledgeImage = {
  blob: Blob;
  thumbnail: Blob;
  mimeType: SupportedImageMimeType;
  width: number;
  height: number;
};

const canvasBlob = (canvas: HTMLCanvasElement, mimeType: SupportedImageMimeType, quality?: number) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("IMAGE_ENCODE_FAILED")), mimeType, quality);
});

const fitWithin = (width: number, height: number, maximum: number) => {
  const scale = Math.min(1, maximum / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

const renderBitmap = async (bitmap: ImageBitmap, dimensions: { width: number; height: number }, mimeType: SupportedImageMimeType) => {
  const canvas = document.createElement("canvas");
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const context = canvas.getContext("2d", { alpha: mimeType !== "image/jpeg" });
  if (!context) throw new Error("IMAGE_CANVAS_UNAVAILABLE");
  if (mimeType === "image/jpeg") {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, dimensions.width, dimensions.height);
  }
  context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height);
  return canvasBlob(canvas, mimeType, mimeType === "image/png" ? undefined : .88);
};

/**
 * Browser re-encoding deliberately drops EXIF and other container metadata.
 * It also bounds the model-bound image while keeping a small local thumbnail.
 */
export async function prepareKnowledgeImage(input: Blob, maximumDimension = 2_400, thumbnailDimension = 480): Promise<PreparedKnowledgeImage> {
  const { mimeType } = await inspectImageBlob(input);
  if (typeof createImageBitmap !== "function") throw new Error("IMAGE_DECODER_UNAVAILABLE");
  const bitmap = await createImageBitmap(input);
  try {
    if (!bitmap.width || !bitmap.height) throw new Error("IMAGE_DIMENSIONS_INVALID");
    const fullSize = fitWithin(bitmap.width, bitmap.height, maximumDimension);
    const thumbnailSize = fitWithin(bitmap.width, bitmap.height, thumbnailDimension);
    const [blob, thumbnail] = await Promise.all([
      renderBitmap(bitmap, fullSize, mimeType),
      renderBitmap(bitmap, thumbnailSize, mimeType),
    ]);
    return { blob, thumbnail, mimeType, width: fullSize.width, height: fullSize.height };
  } finally {
    bitmap.close();
  }
}
