export const MEDIA_ASSET_DB_NAME = "zhijing-media-assets";
export const MEDIA_ASSET_DB_VERSION = 3;
export const MEDIA_ASSET_STORE_NAME = "assets";
export const MAX_IMAGE_ASSET_BYTES = 15 * 1024 * 1024;
export const MEDIA_ASSET_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;

export type SupportedImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export type MediaAssetRecord = {
  id: string;
  namespace: string;
  accountId: string;
  libraryId: string;
  contentHash: string;
  originalName: string;
  mimeType: SupportedImageMimeType;
  byteSize: number;
  width?: number;
  height?: number;
  sourceType?: "upload" | "document" | "conversation";
  sourceId?: string;
  createdAt: string;
  updatedAt: string;
  orphanedAt?: string;
  blob: Blob;
  thumbnail?: Blob;
};

export type MediaAssetMetadata = Omit<MediaAssetRecord, "blob" | "thumbnail">;
export type SaveMediaAssetInput = {
  accountId: string;
  libraryId: string;
  originalName: string;
  blob: Blob;
  width?: number;
  height?: number;
  sourceType?: MediaAssetRecord["sourceType"];
  sourceId?: string;
  thumbnail?: Blob;
};

export type PortableMediaAsset = {
  id: string;
  libraryId: string;
  contentHash: string;
  originalName: string;
  mimeType: SupportedImageMimeType;
  byteSize: number;
  width?: number;
  height?: number;
  sourceType?: MediaAssetRecord["sourceType"];
  sourceId?: string;
  createdAt: string;
  updatedAt: string;
  orphanedAt?: string;
  dataBase64: string;
  thumbnailBase64?: string;
};

const requireScopePart = (value: string, label: string) => {
  const normalized = value.trim();
  if (!normalized) throw new Error(`MEDIA_ASSET_${label.toUpperCase()}_REQUIRED`);
  return normalized;
};

export const createMediaAssetNamespace = (accountId: string, libraryId: string) => `${requireScopePart(accountId, "account")}:${requireScopePart(libraryId, "library")}`;

const bytesEqual = (bytes: Uint8Array, expected: number[], offset = 0) => expected.every((value, index) => bytes[offset + index] === value);

export async function inspectImageBlob(blob: Blob): Promise<{ mimeType: SupportedImageMimeType; byteSize: number }> {
  if (!(blob instanceof Blob) || blob.size <= 0) throw new Error("IMAGE_FILE_EMPTY");
  if (blob.size > MAX_IMAGE_ASSET_BYTES) throw new Error("IMAGE_FILE_TOO_LARGE");
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const mimeType = bytesEqual(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ? "image/png"
    : bytesEqual(bytes, [0xff, 0xd8, 0xff])
      ? "image/jpeg"
      : bytes.length >= 12 && bytesEqual(bytes, [0x52, 0x49, 0x46, 0x46]) && bytesEqual(bytes, [0x57, 0x45, 0x42, 0x50], 8)
        ? "image/webp"
        : null;
  if (!mimeType) throw new Error("IMAGE_FILE_UNSUPPORTED");
  return { mimeType, byteSize: blob.size };
}

export async function hashMediaBlob(blob: Blob) {
  const bytes = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

const requestResult = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("MEDIA_ASSET_DB_REQUEST_FAILED"));
});

const transactionDone = (transaction: IDBTransaction) => new Promise<void>((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onerror = () => reject(transaction.error ?? new Error("MEDIA_ASSET_DB_TRANSACTION_FAILED"));
  transaction.onabort = () => reject(transaction.error ?? new Error("MEDIA_ASSET_DB_TRANSACTION_ABORTED"));
});

export function openMediaAssetDatabase() {
  if (!globalThis.indexedDB) return Promise.reject(new Error("MEDIA_ASSET_DB_UNAVAILABLE"));
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = globalThis.indexedDB.open(MEDIA_ASSET_DB_NAME, MEDIA_ASSET_DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      const store = database.objectStoreNames.contains(MEDIA_ASSET_STORE_NAME)
        ? request.transaction!.objectStore(MEDIA_ASSET_STORE_NAME)
        : database.createObjectStore(MEDIA_ASSET_STORE_NAME, { keyPath: "id" });
      if (!store.indexNames.contains("by_namespace")) store.createIndex("by_namespace", "namespace", { unique: false });
      if (!store.indexNames.contains("by_namespace_hash")) store.createIndex("by_namespace_hash", ["namespace", "contentHash"], { unique: true });
      if (!store.indexNames.contains("by_account")) store.createIndex("by_account", "accountId", { unique: false });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("MEDIA_ASSET_DB_OPEN_FAILED"));
    request.onblocked = () => reject(new Error("MEDIA_ASSET_DB_BLOCKED"));
  });
}

const metadata = (record: MediaAssetRecord): MediaAssetMetadata => ({
  id: record.id,
  namespace: record.namespace,
  accountId: record.accountId,
  libraryId: record.libraryId,
  contentHash: record.contentHash,
  originalName: record.originalName,
  mimeType: record.mimeType,
  byteSize: record.byteSize,
  width: record.width,
  height: record.height,
  sourceType: record.sourceType,
  sourceId: record.sourceId,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  orphanedAt: record.orphanedAt,
});

export async function saveMediaAsset(input: SaveMediaAssetInput): Promise<{ asset: MediaAssetMetadata; created: boolean }> {
  const namespace = createMediaAssetNamespace(input.accountId, input.libraryId);
  const inspected = await inspectImageBlob(input.blob);
  const contentHash = await hashMediaBlob(input.blob);
  const database = await openMediaAssetDatabase();
  try {
    const transaction = database.transaction(MEDIA_ASSET_STORE_NAME, "readwrite");
    const store = transaction.objectStore(MEDIA_ASSET_STORE_NAME);
    const existing = await requestResult(store.index("by_namespace_hash").get([namespace, contentHash]) as IDBRequest<MediaAssetRecord | undefined>);
    if (existing) {
      if (existing.orphanedAt) {
        const restored = { ...existing, orphanedAt: undefined, updatedAt: new Date().toISOString() };
        store.put(restored);
        await transactionDone(transaction);
        return { asset: metadata(restored), created: false };
      }
      transaction.abort();
      return { asset: metadata(existing), created: false };
    }
    const now = new Date().toISOString();
    const record: MediaAssetRecord = {
      id: crypto.randomUUID(),
      namespace,
      accountId: input.accountId,
      libraryId: input.libraryId,
      contentHash,
      originalName: input.originalName.trim() || "未命名图片",
      mimeType: inspected.mimeType,
      byteSize: inspected.byteSize,
      width: input.width,
      height: input.height,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      createdAt: now,
      updatedAt: now,
      blob: input.blob,
      thumbnail: input.thumbnail,
    };
    store.add(record);
    await transactionDone(transaction);
    return { asset: metadata(record), created: true };
  } finally {
    database.close();
  }
}

export async function getMediaAsset(accountId: string, libraryId: string, assetId: string) {
  const namespace = createMediaAssetNamespace(accountId, libraryId);
  const database = await openMediaAssetDatabase();
  try {
    const transaction = database.transaction(MEDIA_ASSET_STORE_NAME, "readonly");
    const record = await requestResult(transaction.objectStore(MEDIA_ASSET_STORE_NAME).get(assetId) as IDBRequest<MediaAssetRecord | undefined>);
    return record?.namespace === namespace ? record : undefined;
  } finally {
    database.close();
  }
}

export async function listMediaAssets(accountId: string, libraryId: string): Promise<MediaAssetMetadata[]> {
  const namespace = createMediaAssetNamespace(accountId, libraryId);
  const database = await openMediaAssetDatabase();
  try {
    const transaction = database.transaction(MEDIA_ASSET_STORE_NAME, "readonly");
    const records = await requestResult(transaction.objectStore(MEDIA_ASSET_STORE_NAME).index("by_namespace").getAll(namespace) as IDBRequest<MediaAssetRecord[]>);
    return records.map(metadata).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  } finally {
    database.close();
  }
}

export async function listAccountMediaAssetRecords(accountId: string): Promise<MediaAssetRecord[]> {
  requireScopePart(accountId, "account");
  const database = await openMediaAssetDatabase();
  try {
    const transaction = database.transaction(MEDIA_ASSET_STORE_NAME, "readonly");
    return await requestResult(transaction.objectStore(MEDIA_ASSET_STORE_NAME).index("by_account").getAll(accountId) as IDBRequest<MediaAssetRecord[]>);
  } finally {
    database.close();
  }
}

const bytesToBase64 = (bytes: Uint8Array) => {
  let value = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) value += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(value);
};

const base64ToBytes = (value: string) => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(value) || value.length % 4 === 1) throw new Error("MEDIA_BACKUP_BASE64_INVALID");
  try { return Uint8Array.from(atob(value), (character) => character.charCodeAt(0)); }
  catch { throw new Error("MEDIA_BACKUP_BASE64_INVALID"); }
};

const blobToBase64 = async (blob: Blob) => bytesToBase64(new Uint8Array(await blob.arrayBuffer()));

export async function createPortableMediaAssets(records: MediaAssetRecord[]): Promise<PortableMediaAsset[]> {
  const portable: PortableMediaAsset[] = [];
  // Keep only one source Blob's ArrayBuffer in flight. Promise.all is faster for
  // tiny fixtures, but multiplies peak memory when a user exports many real photos.
  for (const record of records) {
    portable.push({
      id: record.id,
      libraryId: record.libraryId,
      contentHash: record.contentHash,
      originalName: record.originalName,
      mimeType: record.mimeType,
      byteSize: record.byteSize,
      width: record.width,
      height: record.height,
      sourceType: record.sourceType,
      sourceId: record.sourceId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      orphanedAt: record.orphanedAt,
      dataBase64: await blobToBase64(record.blob),
      thumbnailBase64: record.thumbnail ? await blobToBase64(record.thumbnail) : undefined,
    });
  }
  return portable;
}

const portableText = (value: unknown, field: string, maximum: number) => {
  if (typeof value !== "string" || !value.trim() || value.length > maximum || /[\r\n\0]/u.test(value)) throw new Error(`MEDIA_BACKUP_${field.toUpperCase()}_INVALID`);
  return value.trim();
};

export async function parsePortableMediaAssets(values: unknown, accountId: string): Promise<MediaAssetRecord[]> {
  requireScopePart(accountId, "account");
  if (!Array.isArray(values) || values.length > 2_000) throw new Error("MEDIA_BACKUP_LIST_INVALID");
  const seenIds = new Set<string>();
  const records: MediaAssetRecord[] = [];
  for (const value of values) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("MEDIA_BACKUP_RECORD_INVALID");
    const candidate = value as Partial<PortableMediaAsset>;
    const id = portableText(candidate.id, "id", 180);
    if (seenIds.has(id)) throw new Error("MEDIA_BACKUP_DUPLICATE_ID");
    seenIds.add(id);
    const libraryId = portableText(candidate.libraryId, "library", 180);
    const mimeType = candidate.mimeType;
    if (mimeType !== "image/jpeg" && mimeType !== "image/png" && mimeType !== "image/webp") throw new Error("MEDIA_BACKUP_MIME_INVALID");
    const blob = new Blob([base64ToBytes(portableText(candidate.dataBase64, "data", 100 * 1024 * 1024))], { type: mimeType });
    const inspected = await inspectImageBlob(blob);
    const contentHash = await hashMediaBlob(blob);
    if (candidate.contentHash !== contentHash || candidate.byteSize !== inspected.byteSize) throw new Error("MEDIA_BACKUP_HASH_MISMATCH");
    let thumbnail: Blob | undefined;
    if (candidate.thumbnailBase64) {
      thumbnail = new Blob([base64ToBytes(candidate.thumbnailBase64)], { type: mimeType });
      await inspectImageBlob(thumbnail);
    }
    const createdAt = portableText(candidate.createdAt, "created_at", 80);
    const updatedAt = portableText(candidate.updatedAt, "updated_at", 80);
    records.push({
      id,
      namespace: createMediaAssetNamespace(accountId, libraryId),
      accountId,
      libraryId,
      contentHash,
      originalName: portableText(candidate.originalName, "name", 260),
      mimeType,
      byteSize: inspected.byteSize,
      width: typeof candidate.width === "number" && Number.isFinite(candidate.width) && candidate.width > 0 ? Math.floor(candidate.width) : undefined,
      height: typeof candidate.height === "number" && Number.isFinite(candidate.height) && candidate.height > 0 ? Math.floor(candidate.height) : undefined,
      sourceType: candidate.sourceType === "upload" || candidate.sourceType === "document" || candidate.sourceType === "conversation" ? candidate.sourceType : undefined,
      sourceId: typeof candidate.sourceId === "string" ? candidate.sourceId.slice(0, 260) : undefined,
      createdAt,
      updatedAt,
      orphanedAt: typeof candidate.orphanedAt === "string" && Number.isFinite(Date.parse(candidate.orphanedAt)) ? candidate.orphanedAt : undefined,
      blob,
      thumbnail,
    });
  }
  return records;
}

export async function replaceAccountMediaAssets(accountId: string, records: MediaAssetRecord[]) {
  requireScopePart(accountId, "account");
  if (records.some((record) => record.accountId !== accountId)) throw new Error("MEDIA_BACKUP_ACCOUNT_MISMATCH");
  const database = await openMediaAssetDatabase();
  try {
    const transaction = database.transaction(MEDIA_ASSET_STORE_NAME, "readwrite");
    const store = transaction.objectStore(MEDIA_ASSET_STORE_NAME);
    await new Promise<void>((resolve, reject) => {
      const request = store.index("by_account").openCursor(IDBKeyRange.only(accountId));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { resolve(); return; }
        cursor.delete();
        cursor.continue();
      };
      request.onerror = () => reject(request.error ?? new Error("MEDIA_BACKUP_DELETE_FAILED"));
    });
    records.forEach((record) => store.add(record));
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

export async function deleteMediaAsset(accountId: string, libraryId: string, assetId: string) {
  const record = await getMediaAsset(accountId, libraryId, assetId);
  if (!record) return false;
  const database = await openMediaAssetDatabase();
  try {
    const transaction = database.transaction(MEDIA_ASSET_STORE_NAME, "readwrite");
    transaction.objectStore(MEDIA_ASSET_STORE_NAME).delete(assetId);
    await transactionDone(transaction);
    return true;
  } finally {
    database.close();
  }
}

export async function setMediaAssetOrphaned(accountId: string, libraryId: string, assetId: string, orphaned: boolean, now = new Date()) {
  const namespace = createMediaAssetNamespace(accountId, libraryId);
  const database = await openMediaAssetDatabase();
  try {
    const transaction = database.transaction(MEDIA_ASSET_STORE_NAME, "readwrite");
    const store = transaction.objectStore(MEDIA_ASSET_STORE_NAME);
    const record = await requestResult(store.get(assetId) as IDBRequest<MediaAssetRecord | undefined>);
    if (!record || record.namespace !== namespace) {
      transaction.abort();
      return false;
    }
    if (orphaned === Boolean(record.orphanedAt)) {
      transaction.abort();
      return false;
    }
    store.put({ ...record, orphanedAt: orphaned ? now.toISOString() : undefined, updatedAt: now.toISOString() });
    await transactionDone(transaction);
    return true;
  } finally {
    database.close();
  }
}

export type MediaRetentionAction = { assetId: string; action: "keep" | "restore" | "mark" | "delete" };

export function planMediaAssetRetention(
  assets: Pick<MediaAssetMetadata, "id" | "orphanedAt">[],
  referencedAssetIds: Iterable<string>,
  options: { now?: Date; retentionMs?: number } = {},
): MediaRetentionAction[] {
  const keep = new Set(referencedAssetIds);
  const now = options.now?.getTime() ?? Date.now();
  const retentionMs = Math.max(MEDIA_ASSET_RETENTION_MS, options.retentionMs ?? MEDIA_ASSET_RETENTION_MS);
  return assets.map((asset) => {
    if (keep.has(asset.id)) return { assetId: asset.id, action: asset.orphanedAt ? "restore" : "keep" };
    if (!asset.orphanedAt) return { assetId: asset.id, action: "mark" };
    const orphanedAt = Date.parse(asset.orphanedAt);
    return { assetId: asset.id, action: Number.isFinite(orphanedAt) && now - orphanedAt >= retentionMs ? "delete" : "keep" };
  });
}

export async function deleteOrphanedMediaAssets(accountId: string, libraryId: string, referencedAssetIds: Iterable<string>, options: { now?: Date; retentionMs?: number } = {}) {
  const assets = await listMediaAssets(accountId, libraryId);
  const actions = planMediaAssetRetention(assets, referencedAssetIds, options);
  const result = { marked: 0, restored: 0, deleted: 0 };
  for (const action of actions) {
    if (action.action === "mark" && await setMediaAssetOrphaned(accountId, libraryId, action.assetId, true, options.now)) result.marked += 1;
    if (action.action === "restore" && await setMediaAssetOrphaned(accountId, libraryId, action.assetId, false, options.now)) result.restored += 1;
    if (action.action === "delete" && await deleteMediaAsset(accountId, libraryId, action.assetId)) result.deleted += 1;
  }
  return result;
}
