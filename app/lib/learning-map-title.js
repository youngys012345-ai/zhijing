const mapTitleSuffixPattern = /(?:学习地图|知识地图|知识图谱)$/u;

/** @param {string} topic */
export function formatLearningMapTitle(topic) {
  const normalizedTopic = topic.trim().replace(/\s+/gu, " ");
  const bareTopic = normalizedTopic.replace(mapTitleSuffixPattern, "").trim();
  return `${bareTopic || "未命名"} 学习地图`;
}
