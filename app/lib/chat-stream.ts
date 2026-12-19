export type ChatStreamFinish = "continue" | "done" | "truncated";

export function classifyChatStreamFinishReason(reason?: string | null): ChatStreamFinish {
  if (!reason) return "continue";
  if (reason === "length") return "truncated";
  return "done";
}

export function mergeInterruptedChatContinuation(existing: string, continuation: string) {
  if (!existing) return continuation;
  if (!continuation) return existing;
  const maxOverlap = Math.min(400, existing.length, continuation.length);
  for (let size = maxOverlap; size >= 8; size -= 1) {
    if (existing.slice(-size) === continuation.slice(0, size)) return existing + continuation.slice(size);
  }
  return existing + continuation;
}
