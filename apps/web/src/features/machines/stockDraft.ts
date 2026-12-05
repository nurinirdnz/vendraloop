import type { SlotRow, SlotStockChange } from "../../lib/supabase";

/** Unsaved counts for one slot, plus the saved values they were typed against. */
interface StoredSlotDraft {
  slotId: string;
  stock: number;
  emptyEarlier: boolean;
  savedStock: number;
  savedEmptyEarlier: boolean;
}

/** What the stock grid is editing for one slot. */
export interface SlotDraftValues {
  stock: number;
  emptyEarlier: boolean;
}

const KEY_PREFIX = "vendraloop:stock-draft:";

function storageKey(machineId: string): string {
  return `${KEY_PREFIX}${machineId}`;
}

/**
 * Turns the grid's unsaved changes into a string to keep on the phone, or ""
 * when nothing is unsaved. Each entry remembers the saved values it was typed
 * against, so `loadStockDraft` can drop it if the slot was saved elsewhere since.
 */
export function serializeStockDraft(changes: SlotStockChange[]): string {
  if (changes.length === 0) return "";
  const entries: StoredSlotDraft[] = changes.map((change) => ({
    slotId: change.slot.id,
    stock: change.newStock,
    emptyEarlier: change.emptyEarlier,
    savedStock: change.slot.current_stock,
    savedEmptyEarlier: change.slot.empty_earlier_flag,
  }));
  return JSON.stringify(entries);
}

/**
 * Keeps (or, with "", removes) a machine's unsaved counts in `localStorage`,
 * so they survive a tab switch, page refresh or phone lock. Storage errors
 * (private mode, full storage) are ignored: the grid still works, just without
 * keeping the draft.
 */
export function writeStockDraft(machineId: string, serialized: string): void {
  try {
    if (serialized) {
      window.localStorage.setItem(storageKey(machineId), serialized);
    } else {
      window.localStorage.removeItem(storageKey(machineId));
    }
  } catch {
    // Storage is not available; nothing else to do.
  }
}

/**
 * Removes every machine's unsaved counts from this phone. Called on sign-out so
 * the next person on a shared phone does not see the last owner's counts.
 * Other app data in `localStorage` is left alone. Storage errors are ignored.
 */
export function clearAllStockDrafts(): void {
  try {
    const keys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(KEY_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Storage is not available; nothing else to do.
  }
}

function isStoredSlotDraft(value: unknown): value is StoredSlotDraft {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.slotId === "string" &&
    typeof entry.stock === "number" &&
    typeof entry.emptyEarlier === "boolean" &&
    typeof entry.savedStock === "number" &&
    typeof entry.savedEmptyEarlier === "boolean"
  );
}

/**
 * Reads back a machine's unsaved counts for the slots it has now. An entry is
 * used only when that slot's saved stock and "ran empty" flag are still the
 * values it was typed against (otherwise someone saved newer numbers). Stock is
 * kept between 0 and the slot's capacity. Returns null when nothing usable is kept.
 */
export function loadStockDraft(
  machineId: string,
  slots: SlotRow[],
): Record<string, SlotDraftValues> | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(storageKey(machineId));
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;

  const bySlotId = new Map(slots.map((slot) => [slot.id, slot]));
  const restored: Record<string, SlotDraftValues> = {};
  for (const entry of parsed) {
    if (!isStoredSlotDraft(entry)) continue;
    const slot = bySlotId.get(entry.slotId);
    if (
      !slot ||
      slot.current_stock !== entry.savedStock ||
      slot.empty_earlier_flag !== entry.savedEmptyEarlier
    ) {
      continue;
    }
    const stock = Math.min(Math.max(0, Math.round(entry.stock)), slot.capacity);
    if (stock === slot.current_stock && entry.emptyEarlier === slot.empty_earlier_flag) continue;
    restored[slot.id] = { stock, emptyEarlier: entry.emptyEarlier };
  }
  return Object.keys(restored).length > 0 ? restored : null;
}
