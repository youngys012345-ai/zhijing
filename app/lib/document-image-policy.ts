export type DocumentImageInspection = {
  width: number;
  height: number;
  byteSize: number;
};

export type DocumentImageDisposition = {
  keep: boolean;
  reason?: "tiny-dimensions" | "tiny-payload" | "invalid-dimensions";
};

/**
 * Reject obvious bullets, spacer images and tiny logos before they reach the
 * visual-model review queue. Borderline figures remain reviewable by a user.
 */
export function classifyDocumentImage(input: DocumentImageInspection): DocumentImageDisposition {
  if (!Number.isFinite(input.width) || !Number.isFinite(input.height) || input.width <= 0 || input.height <= 0) return { keep: false, reason: "invalid-dimensions" };
  if (input.byteSize < 256) return { keep: false, reason: "tiny-payload" };
  if (input.width < 96 && input.height < 96) return { keep: false, reason: "tiny-dimensions" };
  return { keep: true };
}
