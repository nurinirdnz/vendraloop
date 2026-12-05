import type { MachineDecisionRequest, MachineDecisionSignal, SlotDecision } from "../../types/api";
import type { HealthIssueType, MachineWithSlots, RecentSaleRow } from "../../lib/supabase";
import { getStockAge } from "../machines/stockAge";

/** How many days ahead the stock forecast looks (days). */
export const VISIT_HORIZON_DAYS = 2;

/** How many past days of recorded sales are sent with the request (days, server max 14). */
export const HISTORY_WINDOW_DAYS = 14;

/** At most this many "refill first" items are listed per machine on Home. */
export const MAX_URGENT_ITEMS = 3;

const MS_PER_DAY = 86_400_000;

/** Midnight (local time) of the day that `date` falls on. */
function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Whole calendar days from `from` to `to` (both local midnights). */
function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

/**
 * Today's date in the owner's own time zone as `YYYY-MM-DD`.
 * Sent to the server so a visit planned at 7am in Malaysia is not dated
 * "yesterday" by a server running on UTC.
 */
export function localDateString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** ISO timestamp of local midnight `HISTORY_WINDOW_DAYS` days ago: where the sales query starts. */
export function historyWindowStartIso(now: Date = new Date()): string {
  const start = startOfLocalDay(now);
  start.setDate(start.getDate() - HISTORY_WINDOW_DAYS);
  return start.toISOString();
}

/** Daily sales history for a machine, ready for the request. */
export interface SalesHistory {
  /** Full past days covered, oldest first, ending yesterday (0 = no usable history). */
  historyDays: number;
  /** Units sold per day for each slot id; length equals `historyDays`. */
  dailyBySlot: Map<string, number[]>;
}

/**
 * Groups recorded sales into units-per-day for each slot.
 *
 * - Only full past days count (today is left out because it is not over yet).
 * - History starts on the day the machine was added, up to 14 days back.
 * - If the owner has not recorded any sale yet, there is no history at all
 *   (we can't tell "sold nothing" from "not counted yet"). Once any sale is
 *   recorded, days without a sale for a slot count as 0 sold.
 */
export function summariseSales(
  machineCreatedAt: string,
  sales: RecentSaleRow[],
  now: Date = new Date(),
): SalesHistory {
  const today = startOfLocalDay(now);
  const created = startOfLocalDay(new Date(machineCreatedAt));
  const coveredDays = Math.min(HISTORY_WINDOW_DAYS, Math.max(0, daysBetween(created, today)));
  const windowStart = new Date(today.getTime());
  windowStart.setDate(windowStart.getDate() - coveredDays);

  const dailyBySlot = new Map<string, number[]>();
  for (const sale of sales) {
    if (!sale.slot_id) {
      continue;
    }
    const dayIndex = daysBetween(windowStart, startOfLocalDay(new Date(sale.sold_at)));
    if (dayIndex < 0 || dayIndex >= coveredDays) {
      continue;
    }
    const daily = dailyBySlot.get(sale.slot_id) ?? new Array<number>(coveredDays).fill(0);
    daily[dayIndex] += sale.units_sold;
    dailyBySlot.set(sale.slot_id, daily);
  }

  if (dailyBySlot.size === 0) {
    return { historyDays: 0, dailyBySlot };
  }
  return { historyDays: coveredDays, dailyBySlot };
}

/**
 * Builds the `POST /api/v1/decision/recommend` body for one saved machine,
 * using its real slot stock and prices plus recorded daily sales (if any).
 */
export function buildDecisionRequest(
  machine: MachineWithSlots,
  ownerId: string,
  sales: RecentSaleRow[] = [],
  now: Date = new Date(),
): MachineDecisionRequest {
  const history = summariseSales(machine.created_at, sales, now);
  return {
    machine_id: machine.id,
    machine_name: machine.name,
    horizon_days: VISIT_HORIZON_DAYS,
    owner_id: ownerId,
    reference_date: localDateString(now),
    slots: machine.slots.map((slot) => {
      const base = {
        sku_code: slot.sku_code,
        product_name: slot.product_name,
        category: slot.category,
        capacity: slot.capacity,
        current_stock: slot.current_stock,
        wholesale_cost_rm: slot.wholesale_cost_rm,
        retail_price_rm: slot.retail_price_rm,
        empty_earlier_flag: slot.empty_earlier_flag,
      };
      if (history.historyDays === 0) {
        return { ...base, history_days: 0 };
      }
      const daily =
        history.dailyBySlot.get(slot.id) ?? new Array<number>(history.historyDays).fill(0);
      const totalSold = daily.reduce((sum, units) => sum + units, 0);
      return {
        ...base,
        history_days: history.historyDays,
        recent_daily_sales: daily,
        observed_daily_sales_mean: totalSold / history.historyDays,
      };
    }),
  };
}

/**
 * Picks the slots that need refilling, the one running out first at the top
 * (fewest days left), limited to `MAX_URGENT_ITEMS`.
 */
export function pickUrgentItems(decisions: SlotDecision[]): SlotDecision[] {
  return decisions
    .filter((decision) => decision.recommended_restock_qty > 0)
    .sort((first, second) => first.days_to_stockout - second.days_to_stockout)
    .slice(0, MAX_URGENT_ITEMS);
}

/**
 * Turns the server's `YYYY-MM-DD` visit date into friendly text such as
 * "Today", "Tomorrow" or "Fri, 5 Dec". The date is read as a local calendar
 * day (not UTC) so it never shifts by one in Malaysia.
 */
export function formatVisitDate(
  isoDate: string,
  locale: string,
  labels: { today: string; tomorrow: string },
  now: Date = new Date(),
): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) {
    return isoDate;
  }
  const daysAway = daysBetween(startOfLocalDay(now), new Date(year, month - 1, day));
  if (daysAway <= 0) {
    return labels.today;
  }
  if (daysAway === 1) {
    return labels.tomorrow;
  }
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(
    new Date(year, month - 1, day),
  );
}

/** A slot that will run out within this many days counts as "almost empty" (days). */
export const ALMOST_EMPTY_DAYS = 1;

/** One plain reason a machine needs the owner today. */
export type ActionReason =
  | { kind: "empty"; count: number }
  | { kind: "almostEmpty"; count: number }
  | { kind: "problem"; issueTypes: HealthIssueType[] }
  | { kind: "restockDue" }
  | { kind: "staleStock"; days: number };

/**
 * Lists why a machine needs action today, most serious first. An empty list
 * means nothing needs doing today.
 *
 * - "empty": slots with 0 left right now.
 * - "almostEmpty": slots that still have stock but will run out within
 *   `ALMOST_EMPTY_DAYS` and have a restock suggested.
 * - "problem": open problems the owner reported (each type listed once).
 * - "restockDue": only when none of the above apply but the suggested visit
 *   date is today or already past, so the owner still sees why.
 * - "staleStock": the stock was last checked `STOCK_STALE_AFTER_DAYS` or more
 *   days ago (`stockCheckedAt`, ISO), so the numbers above may be wrong.
 *   Listed last: it says how far to trust the plan, not what ran out.
 */
export function actionReasonsToday(
  plan: Pick<MachineDecisionSignal, "next_best_visit_date" | "slot_decisions">,
  issueTypes: HealthIssueType[],
  now: Date = new Date(),
  stockCheckedAt: string | null = null,
): ActionReason[] {
  const reasons: ActionReason[] = [];

  const emptyCount = plan.slot_decisions.filter((decision) => decision.current_stock === 0).length;
  if (emptyCount > 0) {
    reasons.push({ kind: "empty", count: emptyCount });
  }

  const almostEmptyCount = plan.slot_decisions.filter(
    (decision) =>
      decision.current_stock > 0 &&
      decision.recommended_restock_qty > 0 &&
      decision.days_to_stockout <= ALMOST_EMPTY_DAYS,
  ).length;
  if (almostEmptyCount > 0) {
    reasons.push({ kind: "almostEmpty", count: almostEmptyCount });
  }

  const uniqueIssues = [...new Set(issueTypes)];
  if (uniqueIssues.length > 0) {
    reasons.push({ kind: "problem", issueTypes: uniqueIssues });
  }

  if (reasons.length === 0 && plan.next_best_visit_date <= localDateString(now)) {
    reasons.push({ kind: "restockDue" });
  }

  const stockAge = getStockAge(stockCheckedAt, now);
  if (stockAge?.isStale) {
    reasons.push({ kind: "staleStock", days: stockAge.daysAgo });
  }
  return reasons;
}
