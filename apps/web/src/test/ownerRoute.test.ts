import { describe, expect, it } from "vitest";
import { buildOwnerRoute, straightLineKm, type OpenProblem } from "../features/fleet/ownerRoute";
import type { MachineWithSlots, SlotRow } from "../lib/supabase";

function slot(code: string, stock: number, capacity = 10): SlotRow {
  return {
    id: `slot-${code}`, machine_id: "x", selection_code: code, sku_code: `SKU-${code}`, product_name: `Item ${code}`,
    category: "chilled_beverage", capacity, current_stock: stock, wholesale_cost_rm: 1, retail_price_rm: 2, empty_earlier_flag: false,
  };
}

function machine(id: string, lat: number | null, lng: number | null, slots: SlotRow[], status = "active"): MachineWithSlots {
  return {
    id, machine_code: id.toUpperCase(), name: id, location_name: "Shah Alam", district: "Shah Alam", status,
    created_at: "2026-12-01T00:00:00Z", stock_checked_at: "2026-12-01T00:00:00Z", lat, lng, slots,
  };
}

const problem = (machineId: string, urgent: boolean): OpenProblem => ({ machineId, kind: "issue", issueType: "cooling", urgent });

describe("buildOwnerRoute", () => {
  it("visits only machines with Low/Empty slots or open problems, and lists what to bring", () => {
    const route = buildOwnerRoute(
      [
        machine("full", 3.0, 101.5, [slot("A1", 4)]),
        machine("low", 3.01, 101.5, [slot("A1", 3), slot("A2", 9)]),
        machine("boundary", 3.02, 101.5, [slot("A1", 3, 10)]),
      ],
      [],
    );
    expect(route.stops.map((stop) => stop.machineId)).toEqual(["boundary", "low"]);
    // 3 of 10 is exactly 30%: Low, like the Machines page. 4 of 10 is Healthy.
    expect(route.stops.find((stop) => stop.machineId === "low")?.refill).toEqual([
      { productName: "Item A1", selectionCode: "A1", items: 7 },
    ]);
  });

  it("starts at the most urgent machine, then always goes to the nearest one", () => {
    const route = buildOwnerRoute(
      [
        machine("near-low", 3.0, 101.50, [slot("A1", 2)]),
        machine("far-low", 3.0, 101.60, [slot("A1", 2)]),
        machine("mid-empty", 3.0, 101.55, [slot("A1", 0)]),
        machine("urgent", 3.0, 101.49, [slot("A1", 9)]),
      ],
      [problem("urgent", true)],
    );
    expect(route.stops.map((stop) => stop.machineId)).toEqual(["urgent", "near-low", "mid-empty", "far-low"]);
    expect(route.stops[0].legKm).toBe(0);
    expect(route.stops.map((stop) => stop.sequence)).toEqual([1, 2, 3, 4]);
    const sum = route.stops.reduce((total, stop) => total + stop.legKm, 0);
    expect(route.totalKm).toBeCloseTo(sum);
  });

  it("counts machines that need a visit but have no pin, and skips archived machines", () => {
    const route = buildOwnerRoute(
      [
        machine("no-pin", null, null, [slot("A1", 0)]),
        machine("archived", 3.0, 101.5, [slot("A1", 0)], "archived"),
        machine("pinned", 3.0, 101.5, [slot("A1", 9)]),
      ],
      [problem("pinned", false)],
    );
    expect(route.unpinnedNeedingVisit).toBe(1);
    expect(route.stops.map((stop) => stop.machineId)).toEqual(["pinned"]);
    expect(route.stops[0].refill).toEqual([]);
  });

  it("returns an empty route when nothing needs a visit", () => {
    expect(buildOwnerRoute([machine("full", 3.0, 101.5, [slot("A1", 10)])], [])).toEqual({
      stops: [], totalKm: 0, unpinnedNeedingVisit: 0,
    });
  });
});

describe("straightLineKm", () => {
  it("is 0 for the same point and about 111 km per degree of latitude", () => {
    expect(straightLineKm({ lat: 3, lng: 101 }, { lat: 3, lng: 101 })).toBe(0);
    expect(straightLineKm({ lat: 3, lng: 101 }, { lat: 4, lng: 101 })).toBeCloseTo(111.2, 0);
  });
});
