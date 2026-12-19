import test from "node:test";
import assert from "node:assert/strict";
import { createBackupIntegrity, localDataPressure, serializedByteLength, verifyBackupIntegrity } from "../app/lib/workbench-backup.ts";
import { createPortableMediaAssets, hashMediaBlob, parsePortableMediaAssets, type MediaAssetRecord } from "../app/lib/media-asset-store.ts";

test("backup integrity detects any data modification", async () => {
  const data = { conversations: [{ id: "c1", title: "原始内容" }], nodes: 3 };
  const integrity = await createBackupIntegrity(data);
  assert.match(integrity.value, /^[a-f0-9]{64}$/u);
  assert.equal(await verifyBackupIntegrity(data, integrity), true);
  assert.equal(await verifyBackupIntegrity({ ...data, nodes: 4 }, integrity), false);
});

test("local data pressure warns before common localStorage limits", () => {
  assert.equal(serializedByteLength({ text: "中文" }), new TextEncoder().encode(JSON.stringify({ text: "中文" })).byteLength);
  assert.equal(localDataPressure(2 * 1024 * 1024).level, "normal");
  assert.equal(localDataPressure(3 * 1024 * 1024).level, "warning");
  assert.equal(localDataPressure(4 * 1024 * 1024).level, "critical");
});

test("v4 media backup round-trips bytes and rebinds assets to the importing account", async () => {
  const blob = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])], { type: "image/png" });
  const record: MediaAssetRecord = {
    id: "asset-1",
    namespace: "account-old:library-1",
    accountId: "account-old",
    libraryId: "library-1",
    contentHash: await hashMediaBlob(blob),
    originalName: "architecture.png",
    mimeType: "image/png",
    byteSize: blob.size,
    width: 640,
    height: 360,
    createdAt: "2026-10-27T00:00:00.000Z",
    updatedAt: "2026-10-27T00:00:00.000Z",
    blob,
    thumbnail: blob,
  };
  const portable = await createPortableMediaAssets([record]);
  const integrity = await createBackupIntegrity({ data: { cards: 1 }, mediaAssets: portable });
  assert.equal(await verifyBackupIntegrity({ data: { cards: 1 }, mediaAssets: portable }, integrity), true);
  const restored = await parsePortableMediaAssets(portable, "account-new");
  assert.equal(restored[0]?.accountId, "account-new");
  assert.equal(restored[0]?.namespace, "account-new:library-1");
  assert.equal(restored[0]?.contentHash, record.contentHash);
  assert.deepEqual(new Uint8Array(await restored[0]!.blob.arrayBuffer()), new Uint8Array(await blob.arrayBuffer()));
  assert.equal(restored[0]?.thumbnail?.size, blob.size);
});

test("v4 media backup rejects tampered image bytes", async () => {
  const blob = new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0x00])], { type: "image/jpeg" });
  const portable = await createPortableMediaAssets([{
    id: "asset-2",
    namespace: "account:library",
    accountId: "account",
    libraryId: "library",
    contentHash: await hashMediaBlob(blob),
    originalName: "source.jpg",
    mimeType: "image/jpeg",
    byteSize: blob.size,
    createdAt: "2026-10-27T00:00:00.000Z",
    updatedAt: "2026-10-27T00:00:00.000Z",
    blob,
  }]);
  portable[0]!.dataBase64 = portable[0]!.dataBase64.replace(/.$/u, portable[0]!.dataBase64.endsWith("A") ? "B" : "A");
  await assert.rejects(() => parsePortableMediaAssets(portable, "account"), /MEDIA_BACKUP_/u);
});

test("v4 media backup keeps twenty images isolated across libraries during account migration", async () => {
  const records: MediaAssetRecord[] = [];
  for (let index = 0; index < 20; index += 1) {
    const blob = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, index])], { type: "image/png" });
    const libraryId = index % 2 ? "library-b" : "library-a";
    records.push({
      id: `asset-${index}`,
      namespace: `source-account:${libraryId}`,
      accountId: "source-account",
      libraryId,
      contentHash: await hashMediaBlob(blob),
      originalName: `image-${index}.png`,
      mimeType: "image/png",
      byteSize: blob.size,
      width: 640 + index,
      height: 360 + index,
      createdAt: `2026-10-27T00:00:${String(index).padStart(2, "0")}.000Z`,
      updatedAt: `2026-10-27T00:00:${String(index).padStart(2, "0")}.000Z`,
      blob,
      thumbnail: blob,
    });
  }
  const portable = await createPortableMediaAssets(records);
  const restored = await parsePortableMediaAssets(portable, "destination-account");
  assert.equal(restored.length, 20);
  assert.equal(new Set(restored.map((record) => record.contentHash)).size, 20);
  assert.equal(restored.filter((record) => record.namespace === "destination-account:library-a").length, 10);
  assert.equal(restored.filter((record) => record.namespace === "destination-account:library-b").length, 10);
  assert.equal(restored.every((record) => record.accountId === "destination-account"), true);
});
