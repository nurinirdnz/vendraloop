/**
 * Plain helpers for "Complete refill" (team feedback #9): what the owner found
 * in each slot, what they put in, what that costs, what was planned but not
 * put in, and which slots seem to hold fewer items than their saved capacity.
 */
import type { SlotDecision } from "../../types/api";
import type { SlotRow, SlotStockChange } from "../../lib/supabase";

/** What the owner enters for one slot. */
export interface RefillRow {
  /** Items found in the slot before refilling (units, 0 to capacity). */
  left: number;
  /** Items put in (units, 0 to capacity − left). */
  putIn: number;
  /** Owner says the slot is full after refilling (only asked when below capacity). */
  full: boolean;
}

export type RefillRows = Record<string, RefillRow>;

/** Starting values: what the app has saved now, nothing put in yet. */
export function initialRefillRows(slots: SlotRow[]): RefillRows {
  return Object.fromEntries(
    slots.map((slot) => [slot.id, { left: slot.current_stock, putIn: 0, full: false }]),
  );
}

/** The row for a slot, or its starting values if the slot was added after the form opened. */
export function rowFor(rows: RefillRows, slot: SlotRow): RefillRow {
  return rows[slot.id] ?? { left: slot.current_stock, putIn: 0, full: false };
}

/** Keeps a row inside the slot: 0 ≤ left ≤ capacity and 0 ≤ putIn ≤ capacity − left. */
export function clampRow(row: RefillRow, capacity: number): RefillRow {
  const left = Math.min(Math.max(0, row.left), capacity);
  const putIn = Math.min(Math.max(0, row.putIn), capacity - left);
  return { left, putIn, full: left + putIn < capacity ? row.full : false };
}

/**
 * Suggested items to put in per slot id, from the restock plan. Matched by
 * SKU; slots the plan does not mention are left out (shown as "not available",
 * never as 0).
 */
export function suggestionsBySlot(slots: SlotRow[], decisions: SlotDecision[]): Map<string, number> {
  const bySku = new Map(decisions.map((decision) => [decision.sku_code, decision.recommended_restock_qty]));
  const suggestions = new Map<string, number>();
  for (const slot of slots) {
    const qty = bySku.get(slot.sku_code);
    if (qty !== undefined) {
      suggestions.set(slot.id, Math.max(0, Math.round(qty)));
    }
  }
  return suggestions;
}

/** Pre-fills "Put in" with the suggestion (never more than fits) for slots the owner has not touched. */
export function applySuggestions(
  slots: SlotRow[],
  rows: RefillRows,
  suggestions: Map<string, number>,
  touched: Set<string>,
): RefillRows {
  const next: RefillRows = { ...rows };
  for (const slot of slots) {
    const suggested = suggestions.get(slot.id);
    if (suggested === undefined || touched.has(slot.id)) continue;
    next[slot.id] = clampRow({ ...rowFor(rows, slot), putIn: suggested }, slot.capacity);
  }
  return next;
}

/**
 * Stock changes to save: one per slot where the count differs from what is
 * saved or something was put in. Each carries `countedStock`, so one save
 * records both what sold since the last count and what was put in.
 */
export function buildRefillChanges(slots: SlotRow[], rows: RefillRows): SlotStockChange[] {
  return slots
    .map((slot) => ({ slot, row: clampRow(rowFor(rows, slot), slot.capacity) }))
    .filter(({ slot, row }) => row.left !== slot.current_stock || row.putIn > 0)
    .map(({ slot, row }) => ({
      slot,
      countedStock: row.left,
      newStock: row.left + row.putIn,
      emptyEarlier: slot.empty_earlier_flag,
    }));
}

/** Total items put in and their cost at the buy price (RM, rounded to sen). */
export function refillTotals(slots: SlotRow[], rows: RefillRows): { count: number; costRm: number } {
  let count = 0;
  let costSen = 0;
  for (const slot of slots) {
    const { putIn } = clampRow(rowFor(rows, slot), slot.capacity);
    count += putIn;
    costSen += Math.round(putIn * slot.wholesale_cost_rm * 100);
  }
  return { count, costRm: costSen / 100 };
}

/** One item planned but not (fully) put in. */
export interface Leftover {
  slot: SlotRow;
  /** Planned minus put in (units, > 0). */
  qty: number;
}

/** Items the plan suggested that were not all put in, e.g. 10 Milo planned, 6 put in → 4. */
export function findLeftovers(
  slots: SlotRow[],
  rows: RefillRows,
  suggestions: Map<string, number>,
): Leftover[] {
  return slots
    .map((slot) => ({
      slot,
      qty: (suggestions.get(slot.id) ?? 0) - clampRow(rowFor(rows, slot), slot.capacity).putIn,
    }))
    .filter((leftover) => leftover.qty > 0);
}

/** A slot that was full with fewer items than its saved capacity. */
export interface CapacityAsk {
  slot: SlotRow;
  /** Items in the slot when full (units, at least 1). */
  fit: number;
}

/**
 * Slots the owner marked "full now" with fewer items than the saved capacity,
 * so the app can ask (never change on its own) whether to lower the capacity.
 */
export function findCapacityAsks(slots: SlotRow[], rows: RefillRows): CapacityAsk[] {
  return slots
    .map((slot) => ({ slot, row: clampRow(rowFor(rows, slot), slot.capacity) }))
    .filter(({ row, slot }) => row.full && row.left + row.putIn >= 1 && row.left + row.putIn < slot.capacity)
    .map(({ slot, row }) => ({ slot, fit: row.left + row.putIn }));
}
