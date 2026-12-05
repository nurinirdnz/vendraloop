import { describe, expect, it } from "vitest";

import { planWithinBudget, riskBySku } from "../features/decision/budgetPlan";
import type { MachineWithSlots, SlotRow } from "../lib/supabase";
import type { MachinePlan, ShoppingItem, ShoppingList } from "../lib/shopping";
import type { MachineDecisionSignal, SlotDecision } from "../types/api";

function item(key: string, costRm: number, daysToEmpty = 2): ShoppingItem {
  return {
    key,
    productName: `Product ${key}`,
    category: "chilled_beverage",
    units: 10,
    packSize: 24,
    cartons: 1,
    costRm,
    profitRm: 10,
    daysToEmpty,
    machineNames: ["UiTM Library"],
  };
}

function list(items: ShoppingItem[]): ShoppingList {
  return {
    items,
    slowSellers: [],
    totalUnits: items.reduce((sum, entry) => sum + entry.units, 0),
    totalCartons: items.length,
    totalCostRm: items.reduce((sum, entry) => sum + entry.costRm, 0),
    totalProfitRm: 0,
  };
}

function keys(picks: { item: ShoppingItem }[]): string[] {
  return picks.map((pick) => pick.item.key);
}

describe("planWithinBudget (what to buy first)", () => {
  it("puts everything in buy now when the budget covers the whole list", () => {
    const plan = planWithinBudget(
      list([item("A", 30), item("B", 20)]),
      new Map([["A", 5], ["B", 8]]),
      100,
    );
    expect(keys(plan.buyNow)).toEqual(["B", "A"]);
    expect(plan.buyLater).toEqual([]);
    expect(plan.buyNowCostRm).toBe(50);
    expect(plan.leftoverRm).toBe(50);
    expect(plan.riskLeftRm).toBe(0);
  });

  it("buys the items that protect the most profit per ringgit first", () => {
    // A: RM 12 at risk for RM 60 (0.2 per RM). B: RM 10 for RM 20 (0.5 per RM).
    // C: RM 6 for RM 30 (0.2 per RM, runs out sooner than A).
    const plan = planWithinBudget(
      list([item("A", 60, 3), item("B", 20), item("C", 30, 1)]),
      new Map([["A", 12], ["B", 10], ["C", 6]]),
      55,
    );
    expect(keys(plan.buyNow)).toEqual(["B", "C"]);
    expect(keys(plan.buyLater)).toEqual(["A"]);
    expect(plan.buyNowCostRm).toBe(50);
    expect(plan.leftoverRm).toBe(5);
    expect(plan.riskLeftRm).toBe(12);
  });

  it("skips an item that is too expensive and still fits a cheaper one after it", () => {
    const plan = planWithinBudget(
      list([item("BIG", 80), item("SMALL", 15)]),
      new Map([["BIG", 40], ["SMALL", 3]]),
      50,
    );
    expect(keys(plan.buyNow)).toEqual(["SMALL"]);
    expect(keys(plan.buyLater)).toEqual(["BIG"]);
  });

  it("counts an exact fit to the sen as fitting", () => {
    const plan = planWithinBudget(
      list([item("A", 10.1), item("B", 20.2)]),
      new Map([["A", 1], ["B", 1]]),
      30.3,
    );
    expect(plan.buyLater).toEqual([]);
    expect(plan.leftoverRm).toBe(0);
  });

  it("puts items with no profit at risk after the risky ones", () => {
    const plan = planWithinBudget(
      list([item("SAFE", 5, 0.5), item("RISKY", 40, 4)]),
      new Map([["RISKY", 4]]),
      40,
    );
    expect(keys(plan.buyNow)).toEqual(["RISKY"]);
    expect(keys(plan.buyLater)).toEqual(["SAFE"]);
  });

  it("puts everything in buy later with a RM 0 budget, and rejects a negative or blank budget", () => {
    const shopping = list([item("A", 10)]);
    const plan = planWithinBudget(shopping, new Map([["A", 2]]), 0);
    expect(plan.buyNow).toEqual([]);
    expect(plan.riskLeftRm).toBe(2);
    expect(() => planWithinBudget(shopping, new Map(), -1)).toThrow(RangeError);
    expect(() => planWithinBudget(shopping, new Map(), Number.NaN)).toThrow(RangeError);
  });
});

function slot(skuCode: string): SlotRow {
  return {
    id: `slot-${skuCode}`,
    machine_id: "m1",
    selection_code: "A1",
    sku_code: skuCode,
    product_name: skuCode,
    category: "chilled_beverage",
    capacity: 10,
    current_stock: 2,
    wholesale_cost_rm: 1,
    retail_price_rm: 2,
    empty_earlier_flag: false,
  };
}

function decision(skuCode: string, qty: number, riskRm: number): SlotDecision {
  return {
    sku_code: skuCode,
    product_name: skuCode,
    category: "chilled_beverage",
    current_stock: 2,
    capacity: 10,
    pred_daily_p50: 1,
    pred_daily_p80: 2,
    pred_daily_p90: 3,
    target_service_alpha: 0.8,
    target_horizon_demand: 4,
    stockout_probability: 0.5,
    expected_stockout_regret_rm: riskRm,
    recommended_restock_qty: qty,
    days_to_stockout: 1,
    censoring_adjusted: false,
    slot_inference_mode: "cold_start_prior",
  };
}

function machinePlan(id: string, skus: string[], decisions: SlotDecision[]): MachinePlan {
  const machine: MachineWithSlots = {
    id,
    machine_code: `VM-${id}`,
    name: id,
    location_name: "Shah Alam",
    district: "Shah Alam",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    stock_checked_at: new Date().toISOString(),
    slots: skus.map(slot),
  };
  const plan = { slot_decisions: decisions } as MachineDecisionSignal;
  return { machine, plan };
}

describe("riskBySku", () => {
  it("adds up profit at risk across machines, only for slots on the shopping list", () => {
    const risk = riskBySku([
      machinePlan("m1", ["COKE", "CHIPS"], [decision("COKE", 6, 4.5), decision("CHIPS", 0, 9)]),
      machinePlan("m2", ["COKE"], [decision("COKE", 3, 1.5), decision("GHOST", 5, 7)]),
    ]);
    expect(risk.get("COKE")).toBe(6);
    expect(risk.has("CHIPS")).toBe(false);
    expect(risk.has("GHOST")).toBe(false);
  });
});
