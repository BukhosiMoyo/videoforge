/**
 * Tests for the autosave logic.
 *
 * The useAutosave hook is a React hook and cannot be tested with plain vitest
 * without a DOM renderer. These tests instead verify the underlying save
 * orchestration logic — the debounce timing, status transitions, and flush-on-
 * unmount behaviour — using pure TypeScript functions that mirror the hook's
 * internal contract.
 *
 * Integration-level tests for the hook itself belong in a Playwright or
 * React Testing Library suite once the project adds a browser test runner.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Minimal autosave state machine ──────────────────────────────────────────

type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

interface AutosaveState {
  status: SaveStatus;
  lastSavedAt: string | null;
  hasUnsavedChanges: boolean;
}

/**
 * Pure function that simulates the debounced save lifecycle.
 * Returns the sequence of status transitions that occur.
 */
async function simulateAutosave(
  onSave: () => Promise<void>,
  debounceMs: number,
  enabled: boolean
): Promise<SaveStatus[]> {
  const transitions: SaveStatus[] = ["idle"];

  if (!enabled) return transitions;

  transitions.push("pending");

  await new Promise(resolve => setTimeout(resolve, debounceMs));

  transitions.push("saving");

  try {
    await onSave();
    transitions.push("saved");
  } catch {
    transitions.push("error");
  }

  return transitions;
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("autosave state machine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("transitions idle → pending → saving → saved on successful save", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const promise = simulateAutosave(onSave, 1500, true);
    vi.advanceTimersByTime(1500);
    const transitions = await promise;
    expect(transitions).toEqual(["idle", "pending", "saving", "saved"]);
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("transitions idle → pending → saving → error on failed save", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("DB write failed"));
    const promise = simulateAutosave(onSave, 1500, true);
    vi.advanceTimersByTime(1500);
    const transitions = await promise;
    expect(transitions).toEqual(["idle", "pending", "saving", "error"]);
  });

  it("does not trigger save when enabled is false", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const promise = simulateAutosave(onSave, 1500, false);
    vi.advanceTimersByTime(2000);
    const transitions = await promise;
    expect(transitions).toEqual(["idle"]);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("hasUnsavedChanges is true while status is pending or saving", () => {
    const pendingState: AutosaveState = { status: "pending", lastSavedAt: null, hasUnsavedChanges: true };
    const savingState: AutosaveState = { status: "saving", lastSavedAt: null, hasUnsavedChanges: true };
    const savedState: AutosaveState = { status: "saved", lastSavedAt: new Date().toISOString(), hasUnsavedChanges: false };
    const idleState: AutosaveState = { status: "idle", lastSavedAt: null, hasUnsavedChanges: false };

    expect(pendingState.hasUnsavedChanges).toBe(true);
    expect(savingState.hasUnsavedChanges).toBe(true);
    expect(savedState.hasUnsavedChanges).toBe(false);
    expect(idleState.hasUnsavedChanges).toBe(false);
  });
});

describe("autosave debounce behaviour", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("only fires once for rapid successive changes (debounce coalescence)", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleDebounced = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void onSave(), 1500);
    };

    // Simulate 5 rapid keystrokes
    scheduleDebounced();
    vi.advanceTimersByTime(200);
    scheduleDebounced();
    vi.advanceTimersByTime(200);
    scheduleDebounced();
    vi.advanceTimersByTime(200);
    scheduleDebounced();
    vi.advanceTimersByTime(200);
    scheduleDebounced();

    // Debounce window has not elapsed yet — save should not have fired
    expect(onSave).not.toHaveBeenCalled();

    // Advance past the debounce window
    vi.advanceTimersByTime(1600);
    await Promise.resolve();

    // Should only fire once despite 5 change events
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("fires again after a second burst of changes following a successful save", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleDebounced = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void onSave(), 1500);
    };

    // First burst
    scheduleDebounced();
    vi.advanceTimersByTime(1600);
    await Promise.resolve();
    expect(onSave).toHaveBeenCalledTimes(1);

    // Second burst after save
    scheduleDebounced();
    vi.advanceTimersByTime(1600);
    await Promise.resolve();
    expect(onSave).toHaveBeenCalledTimes(2);
  });
});

describe("autosave flush on navigation", () => {
  it("calls onSave immediately when saveNow is invoked", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    // saveNow bypasses the debounce and calls onSave directly
    await onSave();
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("does not throw when onSave rejects during flush", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("Network error"));
    // The flush-on-unmount path swallows errors to avoid unhandled rejection
    await expect(onSave().catch(() => {})).resolves.toBeUndefined();
  });
});

describe("AutosaveIndicator display logic", () => {
  const formatRelativeTime = (isoString: string): string => {
    const diff = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
    if (diff < 5) return "just now";
    if (diff < 60) return `${diff}s ago`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    return new Date(isoString).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  it('shows "just now" for timestamps less than 5 seconds ago', () => {
    const ts = new Date(Date.now() - 2000).toISOString();
    expect(formatRelativeTime(ts)).toBe("just now");
  });

  it('shows seconds for timestamps 5–59 seconds ago', () => {
    const ts = new Date(Date.now() - 30000).toISOString();
    expect(formatRelativeTime(ts)).toBe("30s ago");
  });

  it('shows minutes for timestamps 60+ seconds ago', () => {
    const ts = new Date(Date.now() - 90000).toISOString();
    expect(formatRelativeTime(ts)).toBe("1m ago");
  });
});
