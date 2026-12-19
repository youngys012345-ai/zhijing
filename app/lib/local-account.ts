export type LocalAccount = {
  id: string;
  email: string;
  name: string;
};

export const localUsersStorageKey = "zhijing-local-users-v1";
export const currentLocalUserStorageKey = "zhijing-current-user-v1";
export const legacyAccountMigrationOwnerKey = "zhijing-account-storage-migration-owner-v1";

export const legacyWorkbenchStorageKeys = {
  workbench: "knowledge-workbench-data-v1",
  providerSession: "knowledge-workbench-provider-credentials-session-v1",
  providerDevice: "knowledge-workbench-provider-credentials-device-v1",
  providerCredentialMode: "knowledge-workbench-provider-credential-mode-v1",
  chatClientId: "knowledge-workbench-chat-client-id-v1",
  drafts: "knowledge-workbench-chat-drafts-v1",
  activeConversation: "knowledge-workbench-active-conversation-v1",
  colorTheme: "knowledge-workbench-color-theme",
} as const;

export type AccountStorageKeys = typeof legacyWorkbenchStorageKeys;

export function localAccountId(email: string) {
  const normalized = email.trim().toLocaleLowerCase("en-US");
  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `local-${(hash >>> 0).toString(36)}`;
}

export function normalizeLocalAccount(value: unknown): LocalAccount | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<LocalAccount>;
  if (typeof candidate.email !== "string" || typeof candidate.name !== "string") return null;
  return {
    id: typeof candidate.id === "string" && candidate.id ? candidate.id : localAccountId(candidate.email),
    email: candidate.email.trim().toLocaleLowerCase("en-US"),
    name: candidate.name.trim() || candidate.email,
  };
}

export function readCurrentLocalAccount(): LocalAccount {
  if (typeof window === "undefined") return { id: "guest", email: "", name: "本地用户" };
  try {
    const account = normalizeLocalAccount(JSON.parse(window.localStorage.getItem(currentLocalUserStorageKey) || "null"));
    return account ?? { id: "guest", email: "", name: "本地用户" };
  } catch {
    return { id: "guest", email: "", name: "本地用户" };
  }
}

export function accountStorageKey(accountId: string, legacyKey: string) {
  return `zhijing-account:${accountId}:${legacyKey}`;
}

export function createAccountStorageKeys(accountId: string): AccountStorageKeys {
  if (accountId === "guest") return legacyWorkbenchStorageKeys;
  return Object.fromEntries(Object.entries(legacyWorkbenchStorageKeys).map(([name, key]) => [name, accountStorageKey(accountId, key)])) as AccountStorageKeys;
}

/**
 * The first local account opened after the namespace upgrade adopts the old
 * unscoped prototype data. The legacy values remain intact as a recovery copy.
 */
export function migrateLegacyAccountStorage(accountId: string, keys: AccountStorageKeys) {
  if (typeof window === "undefined" || accountId === "guest") return false;
  try {
    if (window.localStorage.getItem(legacyAccountMigrationOwnerKey)) return false;
    Object.entries(legacyWorkbenchStorageKeys).forEach(([name, legacyKey]) => {
      const scopedKey = keys[name as keyof AccountStorageKeys];
      const target = name === "providerSession" ? window.sessionStorage : window.localStorage;
      const source = name === "providerSession" ? window.sessionStorage : window.localStorage;
      if (target.getItem(scopedKey) === null) {
        const legacyValue = source.getItem(legacyKey);
        if (legacyValue !== null) target.setItem(scopedKey, legacyValue);
      }
    });
    window.localStorage.setItem(legacyAccountMigrationOwnerKey, accountId);
    return true;
  } catch {
    return false;
  }
}
