export type BackupIntegrity = { algorithm: "SHA-256"; value: string };

const bytes = (value: string) => new TextEncoder().encode(value);

export function serializedByteLength(value: unknown) {
  return bytes(JSON.stringify(value)).byteLength;
}

export async function createBackupIntegrity(data: unknown): Promise<BackupIntegrity> {
  const digest = await crypto.subtle.digest("SHA-256", bytes(JSON.stringify(data)));
  return {
    algorithm: "SHA-256",
    value: [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join(""),
  };
}

export async function verifyBackupIntegrity(data: unknown, integrity: unknown) {
  if (!integrity || typeof integrity !== "object") return false;
  const candidate = integrity as Partial<BackupIntegrity>;
  if (candidate.algorithm !== "SHA-256" || !/^[a-f0-9]{64}$/u.test(candidate.value ?? "")) return false;
  const expected = await createBackupIntegrity(data);
  return expected.value === candidate.value;
}

export function localDataPressure(byteLength: number) {
  const megabytes = byteLength / (1024 * 1024);
  if (megabytes >= 3.5) return { level: "critical" as const, message: "本地数据已接近常见浏览器容量上限，请立即导出备份并清理不需要的附件。" };
  if (megabytes >= 2.5) return { level: "warning" as const, message: "本地数据量较大，建议现在导出备份，避免后续保存失败。" };
  return { level: "normal" as const, message: "本地容量充足；仍建议定期导出带校验和的备份。" };
}
