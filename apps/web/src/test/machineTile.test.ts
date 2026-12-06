import { describe, expect, it } from "vitest";
import { ICON_CELLS, countStock, sortForGrid, tileCells, type StockCounts } from "../features/machines/machineTile";
import type { MachineWithSlots, SlotRow } from "../lib/supabase";

function counts(empty: number, low: number, healthy: number): StockCounts {
  return { empty, low, healthy, total: empty + low + healthy };
}

/** How many boxes of each colour the picture has. */
function tally(cells: ReturnType<typeof tileCells>): Record<string, number> {
  return cells.reduce<Record<string, number>>((sum, cell) => {
    const key = cell ?? "none";
    sum[key] = (sum[key] ?? 0) + 1;
    return sum;
  }, {});
}

function slot(id: string, stock: number): SlotRow {
  return {
    id, machine_id: "m", selection_code: id, sku_code: id, product_name: id, category: "coffee_tea",
    capacity: 10, current_stock: stock, wholesale_cost_rm: 1, retail_price_rm: 3, empty_earlier_flag: false,
  };
}

function machine(id: string, stocks: number[]): MachineWithSlots {
  return {
    id, machine_code: id, name: id, location_name: "", district: "", status: "active",
    created_at: "2026-12-01T00:00:00Z", stock_checked_at: "2026-12-06T00:00:00Z",
    slots: stocks.map((stock, index) => slot(`${id}-${index}`, stock)),
  };
}

describe("tile picture", () => {
  it("always has 9 boxes, whether the machine has 1, 7 or 50 items", () => {
    for (const total of [1, 7, 50]) {
      expect(tileCells(counts(0, 0, total))).toHaveLength(ICON_CELLS);
    }
  });

  it("fills worst first: red, then amber, then green", () => {
    const cells = tileCells(counts(3, 3, 3));
    expect(cells).toEqual(["empty", "empty", "empty", "low", "low", "low", "healthy", "healthy", "healthy"]);
  });

  it("shows the share of each colour for a large machine", () => {
    // 50 items: 5 empty (0.9 box), 10 low (1.8 boxes), 35 fine (6.3 boxes).
    expect(tally(tileCells(counts(5, 10, 35)))).toEqual({ empty: 1, low: 2, healthy: 6 });
  });

  it("never rounds a problem away: 1 empty item out of 50 still shows red", () => {
    expect(tally(tileCells(counts(1, 0, 49)))).toEqual({ empty: 1, healthy: 8 });
    expect(tally(tileCells(counts(1, 1, 48)))).toEqual({ empty: 1, low: 1, healthy: 7 });
  });

  it("keeps one green box when almost everything is empty, so fine items are not hidden", () => {
    expect(tally(tileCells(counts(49, 0, 1)))).toEqual({ empty: 8, healthy: 1 });
  });

  it("is all green for a small machine with stock OK, with no grey boxes", () => {
    expect(tally(tileCells(counts(0, 0, 4)))).toEqual({ healthy: 9 });
  });

  it("is all grey for a machine with no items", () => {
    expect(tally(tileCells(counts(0, 0, 0)))).toEqual({ none: 9 });
  });

  it("counts a machine's items with the stock grid's rule", () => {
    // Capacity 10: 0 is empty, 3 is low (30% or less), 4 and up is fine.
    expect(countStock(machine("m", [0, 3, 4, 10]))).toEqual({ empty: 1, low: 1, healthy: 2, total: 4 });
  });
});

describe("grid order", () => {
  it("puts machines with empty items first, then low, then fine, then no items, keeping saved order within a group", () => {
    const machines = [
      machine("fine-a", [8]),
      machine("no-items", []),
      machine("low", [2, 8]),
      machine("one-empty", [0, 8]),
      machine("fine-b", [9]),
      machine("two-empty", [0, 0]),
    ];
    expect(sortForGrid(machines).map((row) => row.id)).toEqual([
      "two-empty", "one-empty", "low", "fine-a", "fine-b", "no-items",
    ]);
    // The saved list itself is not reordered.
    expect(machines[0].id).toBe("fine-a");
  });
});
