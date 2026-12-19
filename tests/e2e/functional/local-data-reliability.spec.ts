import { expect, test } from "@playwright/test";

const currentUserKey = "zhijing-current-user-v1";
const workbenchKey = "knowledge-workbench-data-v1";

function accountId(email: string) {
  const normalized = email.trim().toLocaleLowerCase("en-US");
  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `local-${(hash >>> 0).toString(36)}`;
}

function scoped(account: string, key: string) {
  return `zhijing-account:${account}:${key}`;
}

async function loadPreset(page: import("@playwright/test").Page) {
  const manager = page.getByLabel("知识图谱管理页面");
  await manager.getByRole("button", { name: "载入预制示例" }).click();
  await expect(page.locator(".knowledge-view-graph .flow-node-label")).toHaveCount(13);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/");
});

test("local accounts keep their complete workbench data in separate namespaces", async ({ page }) => {
  const first = { id: accountId("first@zhijing.local"), email: "first@zhijing.local", name: "甲账户" };
  const second = { id: accountId("second@zhijing.local"), email: "second@zhijing.local", name: "乙账户" };

  await page.evaluate(({ key, user }) => localStorage.setItem(key, JSON.stringify(user)), { key: currentUserKey, user: first });
  await page.reload();
  await loadPreset(page);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key) || "", scoped(first.id, workbenchKey))).toContain("AI Infra 学习地图");

  await page.evaluate(({ key, user }) => localStorage.setItem(key, JSON.stringify(user)), { key: currentUserKey, user: second });
  await page.reload();
  const secondManager = page.getByLabel("知识图谱管理页面");
  await expect(secondManager.getByText("还没有创建知识图谱")).toBeVisible();
  await expect(secondManager.getByText("AI Infra 学习地图")).toHaveCount(0);
  await loadPreset(page);

  await page.evaluate(({ key, user }) => localStorage.setItem(key, JSON.stringify(user)), { key: currentUserKey, user: first });
  await page.reload();
  await page.getByRole("button", { name: "切换知识库" }).click();
  await expect(page.getByLabel("知识图谱管理页面").locator(".library-card").filter({ hasText: "AI Infra 学习地图" })).toHaveCount(1);

  const stored = await page.evaluate(({ firstKey, secondKey }) => ({
    first: localStorage.getItem(firstKey),
    second: localStorage.getItem(secondKey),
  }), { firstKey: scoped(first.id, workbenchKey), secondKey: scoped(second.id, workbenchKey) });
  expect(stored.first).toContain("AI Infra 学习地图");
  expect(stored.second).toContain("AI Infra 学习地图");
  expect(stored.first).not.toBe(stored.second);
});

test("legacy unscoped data is adopted once and remains as a recovery copy", async ({ page }) => {
  const user = { id: accountId("migration@zhijing.local"), email: "migration@zhijing.local", name: "迁移账户" };
  const legacy = { version: 2, updatedAt: new Date().toISOString(), data: {
    conversations: [], knowledgeNodes: [], importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments: {},
    knowledgeQaMessages: [], panelWidths: { knowledge: 440, history: 330 }, knowledgeLibraries: [],
  } };
  await page.evaluate(({ currentKey, legacyKey, userValue, legacyValue }) => {
    localStorage.setItem(currentKey, JSON.stringify(userValue));
    localStorage.setItem(legacyKey, JSON.stringify(legacyValue));
  }, { currentKey: currentUserKey, legacyKey: workbenchKey, userValue: user, legacyValue: legacy });
  await page.reload();

  const migration = await page.evaluate(({ legacyKey, scopedKey }) => ({
    legacy: localStorage.getItem(legacyKey),
    scoped: localStorage.getItem(scopedKey),
    owner: localStorage.getItem("zhijing-account-storage-migration-owner-v1"),
  }), { legacyKey: workbenchKey, scopedKey: scoped(user.id, workbenchKey) });
  const scopedPayload = JSON.parse(migration.scoped || "null");
  const legacyPayload = JSON.parse(migration.legacy || "null");
  expect(scopedPayload?.version).toBe(legacyPayload?.version);
  expect(scopedPayload?.data).toEqual(legacyPayload?.data);
  expect(migration.owner).toBe(user.id);
});

test("backup is complete, excludes API keys, and malformed import preserves current data", async ({ page }) => {
  await page.reload();
  await loadPreset(page);
  await page.evaluate(() => localStorage.setItem("knowledge-workbench-provider-credentials-device-v1", JSON.stringify({ deepseek: { apiKey: "must-not-export", selectedModelIds: ["deepseek-chat"] } })));
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "数据管理" }).click();
  const storageSummary = page.locator(".data-local-summary");
  await expect(storageSummary).toContainText("本地容量充足");
  expect(await storageSummary.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /导出当前账户全部数据/ }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const backupText = Buffer.concat(chunks).toString("utf8");
  const backup = JSON.parse(backupText) as { format: string; version: number; summary: { libraries: number; knowledgeNodes: number }; integrity: { algorithm: string; value: string }; data: Record<string, unknown> };
  expect(backup.format).toBe("zhijing-workbench");
  expect(backup.version).toBe(4);
  expect(backup.summary).toMatchObject({ libraries: 2, knowledgeNodes: 23 });
  expect(backup.integrity).toMatchObject({ algorithm: "SHA-256" });
  expect(backup.integrity.value).toMatch(/^[a-f0-9]{64}$/);
  expect(Array.isArray((backup as { mediaAssets?: unknown }).mediaAssets)).toBe(true);
  expect(backupText).not.toContain("must-not-export");

  await page.locator('.data-actions input[type="file"]').setInputFiles({
    name: "tampered.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...backup, data: { ...backup.data, knowledgeNodes: [] } })),
  });
  await expect(page.locator(".toast")).toContainText("备份校验失败");

  await page.locator('.data-actions input[type="file"]').setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "zhijing-workbench", version: 2, data: { conversations: "broken" } })),
  });
  await expect(page.locator(".toast")).toContainText("不是有效的知径工作台备份");
  await page.getByRole("button", { name: "关闭设置" }).click();
  await page.getByRole("button", { name: "切换知识库" }).click();
  await expect(page.getByLabel("知识图谱管理页面").locator(".library-card").filter({ hasText: "AI Infra 学习地图" })).toHaveCount(1);
});

test("corrupt persisted data is quarantined before the app starts empty", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate((key) => localStorage.setItem(key, "{not-json"), workbenchKey);
  await page.goto("/");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "数据管理" }).click();
  await expect(page.getByRole("alert")).toContainText("已从异常数据中安全恢复");
  const quarantined = await page.evaluate((prefix) => Object.keys(localStorage).some((key) => key.startsWith(prefix)), `${workbenchKey}:corrupt:`);
  expect(quarantined).toBe(true);
});
