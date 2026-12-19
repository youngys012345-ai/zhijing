import test from "node:test";
import assert from "node:assert/strict";
import {
  isKnowledgeCardContent,
  knowledgeCardPlainText,
  mergeKnowledgeCards,
  migrateKnowledgeCardToV2,
} from "../app/lib/knowledge-assets.ts";
import { createMediaAssetNamespace, hashMediaBlob, inspectImageBlob, MAX_IMAGE_ASSET_BYTES, MEDIA_ASSET_RETENTION_MS, planMediaAssetRetention } from "../app/lib/media-asset-store.ts";

test("legacy knowledge cards migrate to ordered v2 blocks without losing content", () => {
  const legacy = {
    summary: "分页注意力用于降低 KV Cache 碎片。",
    sections: [{ title: "核心机制", body: "逻辑块映射到物理块。" }],
    keyPoints: ["按需分配", "块表寻址"],
    sourceDocumentIds: ["doc-1"],
  };
  const migrated = migrateKnowledgeCardToV2(legacy);
  assert.equal(migrated.schemaVersion, 2);
  assert.deepEqual(migrated.sections, legacy.sections);
  assert.deepEqual(migrated.keyPoints, legacy.keyPoints);
  assert.deepEqual(migrated.blocks, [
    { id: "legacy-section-1", type: "paragraph", title: "核心机制", text: "逻辑块映射到物理块。" },
    { id: "legacy-key-points", type: "bullet-list", title: "关键要点", items: ["按需分配", "块表寻址"] },
  ]);
  assert.deepEqual(migrated.sourceRefs, [{ id: "document:doc-1", sourceType: "document", sourceId: "doc-1", label: "doc-1" }]);
  assert.equal(isKnowledgeCardContent(migrated), true);
  assert.match(knowledgeCardPlainText(migrated), /分页注意力/u);
  assert.match(knowledgeCardPlainText(migrated), /块表寻址/u);
});

test("v2 migration is idempotent and card merge preserves media and sources", () => {
  const card = migrateKnowledgeCardToV2({
    sections: [],
    keyPoints: ["已有要点"],
    blocks: [{ id: "image-1", type: "image", assetId: "asset-1", caption: "显存块表" }],
    mediaRefs: [{ assetId: "asset-1", caption: "显存块表", altText: "块表结构图" }],
    sourceRefs: [{ id: "image:asset-1", sourceType: "image", sourceId: "asset-1", label: "架构截图" }],
  });
  assert.deepEqual(migrateKnowledgeCardToV2(card), card);

  const merged = mergeKnowledgeCards(card, {
    summary: "补充说明",
    sections: [{ title: "推导", body: "由证据得到结论。" }],
    keyPoints: ["已有要点", "新要点"],
  });
  assert.deepEqual(merged.keyPoints, ["已有要点", "新要点"]);
  assert.equal(merged.mediaRefs?.[0]?.assetId, "asset-1");
  assert.equal(merged.sourceRefs?.[0]?.sourceType, "image");
});

test("image validation trusts magic bytes instead of a forged extension", async () => {
  const png = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])], { type: "text/plain" });
  assert.deepEqual(await inspectImageBlob(png), { mimeType: "image/png", byteSize: 9 });
  await assert.rejects(() => inspectImageBlob(new Blob(["not an image"], { type: "image/png" })), /IMAGE_FILE_UNSUPPORTED/u);
  await assert.rejects(() => inspectImageBlob(new Blob([new Uint8Array(MAX_IMAGE_ASSET_BYTES + 1)])), /IMAGE_FILE_TOO_LARGE/u);
});

test("asset hashes and namespaces support deterministic deduplication and isolation", async () => {
  const left = await hashMediaBlob(new Blob(["same bytes"]));
  const right = await hashMediaBlob(new Blob(["same bytes"]));
  assert.equal(left, right);
  assert.match(left, /^[a-f0-9]{64}$/u);
  assert.equal(createMediaAssetNamespace("account-a", "library-a"), "account-a:library-a");
  assert.notEqual(createMediaAssetNamespace("account-a", "library-a"), createMediaAssetNamespace("account-a", "library-b"));
  assert.throws(() => createMediaAssetNamespace("", "library-a"), /MEDIA_ASSET_ACCOUNT_REQUIRED/u);
});

test("media retention marks new orphans, restores live references and deletes only expired orphans", () => {
  const now = new Date("2026-11-03T00:00:00.000Z");
  const freshOrphan = new Date(now.getTime() - MEDIA_ASSET_RETENTION_MS + 60_000).toISOString();
  const expiredOrphan = new Date(now.getTime() - MEDIA_ASSET_RETENTION_MS - 60_000).toISOString();
  const plan = planMediaAssetRetention([
    { id: "live", orphanedAt: undefined },
    { id: "restored", orphanedAt: expiredOrphan },
    { id: "new-orphan", orphanedAt: undefined },
    { id: "fresh-orphan", orphanedAt: freshOrphan },
    { id: "expired-orphan", orphanedAt: expiredOrphan },
  ], ["live", "restored"], { now });
  assert.deepEqual(plan, [
    { assetId: "live", action: "keep" },
    { assetId: "restored", action: "restore" },
    { assetId: "new-orphan", action: "mark" },
    { assetId: "fresh-orphan", action: "keep" },
    { assetId: "expired-orphan", action: "delete" },
  ]);
});
