import type { Page } from "@playwright/test";

const seededConversations = [
  {
    id: "conversation-vllm",
    title: "vLLM 推理优化",
    updatedAt: "刚刚",
    tags: ["kv"],
    providerId: "deepseek",
    modelId: "deepseek-flash",
    messages: [
      { id: 1, role: "user", text: "PagedAttention 如何降低 KV Cache 显存碎片？", time: "10:00" },
      { id: 2, role: "ai", text: "PagedAttention 使用分页块表管理 KV Cache，从而减少连续显存预留和碎片。", time: "10:01", providerId: "deepseek", modelId: "deepseek-flash" },
    ],
  },
  {
    id: "conversation-training",
    title: "分布式训练原理",
    updatedAt: "昨天",
    tags: ["training"],
    providerId: "deepseek",
    modelId: "deepseek-flash",
    messages: [
      { id: 3, role: "user", text: "数据并行为什么需要集合通信？", time: "09:00" },
      { id: 4, role: "ai", text: "数据并行通过 AllReduce 同步各设备的梯度，以保持模型参数一致。", time: "09:01", providerId: "deepseek", modelId: "deepseek-flash" },
    ],
  },
];

export const enterCurrentLibrary = async (page: Page) => {
  const manager = page.getByLabel("知识图谱管理页面");
  if (!await manager.isVisible()) return;
  const enter = manager.getByRole("button", { name: /进入工作台/ }).first();
  if (await enter.isVisible()) {
    await enter.click();
    await manager.waitFor({ state: "hidden" });
  }
};

export const openPresetWorkspace = async (page: Page, options: { conversations?: boolean } = {}) => {
  await page.goto("/");
  await page.locator(".workspace-shell").waitFor({ state: "visible" });
  const manager = page.getByLabel("知识图谱管理页面");
  if (await manager.isVisible()) {
    const preset = manager.getByRole("button", { name: "载入预制示例" });
    if (await preset.isVisible()) {
      await preset.click();
      await manager.waitFor({ state: "hidden" });
    }
    else await enterCurrentLibrary(page);
  }

  const listTab = page.getByRole("complementary", { name: "知识树" }).getByRole("tab", { name: "列表" });
  if (await listTab.isVisible()) await listTab.click();

  if (!options.conversations) return;
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.endsWith("knowledge-workbench-data-v1")));
  await page.evaluate((conversations) => {
    const key = Object.keys(localStorage).find((item) => item.endsWith("knowledge-workbench-data-v1"));
    if (!key) throw new Error("预制知识库未成功写入本地状态");
    const oldValue = localStorage.getItem(key);
    const envelope = JSON.parse(oldValue || "null");
    if (!envelope?.data) throw new Error("预制知识库未成功写入本地状态");
    envelope.data.conversations = conversations;
    envelope.data.activeConversationId = conversations[0]?.id;
    const activeId = envelope.data.activeKnowledgeLibraryId;
    const library = envelope.data.knowledgeLibraries?.find((item: { id: string }) => item.id === activeId) ?? envelope.data.knowledgeLibraries?.[0];
    if (library?.snapshot) {
      library.snapshot.conversations = conversations;
      library.snapshot.activeConversationId = conversations[0]?.id;
    }
    envelope.updatedAt = new Date().toISOString();
    const newValue = JSON.stringify(envelope);
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: localStorage }));
  }, seededConversations);
  await page.getByRole("button", { name: /vLLM 推理优化/ }).waitFor();
  await page.reload();
  await enterCurrentLibrary(page);
  const restoredListTab = page.getByRole("complementary", { name: "知识树" }).getByRole("tab", { name: "列表" });
  if (await restoredListTab.isVisible()) await restoredListTab.click();
};
