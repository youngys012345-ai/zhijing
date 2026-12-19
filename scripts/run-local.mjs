import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

const command = process.argv[2];
const forwardedArgs = process.argv.slice(3);
if (command !== "dev" && command !== "start") {
  throw new Error("Usage: node scripts/run-local.mjs <dev|start>");
}

const projectDirectory = resolve(".");
const childEnv = {
  ...process.env,
  INIT_CWD: projectDirectory,
  PWD: projectDirectory,
};
const secretsPath = resolve(projectDirectory, ".dev.vars");
const localBailianTestPath = resolve(projectDirectory, ".local-bailian-test.json");

if (existsSync(secretsPath)) {
  for (const rawLine of readFileSync(secretsPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!(key in childEnv)) childEnv[key] = value;
  }
}

if (existsSync(localBailianTestPath)) {
  try {
    const localTest = JSON.parse(readFileSync(localBailianTestPath, "utf8"));
    if (localTest?.enabled === true) {
      childEnv.BAILIAN_SHARED_TEST_MODE = "true";
      childEnv.BAILIAN_SHARED_MODEL = typeof localTest.modelId === "string" ? localTest.modelId : "qwen3.8-max";
      childEnv.BAILIAN_STOP_ON_QUOTA = localTest.stopOnQuota === false ? "false" : "true";
      if (localTest.dailyRequestLimit === null || localTest.dailyRequestLimit === "unlimited") childEnv.BAILIAN_TEST_DAILY_REQUEST_LIMIT = "unlimited";
      else if (Number.isInteger(localTest.dailyRequestLimit)) childEnv.BAILIAN_TEST_DAILY_REQUEST_LIMIT = String(localTest.dailyRequestLimit);
      if (Number.isInteger(localTest.perClientDailyLimit)) childEnv.BAILIAN_TEST_PER_CLIENT_DAILY_LIMIT = String(localTest.perClientDailyLimit);
      if (Number.isInteger(localTest.concurrencyLimit)) childEnv.BAILIAN_TEST_CONCURRENCY_LIMIT = String(localTest.concurrencyLimit);

      if (!childEnv.DASHSCOPE_API_KEY) {
        const bailianConfigPath = resolve(homedir(), ".bailian", "config.json");
        if (existsSync(bailianConfigPath)) {
          const bailianConfig = JSON.parse(readFileSync(bailianConfigPath, "utf8"));
          if (typeof bailianConfig?.api_key === "string" && bailianConfig.api_key.trim()) childEnv.DASHSCOPE_API_KEY = bailianConfig.api_key.trim();
        }
      }
    }
  } catch {
    console.warn("[local] Shared Bailian test access is disabled because its local configuration is invalid.");
  }
}

const vinextCli = resolve(projectDirectory, "node_modules", "vinext", "dist", "cli.js");
let childDirectory = projectDirectory;
let runtimeDirectory;

// A Vinext production server keeps its server bundle in memory but reads
// hashed browser assets from disk. Building into the same dist/ directory
// while the server is running can therefore leave HTML pointing at files the
// new build already removed. Serve an immutable per-process snapshot so a
// rebuild cannot break an active login or workspace page.
if (command === "start") {
  const buildDirectory = resolve(projectDirectory, "dist");
  if (!existsSync(buildDirectory)) throw new Error("Production build not found. Run `pnpm build` before `pnpm start`.");
  const runtimeRoot = resolve(projectDirectory, ".vinext-runtime");
  runtimeDirectory = resolve(runtimeRoot, `run-${process.pid}-${Date.now()}`);
  if (!runtimeDirectory.startsWith(`${runtimeRoot}\\`) && !runtimeDirectory.startsWith(`${runtimeRoot}/`)) throw new Error("Invalid runtime snapshot path.");
  mkdirSync(runtimeDirectory, { recursive: true });
  const runtimeBuildDirectory = resolve(runtimeDirectory, "dist");
  if (process.platform === "win32") {
    const copy = spawnSync("robocopy", [buildDirectory, runtimeBuildDirectory, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"], { encoding: "utf8", windowsHide: true });
    if (copy.error || copy.status === null || copy.status > 7) throw copy.error ?? new Error(`Unable to create production runtime snapshot (robocopy ${copy.status}).`);
  } else {
    cpSync(buildDirectory, runtimeBuildDirectory, { recursive: true });
  }
  childDirectory = runtimeDirectory;
}

const child = spawn(process.execPath, [vinextCli, command, ...forwardedArgs], {
  cwd: childDirectory,
  env: { ...childEnv, PWD: childDirectory },
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (runtimeDirectory && existsSync(runtimeDirectory)) rmSync(runtimeDirectory, { recursive: true, force: true });
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
