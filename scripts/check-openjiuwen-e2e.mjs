import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function loadLocalVars() {
  const file = path.join(root, ".dev.vars");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/u)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/u);
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^(?:"(.*)"|'(.*)')$/u, "$1$2");
  }
}

function sidecarPython() {
  if (process.env.OPENJIUWEN_PYTHON) return process.env.OPENJIUWEN_PYTHON;
  return process.platform === "win32"
    ? path.join(root, "integrations", "openjiuwen", ".venv", "Scripts", "python.exe")
    : path.join(root, "integrations", "openjiuwen", ".venv", "bin", "python");
}

async function waitUntilReady(url, deadlineMs = 25_000) {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return;
    } catch {
      // The process may still be importing the openJiuwen runtime.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("openJiuwen sidecar did not become ready in time");
}

loadLocalVars();
if (!process.env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is required for the real E2E check");

const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
const serviceToken = randomBytes(32).toString("hex");
const port = 18_765;
const sidecarUrl = `http://127.0.0.1:${port}`;
const apiBase = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/chat\/completions\/?$/u, "");
const python = sidecarPython();
if (!existsSync(python)) throw new Error(`openJiuwen Python environment is missing: ${python}`);

Object.assign(process.env, {
  OPENJIUWEN_DIGEST_MODE: "required",
  OPENJIUWEN_SIDECAR_URL: sidecarUrl,
  OPENJIUWEN_SERVICE_TOKEN: serviceToken,
});

const sidecar = spawn(python, ["-m", "zhijing_openjiuwen.server"], {
  cwd: path.join(root, "integrations", "openjiuwen"),
  env: {
    ...process.env,
    OPENJIUWEN_HOST: "127.0.0.1",
    OPENJIUWEN_PORT: String(port),
    OPENJIUWEN_SERVICE_TOKEN: serviceToken,
    OPENJIUWEN_MODEL_PROVIDER: "openai",
    OPENJIUWEN_API_BASE: apiBase,
    OPENJIUWEN_API_KEY: process.env.DEEPSEEK_API_KEY,
    OPENJIUWEN_MODEL: model,
    OPENJIUWEN_ALLOWED_MODELS: model,
    OPENJIUWEN_LLM_SSL_VERIFY: "true",
    OPENJIUWEN_SDK_LOG_LEVEL: "ERROR",
  },
  stdio: "ignore",
  windowsHide: true,
});

try {
  await waitUntilReady(`${sidecarUrl}/health`);
  const { POST } = await import("../app/api/knowledge-digests/preview/route.ts");
  const response = await POST(new Request("http://localhost/api/knowledge-digests/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jobId: "openjiuwen-e2e-public-rag-1",
      providerId: "deepseek",
      modelId: model,
      conversations: [{
        id: "public-rag-conversation",
        title: "检索增强生成",
        messages: [
          { id: "1", role: "user", text: "什么是检索增强生成？" },
          { id: "2", role: "assistant", text: "检索增强生成（RAG）会先从外部知识库检索相关证据，再让生成模型依据证据回答问题。" },
        ],
      }],
      sourceDocuments: [],
      knowledge: { nodes: [], documents: {}, aliases: {} },
    }),
  }));
  const payload = await response.json();
  if (!response.ok) throw new Error(`digest preview failed: ${payload.code || response.status}`);
  if (!Array.isArray(payload.candidates) || payload.candidates.length < 1) throw new Error("digest preview returned no review candidates");
  const safe = {
    status: response.status,
    providerId: payload.providerId,
    modelId: payload.modelId,
    chunkCount: Array.isArray(payload.chunks) ? payload.chunks.length : 0,
    candidateCount: payload.candidates.length,
    evidenceCount: payload.candidates.reduce((count, candidate) => count + (Array.isArray(candidate.evidence) ? candidate.evidence.length : 0), 0),
    orchestrationFramework: payload.orchestration?.framework,
    orchestrationRunCount: Array.isArray(payload.orchestration?.runs) ? payload.orchestration.runs.length : 0,
    outputSha256: createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
  };
  process.stdout.write(`${JSON.stringify(safe, null, 2)}\n`);
} finally {
  sidecar.kill();
  await Promise.race([
    new Promise((resolve) => sidecar.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 2_000)),
  ]);
}
