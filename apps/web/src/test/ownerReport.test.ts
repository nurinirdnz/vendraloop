import { describe, expect, it, vi } from "vitest";
import { buildOwnerInsights, dayKey, loadOwnerInsights, type SaleRecord } from "../features/insights/ownerReport";
import * as ownerRoute from "../features/fleet/ownerRoute";
import * as supabase from "../lib/supabase";
import type { MachineWithSlots, SlotRow } from "../lib/supabase";

/** Fixed "now": 6 Dec 2026, 12:00 Malaysia time. */
const NOW = new Date("2026-12-06T04:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function slot(id: string, machineId: string, productName: string, stock = 5, extra: Partial<SlotRow> = {}): SlotRow {
  return {
    id, machine_id: machineId, selection_code: id, sku_code: id, product_name: productName,
    category: "chilled_beverage", capacity: 10, current_stock: stock, wholesale_cost_rm: 1, retail_price_rm: 3,
    empty_earlier_flag: false, ...extra,
  };
}

function machine(id: string, slots: SlotRow[], status = "active"): MachineWithSlots {
  return {
    id, machine_code: id.toUpperCase(), name: `Machine ${id}`, location_name: "", district: "",
    status, created_at: "2026-11-01T00:00:00Z", stock_checked_at: "2026-12-06T00:00:00Z", slots,
  };
}

/** One sale `daysAgo` days before NOW. */
function sale(machineId: string, slotId: string | null, units: number, revenue: number, daysAgo: number): SaleRecord {
  return {
    machine_id: machineId, slot_id: slotId, units_sold: units, revenue_rm: revenue,
    sold_at: new Date(NOW.getTime() - daysAgo * DAY_MS).toISOString(),
  };
}

describe("owner report", () => {
  it("returns only stock and repair findings if the sales query fails", async () => {
    const row = machine("m1", [slot("s1", "m1", "Water", 0)]);
    const listMachines = vi.spyOn(supabase, "listOwnerMachines").mockResolvedValue([row]);
    const listProblems = vi.spyOn(ownerRoute, "listOpenProblems").mockResolvedValue([
      { machineId: "m1", kind: "issue", issueType: "coil_jam", urgent: true },
    ]);
    const client = vi.spyOn(supabase, "getSupabaseClient").mockImplementation(() => {
      throw new Error("Sales connection unavailable");
    });

    try {
      const result = await loadOwnerInsights(new AbortController().signal);
      expect(result).toEqual({
        status: "salesUnavailable",
        report: {
          soldOutNow: { items: 1, machines: 1 },
          ranOutEarly: 0,
          needsRepair: [expect.objectContaining({ machineId: "m1", urgent: true })],
        },
      });
    } finally {
      listMachines.mockRestore();
      listProblems.mockRestore();
      client.mockRestore();
    }
  });

  it("compares this week with last week and works out profit from buy prices", () => {
    const machines = [machine("m1", [slot("s1", "m1", "Iced coffee")])];
    const report = buildOwnerInsights(machines, [
      sale("m1", "s1", 4, 12, 1),
      sale("m1", "s1", 2, 6, 3),
      sale("m1", "s1", 5, 15, 9),
      // Saved before last week began, so last week is a full week of history.
      sale("m1", "s1", 1, 3, 16),
    ], [], NOW);

    expect(report.hasSales).toBe(true);
    expect(report.days).toHaveLength(14);
    expect(report.days.at(-1)?.date).toBe(dayKey(NOW));
    expect(report.thisWeek).toEqual({ revenueRm: 18, items: 6 });
    expect(report.lastWeek).toEqual({ revenueRm: 15, items: 5 });
    expect(report.changeVsLastWeek).toBeCloseTo(0.2);
    // RM 18 sales minus 6 items x RM 1 buy price.
    expect(report.thisWeekProfitRm).toBe(12);
    expect(report.dailyAverageRm).toBe(11);
  });

  it("compares full days only: today stays out of both weeks, and last week reaches 14 days back", () => {
    const machines = [machine("m1", [slot("s1", "m1", "Iced coffee")])];
    const report = buildOwnerInsights(machines, [
      // Today is not over: in the daily chart, not in this week's total.
      sale("m1", "s1", 1, 3, 0),
      // Yesterday and 7 days ago: the newest and oldest days of this week.
      sale("m1", "s1", 2, 6, 1),
      sale("m1", "s1", 2, 6, 7),
      // 8 and 14 days ago: the newest and oldest days of last week.
      sale("m1", "s1", 3, 9, 8),
      sale("m1", "s1", 1, 3, 14),
      // History reaches back before last week, so the two weeks can be compared.
      sale("m1", "s1", 1, 3, 15),
    ], [], NOW);

    expect(report.thisWeek).toEqual({ revenueRm: 12, items: 4 });
    expect(report.lastWeek).toEqual({ revenueRm: 12, items: 4 });
    expect(report.changeVsLastWeek).toBe(0);
    // Profit follows this week: RM 12 minus 4 items x RM 1.
    expect(report.thisWeekProfitRm).toBe(8);
    // Today's sale still shows in the 14-day chart.
    expect(report.days.at(-1)).toMatchObject({ date: dayKey(NOW), items: 1, revenueRm: 3 });
    // The day 14 days back is before the chart, so it is not in the chart or the 14-day lists.
    expect(report.days.reduce((total, day) => total + day.items, 0)).toBe(8);
    expect(report.bestSellers[0]).toMatchObject({ productName: "Iced coffee", items: 8 });
    expect(report.byMachine[0]).toMatchObject({ machineId: "m1", items: 8 });
  });

  it("does not compare when the sales history starts part-way through last week", () => {
    const machines = [machine("m1", [slot("s1", "m1", "Iced coffee")])];
    // The first sale ever saved was 10 days ago: last week has only 4 days of history.
    const report = buildOwnerInsights(machines, [
      sale("m1", "s1", 2, 6, 1),
      sale("m1", "s1", 1, 3, 10),
    ], [], NOW);
    expect(report.lastWeek).toEqual({ revenueRm: 3, items: 1 });
    expect(report.changeVsLastWeek).toBeNull();
    expect(report.thisWeek).toEqual({ revenueRm: 6, items: 2 });
  });

  it("shows no change and no profit when the numbers are missing, never zero", () => {
    const machines = [machine("m1", [slot("s1", "m1", "Iced coffee")])];
    const report = buildOwnerInsights(machines, [
      sale("m1", "s1", 2, 6, 1),
      // The item for this sale was removed, so its buy price is unknown.
      sale("m1", "gone", 1, 3, 2),
    ], [], NOW);

    expect(report.changeVsLastWeek).toBeNull();
    expect(report.thisWeekProfitRm).toBeNull();
  });

  it("reports no sales for an owner with nothing saved", () => {
    const report = buildOwnerInsights([machine("m1", [slot("s1", "m1", "Water", 0)])], [], [], NOW);
    expect(report.hasSales).toBe(false);
    expect(report.thisWeekProfitRm).toBeNull();
    expect(report.dailyAverageRm).toBe(0);
    expect(report.soldOutNow).toEqual({ items: 1, machines: 1 });
  });

  it("leaves out sales older than 14 days", () => {
    const machines = [machine("m1", [slot("s1", "m1", "Water")])];
    const report = buildOwnerInsights(machines, [sale("m1", "s1", 9, 27, 20)], [], NOW);
    expect(report.hasSales).toBe(false);
  });

  it("ranks best sellers across machines and only calls items slow after a full week of history", () => {
    const products = ["Water", "Iced coffee", "Chips", "Chocolate"];
    const settled = machine("m1", products.map((name, i) => slot(`a${i}`, "m1", name)));
    const brandNew = machine("m2", [slot("b0", "m2", "New snack")]);
    const sales = [
      sale("m1", "a0", 10, 20, 10),
      sale("m1", "a1", 6, 18, 2),
      sale("m1", "a2", 1, 2, 2),
      // m2 only started selling 2 days ago, so "New snack" is not called slow.
      sale("m2", "b0", 1, 3, 1),
    ];
    const report = buildOwnerInsights([settled, brandNew], sales, [], NOW);

    expect(report.bestSellers.map((product) => product.productName)).toEqual(["Water", "Iced coffee", "Chips", "New snack"]);
    // Chips and Iced coffee are already best sellers, so only Chocolate is slow.
    expect(report.slowSellers?.map((product) => product.productName)).toEqual(["Chocolate"]);
    expect(report.slowSellers?.[0].items).toBe(0);
    expect(report.byMachine.map((row) => row.machineId)).toEqual(["m1", "m2"]);
  });

  it("hides slow sellers when every product is already a best seller", () => {
    const names = ["Water", "Chips", "Tea", "Juice"];
    const machines = [machine("m1", names.map((name, i) => slot(`s${i}`, "m1", name)))];
    const sales = names.map((_, i) => sale("m1", `s${i}`, i + 1, 3, 10));
    expect(buildOwnerInsights(machines, sales, [], NOW).slowSellers).toBeNull();
  });

  it("does not list slow sellers with too few products to compare", () => {
    const machines = [machine("m1", [slot("s1", "m1", "Water"), slot("s2", "m1", "Chips")])];
    const report = buildOwnerInsights(machines, [sale("m1", "s1", 3, 6, 10)], [], NOW);
    expect(report.slowSellers).toBeNull();
  });

  it("counts sold-out items, items that ran out early and repairs, skipping archived machines", () => {
    const machines = [
      machine("m1", [slot("s1", "m1", "Water", 0), slot("s2", "m1", "Chips", 4, { empty_earlier_flag: true })]),
      machine("m2", [slot("s3", "m2", "Tea", 0)]),
      machine("m3", [slot("s4", "m3", "Juice", 0)], "archived"),
    ];
    const report = buildOwnerInsights(machines, [], [
      { machineId: "m2", kind: "report", urgent: false },
      { machineId: "m1", kind: "issue", urgent: true },
      { machineId: "m3", kind: "issue", urgent: true },
    ], NOW);

    expect(report.soldOutNow).toEqual({ items: 2, machines: 2 });
    expect(report.ranOutEarly).toBe(1);
    expect(report.needsRepair.map((row) => [row.machineId, row.urgent])).toEqual([["m1", true], ["m2", false]]);
  });
});
