import type { MachineDecisionSignal, ProductCategory, SlotDecision } from "../types/api";
import type { MachineWithSlots } from "./supabase";

/**
 * Typical wholesale carton size per category (units per carton).
 * These are common Malaysian pack sizes, not the owner's own supplier data,
 * so the page tells owners to check with their wholesaler.
 */
export const PACK_SIZE_BY_CATEGORY: Record<ProductCategory, number> = {
  chilled_beverage: 24,
  coffee_tea: 24,
  ambient_snack: 20,
  fresh_chilled: 12,
};

/** A slot "sells slowly" below this many units per day (median estimate, units/day). */
export const SLOW_SELLER_UNITS_PER_DAY = 1.0;

/** A slot is "still well stocked" at or above this share of its capacity (0–1). */
export const HIGH_STOCK_RATIO = 0.5;

/** One product to buy, combined across all machines that need it. */
export interface ShoppingItem {
  /** Stable key for React and for remembering ticks (the SKU code). */
  key: string;
  productName: string;
  category: ProductCategory;
  /** Units that go into the machines on this visit. */
  units: number;
  /** Units per carton (typical size for the category). */
  packSize: number;
  /** Whole cartons to buy: `ceil(units / packSize)`. */
  cartons: number;
  /** What the owner pays the wholesaler for those whole cartons (RM). */
  costRm: number;
  /** Expected profit once the `units` sell: units × (retail − wholesale) (RM). */
  profitRm: number;
  /** Fewest days until any slot with this product runs out (days); sorts urgent items first. */
  daysToEmpty: number;
  /** Names of the machines this product goes into. */
  machineNames: string[];
}

/** A product that sells slowly while still well stocked: worth swapping. */
export interface SlowSellerTip {
  key: string;
  productName: string;
  machineName: string;
  /** Typical units sold per day (median estimate, units/day). */
  unitsPerDay: number;
}

/** The full shopping list for the next run. */
export interface ShoppingList {
  items: ShoppingItem[];
  slowSellers: SlowSellerTip[];
  totalUnits: number;
  totalCartons: number;
  totalCostRm: number;
  totalProfitRm: number;
}

/** One machine's saved slots together with the server's restock plan for it. */
export interface MachinePlan {
  machine: MachineWithSlots;
  plan: MachineDecisionSignal;
}

/** Rounds a ringgit amount to sen (2 decimals) to avoid floating-point noise. */
function roundRm(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Builds the shopping list from each machine's live restock plan.
 *
 * - Products needed by several machines are combined, then rounded up to whole cartons.
 * - Cost uses the slot's saved wholesale price; profit uses retail − wholesale.
 * - Items running out soonest come first.
 * - Slow sellers (under 1 a day, at least half full, nothing to buy) become
 *   separate swap tips so they don't clutter the urgent list.
 */
export function buildShoppingList(machinePlans: MachinePlan[]): ShoppingList {
  const itemsBySku = new Map<
    string,
    Omit<ShoppingItem, "cartons" | "costRm"> & { wholesaleCostRm: number }
  >();
  const slowSellers: SlowSellerTip[] = [];

  for (const { machine, plan } of machinePlans) {
    for (const decision of plan.slot_decisions) {
      const slot = machine.slots.find((row) => row.sku_code === decision.sku_code);
      if (!slot) {
        continue;
      }
      if (decision.recommended_restock_qty > 0) {
        const existing = itemsBySku.get(decision.sku_code);
        const profitRm =
          decision.recommended_restock_qty * Math.max(0, slot.retail_price_rm - slot.wholesale_cost_rm);
        if (existing) {
          existing.units += decision.recommended_restock_qty;
          existing.profitRm += profitRm;
          existing.daysToEmpty = Math.min(existing.daysToEmpty, decision.days_to_stockout);
          existing.machineNames.push(machine.name);
        } else {
          itemsBySku.set(decision.sku_code, {
            key: decision.sku_code,
            productName: decision.product_name,
            category: decision.category,
            units: decision.recommended_restock_qty,
            packSize: PACK_SIZE_BY_CATEGORY[decision.category],
            profitRm,
            daysToEmpty: decision.days_to_stockout,
            machineNames: [machine.name],
            wholesaleCostRm: slot.wholesale_cost_rm,
          });
        }
        continue;
      }
      if (isSlowSeller(decision)) {
        slowSellers.push({
          key: `${machine.id}-${decision.sku_code}`,
          productName: decision.product_name,
          machineName: machine.name,
          unitsPerDay: decision.pred_daily_p50,
        });
      }
    }
  }

  const items: ShoppingItem[] = [...itemsBySku.values()]
    .map(({ wholesaleCostRm, ...item }) => {
      const cartons = Math.ceil(item.units / item.packSize);
      return {
        ...item,
        cartons,
        costRm: roundRm(cartons * item.packSize * wholesaleCostRm),
        profitRm: roundRm(item.profitRm),
      };
    })
    .sort((first, second) => first.daysToEmpty - second.daysToEmpty);

  return {
    items,
    slowSellers,
    totalUnits: items.reduce((sum, item) => sum + item.units, 0),
    totalCartons: items.reduce((sum, item) => sum + item.cartons, 0),
    totalCostRm: roundRm(items.reduce((sum, item) => sum + item.costRm, 0)),
    totalProfitRm: roundRm(items.reduce((sum, item) => sum + item.profitRm, 0)),
  };
}

/** True when a slot sells under 1 a day, is at least half full and needs nothing this visit. */
export function isSlowSeller(decision: SlotDecision): boolean {
  return (
    decision.recommended_restock_qty === 0 &&
    decision.pred_daily_p50 < SLOW_SELLER_UNITS_PER_DAY &&
    decision.capacity > 0 &&
    decision.current_stock / decision.capacity >= HIGH_STOCK_RATIO
  );
}

/** Words used in the WhatsApp message, in the owner's chosen language. */
export interface WhatsAppCopy {
  heading: string;
  /** e.g. "{units} pcs ({cartons} carton of {pack})" */
  itemLine: string;
  /** e.g. "Total: {cartons} cartons, about RM {cost}" */
  totalLine: string;
  /** e.g. "Expected profit: RM {profit}" */
  profitLine: string;
  nothingToBuy: string;
}

/** Fills `{name}` placeholders (kept local so this file stays free of UI imports). */
function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}

/**
 * Formats the list as a plain WhatsApp message: a bold heading with the date,
 * one numbered line per product, then the RM total and expected profit.
 */
export function buildWhatsAppText(list: ShoppingList, copy: WhatsAppCopy, dateLabel: string): string {
  const lines = [`*${copy.heading}* – ${dateLabel}`, ""];
  if (list.items.length === 0) {
    lines.push(copy.nothingToBuy);
    return lines.join("\n");
  }
  list.items.forEach((item, index) => {
    const detail = fill(copy.itemLine, {
      units: item.units,
      cartons: item.cartons,
      pack: item.packSize,
    });
    lines.push(`${index + 1}. ${item.productName} – ${detail}`);
  });
  lines.push("");
  lines.push(
    fill(copy.totalLine, { cartons: list.totalCartons, cost: list.totalCostRm.toFixed(2) }),
  );
  lines.push(fill(copy.profitLine, { profit: list.totalProfitRm.toFixed(2) }));
  return lines.join("\n");
}

/** WhatsApp share link that opens the app with the message ready to send. */
export function buildWhatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
