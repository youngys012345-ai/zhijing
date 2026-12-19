export type StructuredOutputRepairResult<T> = {
  value: T;
  repaired: boolean;
  initialError?: string;
};

const errorMessage = (error: unknown) => error instanceof Error ? error.message : "STRUCTURED_OUTPUT_INVALID";

/**
 * Parse once, then allow exactly one bounded repair attempt. The caller owns
 * the repair prompt and the strict parser, so repaired evidence still passes
 * the same deterministic validation as an ordinary model response.
 */
export async function parseStructuredOutputWithSingleRepair<T>(
  initialContent: string,
  parse: (content: string) => T,
  repair: (content: string, initialError: string) => Promise<string>,
  options: { forceRepair?: boolean; forcedError?: string } = {},
): Promise<StructuredOutputRepairResult<T>> {
  let initialError = options.forcedError ?? "";
  if (!options.forceRepair) {
    try {
      return { value: parse(initialContent), repaired: false };
    } catch (error) {
      initialError = errorMessage(error);
    }
  }

  const repairedContent = await repair(initialContent, initialError || "STRUCTURED_OUTPUT_INVALID");
  try {
    return { value: parse(repairedContent), repaired: true, initialError: initialError || undefined };
  } catch (error) {
    throw Object.assign(new Error("模型输出修复一次后仍无法通过结构与证据校验。"), {
      code: "MODEL_OUTPUT_REPAIR_FAILED",
      cause: error,
      initialError,
    });
  }
}

