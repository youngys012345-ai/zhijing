import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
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

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Unable to allocate a local test port"));
        return;
      }
      server.close(() => resolve(address.port));
    });
  });
}

async function waitUntilReady(url, child, deadlineMs = 30_000) {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`openJiuwen sidecar exited before becoming ready (${child.exitCode})`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return;
    } catch {
      // The SDK can take several seconds to import on a cold start.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("openJiuwen sidecar did not become ready in time");
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 2_000)),
  ]);
}

loadLocalVars();
if (!process.env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is required for the real UI E2E check");
if (!existsSync(path.join(root, "dist"))) throw new Error("Production build is missing. Run `pnpm build` first.");

const python = sidecarPython();
if (!existsSync(python)) throw new Error(`openJiuwen Python environment is missing: ${python}`);

const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
const apiBase = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/chat\/completions\/?$/u, "");
const [sidecarPort, appPort] = await Promise.all([freePort(), freePort()]);
const serviceToken = randomBytes(32).toString("hex");
const sidecarUrl = `http://127.0.0.1:${sidecarPort}`;
const sharedEnv = {
  ...process.env,
  OPENJIUWEN_DIGEST_MODE: "required",
  OPENJIUWEN_SIDECAR_URL: sidecarUrl,
  OPENJIUWEN_SERVICE_TOKEN: serviceToken,
};

const sidecar = spawn(python, ["-m", "zhijing_openjiuwen.server"], {
  cwd: path.join(root, "integrations", "openjiuwen"),
  env: {
    ...sharedEnv,
    OPENJIUWEN_HOST: "127.0.0.1",
    OPENJIUWEN_PORT: String(sidecarPort),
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
  await waitUntilReady(`${sidecarUrl}/health`, sidecar);
  const playwrightCli = path.join(root, "node_modules", "@playwright", "test", "cli.js");
  if (!existsSync(playwrightCli)) throw new Error(`Playwright CLI is missing: ${playwrightCli}`);
  const playwright = spawn(process.execPath, [playwrightCli, "test", "tests/e2e/visual/conversation-digestion-real.spec.ts"], {
    cwd: root,
    env: {
      ...sharedEnv,
      RUN_REAL_DIGEST_E2E: "1",
      PLAYWRIGHT_PORT: String(appPort),
    },
    stdio: "inherit",
    windowsHide: true,
  });
  const exitCode = await new Promise((resolve, reject) => {
    playwright.once("error", reject);
    playwright.once("exit", (code) => resolve(code ?? 1));
  });
  if (exitCode !== 0) process.exitCode = exitCode;
} finally {
  await stop(sidecar);
}
