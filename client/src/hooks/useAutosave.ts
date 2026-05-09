import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

interface UseAutosaveOptions<T> {
  /** The data to watch for changes. Must be a stable value — wrap in useMemo if needed. */
  data: T;
  /** Async function that persists the data. Should throw on failure. */
  onSave: (data: T) => Promise<void>;
  /**
   * Milliseconds to wait after the last change before triggering a save.
   * Defaults to 1500ms — long enough to avoid saving on every keystroke,
   * short enough that progress is never more than ~1.5s behind.
   */
  debounceMs?: number;
  /**
   * Whether autosave is currently enabled. Set to false while AI generation
   * or bulk operations are in progress to avoid mid-flight saves.
   */
  enabled?: boolean;
}

interface UseAutosaveReturn {
  status: SaveStatus;
  /** Trigger an immediate save, bypassing the debounce. */
  saveNow: () => Promise<void>;
  /** True if there are unsaved changes (status is "pending" or "saving"). */
  hasUnsavedChanges: boolean;
  /** ISO string of the last successful save, or null if never saved. */
  lastSavedAt: string | null;
}

/**
 * Debounced autosave hook.
 *
 * Watches `data` for reference changes and schedules a save after `debounceMs`.
 * Provides `status` for UI feedback and `saveNow` for manual triggers.
 *
 * Status transitions:
 *   idle → pending (data changed) → saving (debounce fired) → saved | error
 *   saved → pending (data changed again after save)
 */
export function useAutosave<T>({
  data,
  onSave,
  debounceMs = 1500,
  enabled = true,
}: UseAutosaveOptions<T>): UseAutosaveReturn {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // Track whether this is the first render so we don't autosave on mount
  const isFirstRender = useRef(true);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Keep a stable ref to the latest data so saveNow always uses current values
  const dataRef = useRef<T>(data);
  const onSaveRef = useRef(onSave);

  // Keep refs in sync without causing re-renders
  useEffect(() => { dataRef.current = data; }, [data]);
  useEffect(() => { onSaveRef.current = onSave; }, [onSave]);

  const executeSave = useCallback(async () => {
    setStatus("saving");
    try {
      await onSaveRef.current(dataRef.current);
      setStatus("saved");
      setLastSavedAt(new Date().toISOString());
    } catch {
      setStatus("error");
    }
  }, []);

  // Watch data for changes and schedule debounced save
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (!enabled) return;

    setStatus("pending");

    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(executeSave, debounceMs);

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [data, enabled, debounceMs, executeSave]);

  // Use a ref to track pending status so the unmount closure always sees current value
  const statusRef = useRef<SaveStatus>("idle");
  useEffect(() => { statusRef.current = status; }, [status]);

  // Flush pending save on unmount so no changes are lost when navigating away
  useEffect(() => {
    return () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
        // Fire immediately if there was a pending save — use ref to avoid stale closure
        if (statusRef.current === "pending") {
          void onSaveRef.current(dataRef.current).catch(() => {});
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveNow = useCallback(async () => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    await executeSave();
  }, [executeSave]);

  return {
    status,
    saveNow,
    hasUnsavedChanges: status === "pending" || status === "saving",
    lastSavedAt,
  };
}
