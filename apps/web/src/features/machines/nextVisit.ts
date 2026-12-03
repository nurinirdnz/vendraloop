import type { MachineDecisionRequest, SlotDecision } from "../../types/api";
import type { MachineWithSlots } from "../../lib/supabase";

/** How many days ahead the stock forecast looks (days). */
export const VISIT_HORIZON_DAYS = 2;

/** At most this many "bring these" items are listed per machine on Home. */
export const MAX_URGENT_ITEMS = 3;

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

/**
 * Builds the `POST /api/v1/decision/recommend` body for one saved machine.
 * Uses the machine's real slot stock and prices. No sales history is sent yet,
 * so the server uses its starter estimates for every slot.
 */
export function buildDecisionRequest(
  machine: MachineWithSlots,
  ownerId: string,
  now: Date = new Date(),
): MachineDecisionRequest {
  return {
    machine_id: machine.id,
    machine_name: machine.name,
    horizon_days: VISIT_HORIZON_DAYS,
    owner_id: ownerId,
    reference_date: localDateString(now),
    slots: machine.slots.map((slot) => ({
      sku_code: slot.sku_code,
      product_name: slot.product_name,
      category: slot.category,
      capacity: slot.capacity,
      current_stock: slot.current_stock,
      wholesale_cost_rm: slot.wholesale_cost_rm,
      retail_price_rm: slot.retail_price_rm,
      history_days: 0,
      empty_earlier_flag: slot.empty_earlier_flag,
    })),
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
  const visit = new Date(year, month - 1, day);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const MS_PER_DAY = 86_400_000;
  const daysAway = Math.round((visit.getTime() - today.getTime()) / MS_PER_DAY);
  if (daysAway <= 0) {
    return labels.today;
  }
  if (daysAway === 1) {
    return labels.tomorrow;
  }
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(
    visit,
  );
}
