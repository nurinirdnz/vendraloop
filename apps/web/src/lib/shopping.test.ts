import { describe, expect, it } from "vitest";
import type { MachineDecisionSignal, SlotDecision } from "../types/api";
import {
  buildShoppingList,
  buildWhatsAppText,
  buildWhatsAppUrl,
  isSlowSeller,
  type MachinePlan,
} from "./shopping";
import type { MachineWithSlots, SlotRow } from "./supabase";

function slot(overrides: Partial<SlotRow>): SlotRow {
  return {
    id: "s1",
    machine_id: "m1",
    selection_code: "A1",
    sku_code: "SKU-COFFEE",
    product_name: "Iced Coffee",
    category: "coffee_tea",
    capacity: 10,
    current_stock: 2,
    wholesale_cost_rm: 2,
    retail_price_rm: 4.5,
    empty_earlier_flag: false,
    ...overrides,
  };
}

function decision(overrides: Partial<SlotDecision>): SlotDecision {
  return {
    sku_code: "SKU-COFFEE",
    product_name: "Iced Coffee",
    category: "coffee_tea",
    current_stock: 2,
    capacity: 10,
    pred_daily_p50: 3,
    pred_daily_p80: 4,
    pred_daily_p90: 5,
    target_service_alpha: 0.8,
    target_horizon_demand: 8,
    stockout_probability: 0.5,
    expected_stockout_regret_rm: 4,
    recommended_restock_qty: 8,
    days_to_stockout: 1,
    censoring_adjusted: false,
    slot_inference_mode: "cold_start_prior",
    ...overrides,
  };
}

function machinePlan(
  id: string,
  name: string,
  slots: SlotRow[],
  decisions: SlotDecision[],
): MachinePlan {
  const machine: MachineWithSlots = {
    id,
    machine_code: id,
    name,
    location_name: "",
    district: "Shah Alam",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    stock_checked_at: new Date().toISOString(),
    slots,
  };
  const plan = { slot_decisions: decisions } as Pick<MachineDecisionSignal, "slot_decisions">;
  return { machine, plan: plan as MachineDecisionSignal };
}

const whatsAppCopy = {
  heading: "Restock list",
  itemLine: "{units} pcs ({cartons} carton(s) of {pack})",
  totalLine: "Total: {cartons} carton(s), about RM {cost}",
  profitLine: "Expected profit: RM {profit}",
  nothingToBuy: "Nothing to buy right now.",
};

describe("buildShoppingList (VEN-29)", () => {
  it("rounds up to whole cartons and works out RM cost vs. profit", () => {
    const list = buildShoppingList([
      machinePlan("m1", "FSKM", [slot({})], [decision({ recommended_restock_qty: 30 })]),
    ]);

    expect(list.items).toHaveLength(1);
    const [item] = list.items;
    // 30 coffee at 24 per carton → 2 cartons (48 pcs) at RM 2 each.
    expect(item).toMatchObject({ units: 30, packSize: 24, cartons: 2, costRm: 96, profitRm: 75 });
    expect(list).toMatchObject({ totalUnits: 30, totalCartons: 2, totalCostRm: 96, totalProfitRm: 75 });
  });

  it("combines the same product across machines and lists the most urgent first", () => {
    const list = buildShoppingList([
      machinePlan(
        "m1",
        "FSKM",
        [slot({}), slot({ id: "s2", sku_code: "SKU-CHIPS", product_name: "Chips", category: "ambient_snack" })],
        [
          decision({ recommended_restock_qty: 5, days_to_stockout: 2 }),
          decision({
            sku_code: "SKU-CHIPS",
            product_name: "Chips",
            category: "ambient_snack",
            recommended_restock_qty: 4,
            days_to_stockout: 0.5,
          }),
        ],
      ),
      machinePlan("m2", "Library", [slot({ machine_id: "m2" })], [decision({ recommended_restock_qty: 6, days_to_stockout: 3 })]),
    ]);

    expect(list.items.map((item) => item.productName)).toEqual(["Chips", "Iced Coffee"]);
    const coffee = list.items[1];
    expect(coffee).toMatchObject({ units: 11, cartons: 1, machineNames: ["FSKM", "Library"] });
    expect(list.items[0]).toMatchObject({ packSize: 20, cartons: 1 });
  });

  it("puts slow sellers in separate tips, not in the buy list", () => {
    const slow = decision({
      sku_code: "SKU-TEA",
      product_name: "Green Tea",
      pred_daily_p50: 0.4,
      current_stock: 8,
      capacity: 10,
      recommended_restock_qty: 0,
    });
    const list = buildShoppingList([
      machinePlan("m1", "FSKM", [slot({ sku_code: "SKU-TEA", product_name: "Green Tea" })], [slow]),
    ]);

    expect(list.items).toHaveLength(0);
    expect(list.slowSellers).toEqual([
      { key: "m1-SKU-TEA", productName: "Green Tea", machineName: "FSKM", unitsPerDay: 0.4 },
    ]);
  });

  it("only flags a slow seller when it is at least half full and needs nothing", () => {
    expect(isSlowSeller(decision({ pred_daily_p50: 0.5, current_stock: 5, recommended_restock_qty: 0 }))).toBe(true);
    expect(isSlowSeller(decision({ pred_daily_p50: 0.5, current_stock: 4, recommended_restock_qty: 0 }))).toBe(false);
    expect(isSlowSeller(decision({ pred_daily_p50: 1, current_stock: 9, recommended_restock_qty: 0 }))).toBe(false);
    expect(isSlowSeller(decision({ pred_daily_p50: 0.5, current_stock: 9, recommended_restock_qty: 1 }))).toBe(false);
  });
});

describe("WhatsApp message (VEN-29)", () => {
  it("lists exact counts, cartons and the RM total", () => {
    const list = buildShoppingList([
      machinePlan("m1", "FSKM", [slot({})], [decision({ recommended_restock_qty: 9 })]),
    ]);
    const text = buildWhatsAppText(list, whatsAppCopy, "Wed, 3 Dec");

    expect(text).toBe(
      [
        "*Restock list* – Wed, 3 Dec",
        "",
        "1. Iced Coffee – 9 pcs (1 carton(s) of 24)",
        "",
        "Total: 1 carton(s), about RM 48.00",
        "Expected profit: RM 22.50",
      ].join("\n"),
    );
    expect(buildWhatsAppUrl(text)).toBe(`https://wa.me/?text=${encodeURIComponent(text)}`);
  });

  it("says there is nothing to buy when the list is empty", () => {
    const text = buildWhatsAppText(buildShoppingList([]), whatsAppCopy, "Wed, 3 Dec");
    expect(text).toBe("*Restock list* – Wed, 3 Dec\n\nNothing to buy right now.");
  });
});
