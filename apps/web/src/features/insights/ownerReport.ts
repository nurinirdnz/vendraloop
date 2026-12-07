import { getSlotStatus } from "../machines/slotStatus";
import { listOpenProblems, type OpenProblem } from "../fleet/ownerRoute";
import { getSupabaseClient, listOwnerMachines, type MachineWithSlots } from "../../lib/supabase";

/** How many days the report looks back over (today included). */
export const REPORT_DAYS = 14;
/**
 * Days in one "week" for the this-week vs last-week comparison. Both weeks are
 * full days ending yesterday, so a day that is not over yet never makes this
 * week look worse than last week.
 */
const WEEK_DAYS = 7;
/** Most rows Supabase returns per request; sales are read in pages of this size. */
const PAGE_SIZE = 1000;
/** How many best sellers and machines to list before "See all". */
export const TOP_COUNT = 5;
/** How many slow sellers to list. */
const SLOW_COUNT = 3;
/** Fewest different products before "slow sellers" means anything. */
const MIN_PRODUCTS_FOR_SLOW = 4;
/** Malaysia time: sales are grouped by the owner's calendar day. */
const TIME_ZONE = "Asia/Kuala_Lumpur";
const DAY_MS = 24 * 60 * 60 * 1000;

/** One saved sale (from `sales_logs`), as read for the report. */
export interface SaleRecord {
  machine_id: string;
  slot_id: string | null;
  units_sold: number;
  revenue_rm: number;
  sold_at: string;
}

/** Sales saved on one calendar day (Malaysia time). */
export interface DaySales {
  /** `YYYY-MM-DD` */
  date: string;
  revenueRm: number;
  items: number;
}

/** Sales of one product, added up over all machines. */
export interface ProductSales {
  productName: string;
  items: number;
  revenueRm: number;
}

/** Sales of one machine. */
export interface MachineSales {
  machineId: string;
  name: string;
  machineCode: string;
  revenueRm: number;
  items: number;
}

/** A machine with open repair problems or customer problem reports. */
export interface MachineNeedingRepair {
  machineId: string;
  name: string;
  machineCode: string;
  problems: OpenProblem[];
  urgent: boolean;
}

/** Totals for one week. */
export interface WeekTotals {
  revenueRm: number;
  items: number;
}

/** Everything the owner's part of Insights shows, worked out from their own saved data. */
export interface OwnerInsights {
  /** False when no sale has been saved in the last `REPORT_DAYS` days. */
  hasSales: boolean;
  /** One entry per day, oldest first, `REPORT_DAYS` long. */
  days: DaySales[];
  /** The last `WEEK_DAYS` full days, ending yesterday (today is not over yet). */
  thisWeek: WeekTotals;
  /** The `WEEK_DAYS` full days before `thisWeek`. */
  lastWeek: WeekTotals;
  /**
   * Change in sales (RM) against last week, as a fraction (0.08 = 8% more).
   * Null when last week had no sales, or the saved sales history does not
   * reach back before last week began (a part-week would look too small).
   */
  changeVsLastWeek: number | null;
  /**
   * Sale price minus the item's buy price for this week's sales. Null when a
   * sale cannot be matched to an item (for example the item was removed).
   */
  thisWeekProfitRm: number | null;
  /** Average sales (RM) per day over the days that had sales. */
  dailyAverageRm: number;
  /** Best sellers by items sold, most first. */
  bestSellers: ProductSales[];
  /** Slowest products now in the machines, never one already in `bestSellers`; null when there is not enough history or variety to say. */
  slowSellers: ProductSales[] | null;
  /** Machines by sales (RM), most first. */
  byMachine: MachineSales[];
  /** Items that are sold out right now, and in how many machines. */
  soldOutNow: { items: number; machines: number };
  /** Items marked "ran out earlier" at the last stock check. */
  ranOutEarly: number;
  /** Machines with open problems, urgent first. */
  needsRepair: MachineNeedingRepair[];
}

/** Stock and repair findings that are available independently of sales. */
export type OwnerAttention = Pick<OwnerInsights, "soldOutNow" | "ranOutEarly" | "needsRepair">;

/** Separates a sales read failure from a successful report with no recorded sales. */
export type OwnerInsightsLoad =
  | { status: "complete"; report: OwnerInsights }
  | { status: "salesUnavailable"; report: OwnerAttention };

const dayKeyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar day (`YYYY-MM-DD`, Malaysia time) of an ISO time or Date. */
export function dayKey(time: string | Date): string {
  return dayKeyFormat.format(typeof time === "string" ? new Date(time) : time);
}

function addUp(totals: Map<string, { items: number; revenueRm: number }>, key: string, items: number, revenueRm: number) {
  const current = totals.get(key) ?? { items: 0, revenueRm: 0 };
  totals.set(key, { items: current.items + items, revenueRm: current.revenueRm + revenueRm });
}

/**
 * Works out the owner report from their own data: daily sales, this week vs
 * last week, estimated profit, best and slow sellers, sales per machine, and
 * what needs attention. Pure: `now` is passed in so tests are repeatable.
 * Archived machines are left out of stock and repair counts.
 */
export function buildOwnerInsights(
  machines: readonly MachineWithSlots[],
  sales: readonly SaleRecord[],
  problems: readonly OpenProblem[],
  now: Date,
): OwnerInsights {
  const dayKeys = Array.from({ length: REPORT_DAYS }, (_, index) =>
    dayKey(new Date(now.getTime() - (REPORT_DAYS - 1 - index) * DAY_MS)),
  );
  const firstDay = dayKeys[0];
  // Two full weeks ending yesterday: [14 days ago .. 8 days ago] and [7 days ago .. yesterday].
  const weekKeys = Array.from({ length: 2 * WEEK_DAYS }, (_, index) =>
    dayKey(new Date(now.getTime() - (2 * WEEK_DAYS - index) * DAY_MS)),
  );
  const earliestDay = weekKeys[0] < firstDay ? weekKeys[0] : firstDay;
  // Last week is only complete when some sale was saved before it began.
  let historyBeforeLastWeek = false;
  const lastWeekKeys = new Set(weekKeys.slice(0, WEEK_DAYS));
  const thisWeekKeys = new Set(weekKeys.slice(WEEK_DAYS));

  const slotById = new Map(machines.flatMap((machine) => machine.slots.map((slot) => [slot.id, slot] as const)));
  const machineById = new Map(machines.map((machine) => [machine.id, machine] as const));

  const byDay = new Map<string, { items: number; revenueRm: number }>();
  const byProduct = new Map<string, { items: number; revenueRm: number }>();
  const byMachine = new Map<string, { items: number; revenueRm: number }>();
  const firstSaleDayByMachine = new Map<string, string>();
  let profitRm: number | null = 0;

  for (const sale of sales) {
    const day = dayKey(sale.sold_at);
    if (day < earliestDay) {
      historyBeforeLastWeek = true;
      continue;
    }
    const items = Number(sale.units_sold);
    const revenueRm = Number(sale.revenue_rm);
    addUp(byDay, day, items, revenueRm);
    const slot = sale.slot_id ? slotById.get(sale.slot_id) : undefined;
    if (thisWeekKeys.has(day) && profitRm !== null) {
      profitRm = slot ? profitRm + revenueRm - items * Number(slot.wholesale_cost_rm) : null;
    }
    // The day before the chart only feeds last week's total; everything else covers the chart's 14 days.
    if (day < firstDay) continue;
    addUp(byMachine, sale.machine_id, items, revenueRm);
    const earliest = firstSaleDayByMachine.get(sale.machine_id);
    if (!earliest || day < earliest) firstSaleDayByMachine.set(sale.machine_id, day);

    if (slot) addUp(byProduct, slot.product_name, items, revenueRm);
  }

  const days: DaySales[] = dayKeys.map((date) => ({ date, ...(byDay.get(date) ?? { items: 0, revenueRm: 0 }) }));
  const sumWeek = (list: DaySales[]): WeekTotals => list.reduce(
    (total, day) => ({ revenueRm: total.revenueRm + day.revenueRm, items: total.items + day.items }),
    { revenueRm: 0, items: 0 },
  );
  const weekDays = (keys: ReadonlySet<string>): DaySales[] =>
    [...keys].map((date) => ({ date, ...(byDay.get(date) ?? { items: 0, revenueRm: 0 }) }));
  const lastWeek = sumWeek(weekDays(lastWeekKeys));
  const thisWeek = sumWeek(weekDays(thisWeekKeys));
  const daysWithSales = days.filter((day) => day.items > 0);
  const hasSales = daysWithSales.length > 0;

  const bestSellers = [...byProduct.entries()]
    .map(([productName, totals]) => ({ productName, ...totals }))
    .sort((a, b) => b.items - a.items || a.productName.localeCompare(b.productName))
    .slice(0, TOP_COUNT);

  // Slow sellers: products in machines that have a full week of sales history,
  // so a machine added a few days ago is never called slow.
  const historyCutoff = dayKeys[REPORT_DAYS - WEEK_DAYS];
  const activeMachines = machines.filter((machine) => machine.status !== "archived");
  const settledProducts = new Set(
    activeMachines
      .filter((machine) => (firstSaleDayByMachine.get(machine.id) ?? "9999") < historyCutoff)
      .flatMap((machine) => machine.slots.map((slot) => slot.product_name)),
  );
  // A product already listed as a best seller is never also called slow.
  const bestNames = new Set(bestSellers.map((product) => product.productName));
  const slowList = settledProducts.size >= MIN_PRODUCTS_FOR_SLOW
    ? [...settledProducts]
        .filter((productName) => !bestNames.has(productName))
        .map((productName) => ({ productName, ...(byProduct.get(productName) ?? { items: 0, revenueRm: 0 }) }))
        .sort((a, b) => a.items - b.items || a.productName.localeCompare(b.productName))
        .slice(0, SLOW_COUNT)
    : [];
  const slowSellers = slowList.length > 0 ? slowList : null;

  const machineSales = [...byMachine.entries()]
    .flatMap(([machineId, totals]) => {
      const machine = machineById.get(machineId);
      return machine ? [{ machineId, name: machine.name, machineCode: machine.machine_code, ...totals }] : [];
    })
    .sort((a, b) => b.revenueRm - a.revenueRm || a.machineCode.localeCompare(b.machineCode));

  let soldOutItems = 0;
  let soldOutMachines = 0;
  let ranOutEarly = 0;
  for (const machine of activeMachines) {
    const empty = machine.slots.filter((slot) => getSlotStatus(slot.current_stock, slot.capacity) === "empty").length;
    soldOutItems += empty;
    if (empty > 0) soldOutMachines += 1;
    ranOutEarly += machine.slots.filter((slot) => slot.empty_earlier_flag).length;
  }

  const needsRepair = activeMachines
    .map((machine) => {
      const machineProblems = problems.filter((problem) => problem.machineId === machine.id);
      return {
        machineId: machine.id,
        name: machine.name,
        machineCode: machine.machine_code,
        problems: machineProblems,
        urgent: machineProblems.some((problem) => problem.urgent),
      };
    })
    .filter((machine) => machine.problems.length > 0)
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.machineCode.localeCompare(b.machineCode));

  return {
    hasSales,
    days,
    thisWeek,
    lastWeek,
    changeVsLastWeek: historyBeforeLastWeek && lastWeek.revenueRm > 0
      ? (thisWeek.revenueRm - lastWeek.revenueRm) / lastWeek.revenueRm
      : null,
    thisWeekProfitRm: thisWeek.items > 0 ? profitRm : null,
    dailyAverageRm: hasSales ? daysWithSales.reduce((total, day) => total + day.revenueRm, 0) / daysWithSales.length : 0,
    bestSellers,
    slowSellers,
    byMachine: machineSales,
    soldOutNow: { items: soldOutItems, machines: soldOutMachines },
    ranOutEarly,
    needsRepair,
  };
}

/** Reads the signed-in owner's sales since `sinceIso`, page by page (RLS limits them to the owner). */
async function listSalesSince(sinceIso: string, signal: AbortSignal): Promise<SaleRecord[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");
  const rows: SaleRecord[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await client
      .from("sales_logs")
      .select("machine_id, slot_id, units_sold, revenue_rm, sold_at")
      .gte("sold_at", sinceIso)
      .order("sold_at", { ascending: true })
      .range(from, from + PAGE_SIZE - 1)
      .abortSignal(signal)
      .returns<SaleRecord[]>();
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

/** Loads the owner report and keeps confirmed stock and repair findings if sales cannot be read. */
export async function loadOwnerInsights(signal: AbortSignal): Promise<OwnerInsightsLoad> {
  const now = new Date();
  // Back to the start of last week (14 full days before today), plus one day
  // before it (to see whether the history covers all of last week), plus one
  // extra day so that day is complete in any time zone.
  const since = new Date(now.getTime() - (Math.max(REPORT_DAYS, 2 * WEEK_DAYS) + 2) * DAY_MS).toISOString();
  const [machines, sales, problems] = await Promise.all([
    listOwnerMachines(),
    listSalesSince(since, signal).catch(() => null),
    listOpenProblems(),
  ]);
  const report = buildOwnerInsights(machines, sales ?? [], problems, now);
  if (sales !== null) return { status: "complete", report };

  const { soldOutNow, ranOutEarly, needsRepair } = report;
  return { status: "salesUnavailable", report: { soldOutNow, ranOutEarly, needsRepair } };
}
