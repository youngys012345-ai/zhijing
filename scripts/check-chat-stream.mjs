const baseUrl = (process.env.ZHIJING_BASE_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
const clientId = `chat-probe-${Date.now()}`;
const cases = [
  { providerId: "deepseek", modelId: "deepseek-flash" },
  { providerId: "bailian", modelId: "qwen3.8-max" },
];

const results = [];
for (const item of cases) {
  const startedAt = performance.now();
  let firstEventAt = 0;
  let content = "";
  const errors = [];
  try {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-zhijing-client-id": clientId },
      body: JSON.stringify({ ...item, messages: [{ role: "user", content: "只回答：网络正常" }] }),
      signal: AbortSignal.timeout(120_000),
    });
    const reader = response.body?.getReader();
    if (!response.ok || !reader) throw new Error(`HTTP_${response.status}`);
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (!firstEventAt) firstEventAt = performance.now();
        if (event.type === "content") content += event.text ?? "";
        if (event.type === "error") errors.push(event.code ?? "UNKNOWN_STREAM_ERROR");
      }
    }
    results.push({
      ...item,
      status: response.status,
      firstEventMs: firstEventAt ? Math.round(firstEventAt - startedAt) : null,
      totalMs: Math.round(performance.now() - startedAt),
      content,
      errors,
      passed: content.includes("网络正常") && errors.length === 0,
    });
  } catch (error) {
    results.push({ ...item, status: 0, firstEventMs: null, totalMs: Math.round(performance.now() - startedAt), content, errors: [error instanceof Error ? error.message : "UNKNOWN_ERROR"], passed: false });
  }
}

console.log(JSON.stringify({ checkedAt: new Date().toISOString(), baseUrl, results }, null, 2));
if (results.some((result) => !result.passed)) process.exitCode = 1;
