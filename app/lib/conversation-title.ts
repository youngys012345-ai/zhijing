const MAX_CONVERSATION_TITLE_LENGTH = 48;

function cleanTitleText(value: string) {
  return value
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/[*_~>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactTitle(value: string) {
  const normalized = cleanTitleText(value)
    .replace(/^(?:好的|当然可以|可以|没问题|下面|以下|我来|先说结论)[，。；：:\s]*/u, "")
    .replace(/[。！？!?；;：:]\s*.*$/u, "")
    .replace(/[，,]\s*(?:下面|接下来|具体|主要|包括).*$/u, "")
    .trim();

  if (normalized.length <= MAX_CONVERSATION_TITLE_LENGTH) return normalized;
  return `${normalized.slice(0, MAX_CONVERSATION_TITLE_LENGTH - 1).trim()}…`;
}

function assistantTitleCandidate(answer: string) {
  const heading = answer.match(/^\s{0,3}#{1,6}\s+(.+)$/mu)?.[1];
  const boldLead = answer.match(/^\s*\*\*([^*\n]{4,48})\*\*/mu)?.[1];
  const firstParagraph = answer
    .replace(/```[\s\S]*?```/g, " ")
    .split(/\n\s*\n|\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line && !/^[-*+]\s/u.test(line));

  return [heading, boldLead, firstParagraph]
    .filter((candidate): candidate is string => Boolean(candidate))
    .map(compactTitle)
    .find((candidate) => candidate.length >= 4 && !/^(?:总结|回答|说明|分析|核心结论|具体如下|学习建议)$/u.test(candidate));
}

function userTopicCandidate(question: string) {
  return compactTitle(question
    .replace(/^(?:请|麻烦|能否|可以|帮我|请帮我|我想|我希望|请你)\s*/u, "")
    .replace(/^(?:解释|介绍|分析|讲讲|说明|告诉我|比较|梳理|总结)\s*/u, "")
    .replace(/(?:是什么|怎么做|如何实现|有哪些|有什么区别|为什么)(?:[？?。.]*)$/u, "")
    .trim());
}

/**
 * Builds the automatic title only after the first assistant response has
 * completed. The response is the primary signal; the user topic is retained
 * as a fallback when an answer starts with a generic transition sentence.
 */
export function summarizeConversationTitle(firstUserMessage: string, firstAssistantResponse: string) {
  const assistantCandidate = assistantTitleCandidate(firstAssistantResponse);
  const userTopic = userTopicCandidate(firstUserMessage);

  if (assistantCandidate) {
    const genericLead = /^(?:这个问题|这件事|这种情况|关键在于|核心是|答案是)/u.test(assistantCandidate);
    if (!genericLead || !userTopic) return assistantCandidate;
  }

  if (userTopic) {
    const intentSuffix = /(?:区别|对比|比较|差异)/u.test(firstUserMessage) ? "对比解析"
      : /(?:步骤|路径|学习|入门)/u.test(firstUserMessage) ? "学习路径"
        : /(?:为什么|原因)/u.test(firstUserMessage) ? "原因解析"
          : /(?:如何|怎么|方案|解决)/u.test(firstUserMessage) ? "解决方案"
            : /(?:解释|是什么|概念)/u.test(firstUserMessage) ? "概念解析"
              : "主题解析";
    const titled = userTopic.endsWith(intentSuffix) ? userTopic : `${userTopic} · ${intentSuffix}`;
    return compactTitle(titled);
  }

  return assistantCandidate || "新的学习主题";
}
