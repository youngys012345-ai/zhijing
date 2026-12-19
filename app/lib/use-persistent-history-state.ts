"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type PersistenceStatus = "loading" | "saving" | "saved" | "error";

type HistoryEntry<T> = {
  label: string;
  snapshot: T;
};

type StoredEnvelope<T> = {
  version: number;
  updatedAt: string;
  data: T;
};

type PersistentHistoryOptions<T> = {
  storageKey: string;
  version: number;
  initialState: T;
  validate: (value: unknown) => value is T;
  migrate?: (value: T) => T;
  historyLimit?: number;
  saveDelay?: number;
};

/**
 * A small local-first state engine shared by every workbench view.
 * Editing commands enter history; view-only updates can be persisted without
 * making the user's undo stack noisy.
 */
export function usePersistentHistoryState<T>({
  storageKey,
  version,
  initialState,
  validate,
  migrate = (value) => value,
  historyLimit = 80,
  saveDelay = 260,
}: PersistentHistoryOptions<T>) {
  const initialStateRef = useRef(initialState);
  const validateRef = useRef(validate);
  const migrateRef = useRef(migrate);
  const [state, setState] = useState(initialState);
  const stateRef = useRef(initialState);
  const pastRef = useRef<HistoryEntry<T>[]>([]);
  const futureRef = useRef<HistoryEntry<T>[]>([]);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState<PersistenceStatus>("loading");
  const recoveryNoticeKey = `${storageKey}:recovery-notice`;
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return window.sessionStorage.getItem(recoveryNoticeKey);
  });

  const applyState = useCallback((next: T) => {
    stateRef.current = next;
    setState(next);
    setSaveStatus("saving");
  }, []);

  useEffect(() => {
    let next = initialStateRef.current;
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const stored = JSON.parse(raw) as StoredEnvelope<unknown>;
        if (stored?.version !== version || !validateRef.current(stored.data)) throw new Error("invalid-persistent-data");
        next = migrateRef.current(stored.data);
      }
      applyState(next);
      setSaveStatus("saved");
    } catch {
      if (raw) {
        try {
          const recoveryKey = `${storageKey}:corrupt:${new Date().toISOString().replaceAll(":", "-")}`;
          window.localStorage.setItem(recoveryKey, raw);
          const notice = `检测到无法读取的本地数据，已隔离保存为 ${recoveryKey}`;
          window.sessionStorage.setItem(recoveryNoticeKey, notice);
          setRecoveryNotice(notice);
        } catch {
          const notice = "检测到无法读取的本地数据，已使用安全空白状态启动。";
          try { window.sessionStorage.setItem(recoveryNoticeKey, notice); } catch { /* Keep the in-memory notice. */ }
          setRecoveryNotice(notice);
        }
      }
      applyState(next);
      setSaveStatus("error");
    } finally {
      pastRef.current = [];
      futureRef.current = [];
      setHistoryState({ canUndo: false, canRedo: false });
      setHydrated(true);
    }
  }, [applyState, recoveryNoticeKey, storageKey, version]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      try {
        const payload: StoredEnvelope<T> = { version, updatedAt: new Date().toISOString(), data: stateRef.current };
        window.localStorage.setItem(storageKey, JSON.stringify(payload));
        setSaveStatus("saved");
      } catch {
        setSaveStatus("error");
      }
    }, saveDelay);
    return () => window.clearTimeout(timer);
  }, [hydrated, saveDelay, state, storageKey, version]);

  useEffect(() => {
    if (!hydrated) return;
    const flushBeforeLeaving = () => {
      try {
        const payload: StoredEnvelope<T> = { version, updatedAt: new Date().toISOString(), data: stateRef.current };
        window.localStorage.setItem(storageKey, JSON.stringify(payload));
      } catch {
        // The current tab keeps its state even if persistent storage is unavailable.
      }
    };
    window.addEventListener("pagehide", flushBeforeLeaving);
    return () => window.removeEventListener("pagehide", flushBeforeLeaving);
  }, [hydrated, storageKey, version]);

  useEffect(() => {
    if (!hydrated) return;
    const applyExternalUpdate = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage || event.key !== storageKey || !event.newValue) return;
      try {
        const stored = JSON.parse(event.newValue) as StoredEnvelope<unknown>;
        if (stored?.version !== version || !validateRef.current(stored.data)) return;
        const migrated = migrateRef.current(stored.data);
        stateRef.current = migrated;
        setState(migrated);
        pastRef.current = [];
        futureRef.current = [];
        setHistoryState({ canUndo: false, canRedo: false });
        setSaveStatus("saved");
      } catch {
        // Ignore a malformed update from another tab and preserve current data.
      }
    };
    window.addEventListener("storage", applyExternalUpdate);
    return () => window.removeEventListener("storage", applyExternalUpdate);
  }, [hydrated, storageKey, version]);

  const commit = useCallback((label: string, updater: (current: T) => T) => {
    const current = stateRef.current;
    const next = updater(current);
    if (Object.is(current, next)) return false;
    pastRef.current = [...pastRef.current.slice(-(historyLimit - 1)), { label, snapshot: current }];
    futureRef.current = [];
    applyState(next);
    setHistoryState({ canUndo: true, canRedo: false });
    return true;
  }, [applyState, historyLimit]);

  const updatePersisted = useCallback((updater: (current: T) => T) => {
    const current = stateRef.current;
    const next = updater(current);
    if (Object.is(current, next)) return false;
    applyState(next);
    return true;
  }, [applyState]);

  const undo = useCallback(() => {
    const previous = pastRef.current.at(-1);
    if (!previous) return null;
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [{ label: previous.label, snapshot: stateRef.current }, ...futureRef.current];
    applyState(previous.snapshot);
    setHistoryState({ canUndo: pastRef.current.length > 0, canRedo: true });
    return previous.label;
  }, [applyState]);

  const redo = useCallback(() => {
    const next = futureRef.current[0];
    if (!next) return null;
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current.slice(-(historyLimit - 1)), { label: next.label, snapshot: stateRef.current }];
    applyState(next.snapshot);
    setHistoryState({ canUndo: true, canRedo: futureRef.current.length > 0 });
    return next.label;
  }, [applyState, historyLimit]);

  return {
    state,
    hydrated,
    saveStatus,
    recoveryNotice,
    commit,
    updatePersisted,
    undo,
    redo,
    canUndo: historyState.canUndo,
    canRedo: historyState.canRedo,
  };
}
