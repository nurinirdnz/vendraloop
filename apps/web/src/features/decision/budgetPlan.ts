import type { MachinePlan, ShoppingItem, ShoppingList } from "../../lib/shopping";

/** One shopping item with the profit the owner may miss if they skip it. */
export interface BudgetPick {
  item: ShoppingItem;
  /**
   * Estimated profit (RM) that may be lost to sell-outs before the next visit
   * if this item is not restocked. An estimate from the restock plan, not a
   * confirmed loss.
   */
  riskRm: number;
}

/** The shopping list split into what fits the owner's budget and what can wait. */
export interface BudgetPlan {
  budgetRm: number;
  /** Items to buy now, most important first. */
  buyNow: BudgetPick[];
  /** Items that did not fit the budget, most important first. */
  buyLater: BudgetPick[];
  /** Total wholesaler cost of `buyNow` (RM). */
  buyNowCostRm: number;
  /** Budget left after `buyNow` (RM). */
  leftoverRm: number;
  /** Estimated profit still at risk from the `buyLater` items (RM). */
  riskLeftRm: number;
}

/**
 * Makes a shopping list from some of its items (such as "buy first"), with
 * the trip totals (units, cartons, RM cost, RM profit) worked out again.
 * Slow-seller tips are kept as they are.
 */
export function listFromItems(items: ShoppingItem[], source: ShoppingList): ShoppingList {
  return {
    items,
    slowSellers: source.slowSellers,
    totalUnits: items.reduce((sum, item) => sum + item.units, 0),
    totalCartons: items.reduce((sum, item) => sum + item.cartons, 0),
    totalCostRm: toSen(items.reduce((sum, item) => sum + item.costRm, 0)) / 100,
    totalProfitRm: toSen(items.reduce((sum, item) => sum + item.profitRm, 0)) / 100,
  };
}

/** Converts ringgit to whole sen so budget sums do not drift with floating point. */
function toSen(rm: number): number {
  return Math.round(rm * 100);
}

/**
 * Adds up, per product (SKU), the estimated profit at risk from every slot that
 * the plan says to restock. Matches `buildShoppingList`, which only lists
 * slots with a restock amount above zero.
 */
export function riskBySku(machinePlans: MachinePlan[]): Map<string, number> {
  const risk = new Map<string, number>();
  for (const { machine, plan } of machinePlans) {
    for (const decision of plan.slot_decisions) {
      const isListed =
        decision.recommended_restock_qty > 0 &&
        machine.slots.some((slot) => slot.sku_code === decision.sku_code);
      if (!isListed) continue;
      risk.set(
        decision.sku_code,
        (risk.get(decision.sku_code) ?? 0) + decision.expected_stockout_regret_rm,
      );
    }
  }
  return risk;
}

/**
 * Orders items by importance: the most profit at risk for each ringgit spent
 * first, then the item that runs out soonest. Free items (RM 0) come first
 * because they protect sales at no cost.
 */
function compareImportance(first: BudgetPick, second: BudgetPick): number {
  const firstFree = first.item.costRm <= 0;
  const secondFree = second.item.costRm <= 0;
  if (firstFree !== secondFree) return firstFree ? -1 : 1;
  if (!firstFree) {
    const firstValue = first.riskRm / first.item.costRm;
    const secondValue = second.riskRm / second.item.costRm;
    if (firstValue !== secondValue) return secondValue - firstValue;
  }
  return first.item.daysToEmpty - second.item.daysToEmpty;
}

/**
 * Picks which items to buy first when the owner has a set budget (RM).
 *
 * Goes through items from most to least important (see `compareImportance`)
 * and adds each one whose whole-carton cost still fits what is left. An item
 * that is too expensive is moved to "buy later", and cheaper items after it can
 * still fill the remaining budget. Uses whole cartons, the same as the list.
 *
 * @param list The shopping list from `buildShoppingList`.
 * @param riskRm Profit at risk per SKU, from `riskBySku` (missing SKUs count as RM 0).
 * @param budgetRm The owner's budget in RM; 0 puts everything in "buy later".
 * @throws RangeError when the budget is negative or not a number.
 */
export function planWithinBudget(
  list: ShoppingList,
  riskRm: Map<string, number>,
  budgetRm: number,
): BudgetPlan {
  if (!Number.isFinite(budgetRm) || budgetRm < 0) {
    throw new RangeError("Budget must be zero or more ringgit.");
  }

  const picks = list.items
    .map((item) => ({ item, riskRm: riskRm.get(item.key) ?? 0 }))
    .sort(compareImportance);

  const budgetSen = toSen(budgetRm);
  let spentSen = 0;
  const buyNow: BudgetPick[] = [];
  const buyLater: BudgetPick[] = [];
  for (const pick of picks) {
    const costSen = toSen(pick.item.costRm);
    if (spentSen + costSen <= budgetSen) {
      buyNow.push(pick);
      spentSen += costSen;
    } else {
      buyLater.push(pick);
    }
  }

  return {
    budgetRm,
    buyNow,
    buyLater,
    buyNowCostRm: spentSen / 100,
    leftoverRm: (budgetSen - spentSen) / 100,
    riskLeftRm: toSen(buyLater.reduce((sum, pick) => sum + pick.riskRm, 0)) / 100,
  };
}
