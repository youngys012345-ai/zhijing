import assert from "node:assert/strict";
import test from "node:test";
import { classifyChatStreamFinishReason, mergeInterruptedChatContinuation } from "../app/lib/chat-stream.ts";

test("a normal finish reason closes a stream without waiting for a DONE sentinel", () => {
  assert.equal(classifyChatStreamFinishReason("stop"), "done");
  assert.equal(classifyChatStreamFinishReason("content_filter"), "done");
});

test("a length finish reason is distinguishable from normal completion", () => {
  assert.equal(classifyChatStreamFinishReason("length"), "truncated");
  assert.equal(classifyChatStreamFinishReason(null), "continue");
  assert.equal(classifyChatStreamFinishReason(undefined), "continue");
});

test("continuing an interrupted answer removes only an exact repeated boundary", () => {
  assert.equal(mergeInterruptedChatContinuation("第一段内容，需要保留的边界句", "需要保留的边界句，然后继续。"), "第一段内容，需要保留的边界句，然后继续。");
  assert.equal(mergeInterruptedChatContinuation("已有内容。", "新的内容。"), "已有内容。新的内容。");
  assert.equal(mergeInterruptedChatContinuation("", "从头回答"), "从头回答");
});
