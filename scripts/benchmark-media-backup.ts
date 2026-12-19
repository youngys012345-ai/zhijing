import assert from "node:assert/strict";
import { createBackupIntegrity, serializedByteLength, verifyBackupIntegrity } from "../app/lib/workbench-backup.ts";
import { createMediaAssetNamespace, createPortableMediaAssets, hashMediaBlob, parsePortableMediaAssets, type MediaAssetRecord } from "../app/lib/media-asset-store.ts";

const IMAGE_COUNT = 20;
const IMAGE_BYTES = 1024 * 1024;
const THUMBNAIL_BYTES = 32 * 1024;

const makePng = (size: number, marker: number) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (let offset = 8; offset < bytes.length; offset += 1) bytes[offset] = (marker * 31 + offset * 17) % 251;
  return new Blob([bytes], { type: "image/png" });
};

const now = "2026-10-28T00:00:00.000Z";
const records: MediaAssetRecord[] = [];
for (let index = 0; index < IMAGE_COUNT; index += 1) {
  const blob = makePng(IMAGE_BYTES, index + 1);
  records.push({
    id: `benchmark-image-${index + 1}`,
    namespace: createMediaAssetNamespace("benchmark-account", index % 2 ? "library-b" : "library-a"),
    accountId: "benchmark-account",
    libraryId: index % 2 ? "library-b" : "library-a",
    contentHash: await hashMediaBlob(blob),
    originalName: `benchmark-${index + 1}.png`,
    mimeType: "image/png",
    byteSize: blob.size,
    width: 1920,
    height: 1080,
    sourceType: "upload",
    createdAt: now,
    updatedAt: now,
    blob,
    thumbnail: makePng(THUMBNAIL_BYTES, index + 101),
  });
}

const rawBytes = records.reduce((sum, record) => sum + record.blob.size + (record.thumbnail?.size ?? 0), 0);
const startRss = process.memoryUsage().rss;
const encodeStarted = performance.now();
const portable = await createPortableMediaAssets(records);
const encodeMs = performance.now() - encodeStarted;
const encodedBytes = serializedByteLength(portable);
const integrityStarted = performance.now();
const integrity = await createBackupIntegrity({ data: { benchmark: true }, mediaAssets: portable });
assert.equal(await verifyBackupIntegrity({ data: { benchmark: true }, mediaAssets: portable }, integrity), true);
const integrityMs = performance.now() - integrityStarted;
const restoreStarted = performance.now();
const restored = await parsePortableMediaAssets(portable, "restored-account");
const restoreMs = performance.now() - restoreStarted;
const endRss = process.memoryUsage().rss;

assert.equal(restored.length, IMAGE_COUNT);
assert.equal(restored.every((record) => record.accountId === "restored-account"), true);
assert.equal(restored.every((record) => record.byteSize === IMAGE_BYTES), true);
assert.ok(encodedBytes / rawBytes > 1.3 && encodedBytes / rawBytes < 1.4, "Base64 backup expansion should stay near the expected 4/3 ratio");

console.log(JSON.stringify({
  imageCount: IMAGE_COUNT,
  libraries: 2,
  rawMiB: Number((rawBytes / 1024 / 1024).toFixed(2)),
  backupMiB: Number((encodedBytes / 1024 / 1024).toFixed(2)),
  expansionRatio: Number((encodedBytes / rawBytes).toFixed(3)),
  encodeMs: Math.round(encodeMs),
  integrityMs: Math.round(integrityMs),
  restoreMs: Math.round(restoreMs),
  rssDeltaMiB: Number(((endRss - startRss) / 1024 / 1024).toFixed(2)),
}, null, 2));
