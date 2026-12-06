import type { MachineWithSlots } from "../../lib/supabase";
import { getSlotStatus, type SlotStatus } from "./slotStatus";

/** Boxes in every tile's little machine picture (3 rows of 3), whatever the number of items. */
export const ICON_CELLS = 9;

/** How many of a machine's items are empty, low and fine. */
export interface StockCounts {
  empty: number;
  low: number;
  healthy: number;
  total: number;
}

/** Counts a machine's items by stock status (same rule as the stock grid). */
export function countStock(machine: MachineWithSlots): StockCounts {
  const counts: StockCounts = { empty: 0, low: 0, healthy: 0, total: machine.slots.length };
  for (const slot of machine.slots) {
    counts[getSlotStatus(slot.current_stock, slot.capacity)] += 1;
  }
  return counts;
}

/** Worst first: the picture fills red, then amber, then green. */
const CELL_ORDER: SlotStatus[] = ["empty", "low", "healthy"];

/**
 * Colours for the 9 boxes of the tile picture. The boxes show each status's
 * share of the machine's items, worst first, so the picture stays the same
 * size for 1 item or 50. Every status the machine has gets at least one box,
 * so 1 empty item out of 50 still shows red. Null boxes (no items) are grey.
 */
export function tileCells(counts: StockCounts): (SlotStatus | null)[] {
  if (counts.total === 0) return Array.from({ length: ICON_CELLS }, () => null);

  const present = CELL_ORDER.filter((status) => counts[status] > 0);
  const ideal = new Map(present.map((status) => [status, (counts[status] / counts.total) * ICON_CELLS]));
  const boxes = new Map(present.map((status) => [status, Math.max(1, Math.floor(ideal.get(status) ?? 0))]));
  const used = (): number => [...boxes.values()].reduce((sum, value) => sum + value, 0);

  // Too few boxes: give the next one to the status furthest below its share.
  while (used() < ICON_CELLS) {
    const next = present.reduce((best, status) =>
      (ideal.get(status) ?? 0) - (boxes.get(status) ?? 0) > (ideal.get(best) ?? 0) - (boxes.get(best) ?? 0) ? status : best,
    );
    boxes.set(next, (boxes.get(next) ?? 0) + 1);
  }
  // Too many (from the "at least one" rule): take from the status with the most, never below one.
  while (used() > ICON_CELLS) {
    const most = present.reduce((best, status) => ((boxes.get(status) ?? 0) > (boxes.get(best) ?? 0) ? status : best));
    boxes.set(most, (boxes.get(most) ?? 0) - 1);
  }

  return present.flatMap((status) => Array.from({ length: boxes.get(status) ?? 0 }, () => status));
}

/** Grid order: 0 = has empty items, 1 = has low items, 2 = stock OK, 3 = no items yet. */
function attentionRank(counts: StockCounts): number {
  if (counts.empty > 0) return 0;
  if (counts.low > 0) return 1;
  return counts.total > 0 ? 2 : 3;
}

/**
 * Machines in grid order: those with empty items first (most empty first),
 * then low stock, then fine, then machines with no items yet. Machines in the
 * same group keep their saved order. Returns a new array.
 */
export function sortForGrid(machines: MachineWithSlots[]): MachineWithSlots[] {
  return machines
    .map((machine, index) => ({ machine, index, counts: countStock(machine) }))
    .sort((a, b) =>
      attentionRank(a.counts) - attentionRank(b.counts)
      || b.counts.empty - a.counts.empty
      || b.counts.low - a.counts.low
      || a.index - b.index,
    )
    .map((row) => row.machine);
}
