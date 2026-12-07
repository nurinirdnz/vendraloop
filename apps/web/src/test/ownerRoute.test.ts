import { describe, expect, it } from "vitest";
import { buildOwnerRoute, straightLineKm, type OpenProblem, type PlannedRestock } from "../features/fleet/ownerRoute";
import type { MachineWithSlots, SlotRow } from "../lib/supabase";
import type { SlotDecision } from "../types/api";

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

/** The restock plan's amount for one slot (only the fields the route reads matter). */
function decision(code: string, qty: number): SlotDecision {
  return {
    sku_code: `SKU-${code}`, product_name: `Item ${code}`, category: "chilled_beverage", current_stock: 0, capacity: 10,
    pred_daily_p50: 1, pred_daily_p80: 1, pred_daily_p90: 1, target_service_alpha: 0.8, target_horizon_demand: qty,
    stockout_probability: 0, expected_stockout_regret_rm: 0, recommended_restock_qty: qty, days_to_stockout: 1,
    censoring_adjusted: false,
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

  it("brings the restock plan's amounts, the same numbers as Home and the Restock list", () => {
    const plans: PlannedRestock = new Map([
      // Low slot A1: plan says 4 (not 8 to fill it). Healthy slot A2: plan still says 2. A3: plan says 0.
      ["planned", [decision("A1", 4), decision("A2", 2.4), decision("A3", 0)]],
      // The plan asks for more than fits (stock 7 of 10): capped at 3.
      ["capped", [decision("A1", 9)]],
      // Low slot, but the plan says nothing is needed yet and there is no problem: not on the route.
      ["not-yet", [decision("A1", 0)]],
    ]);
    const route = buildOwnerRoute(
      [
        machine("planned", 3.0, 101.5, [slot("A1", 2), slot("A2", 8), slot("A3", 1)]),
        machine("capped", 3.01, 101.5, [slot("A1", 7)]),
        machine("not-yet", 3.02, 101.5, [slot("A1", 3)]),
      ],
      [],
      plans,
    );
    expect(route.stops.map((stop) => stop.machineId)).toEqual(["planned", "capped"]);
    const planned = route.stops.find((stop) => stop.machineId === "planned");
    expect(planned?.refill).toEqual([
      { productName: "Item A1", selectionCode: "A1", items: 4 },
      { productName: "Item A2", selectionCode: "A2", items: 2 },
    ]);
    expect(planned?.fillToFull).toBe(false);
    expect(route.stops.find((stop) => stop.machineId === "capped")?.refill[0].items).toBe(3);
  });

  it("fills Low/Empty slots to full, and says so, only for a machine whose plan did not load", () => {
    const route = buildOwnerRoute(
      [
        machine("with-plan", 3.0, 101.5, [slot("A1", 0)]),
        machine("no-plan", 3.01, 101.5, [slot("A1", 0), slot("A2", 9)]),
      ],
      [],
      new Map([["with-plan", [decision("A1", 6)]]]),
    );
    const withPlan = route.stops.find((stop) => stop.machineId === "with-plan");
    const noPlan = route.stops.find((stop) => stop.machineId === "no-plan");
    expect(withPlan).toMatchObject({ fillToFull: false, refill: [{ selectionCode: "A1", items: 6 }] });
    expect(noPlan).toMatchObject({ fillToFull: true, refill: [{ selectionCode: "A1", items: 10 }] });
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
