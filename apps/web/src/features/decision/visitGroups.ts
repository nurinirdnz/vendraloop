import type { MachineVisit } from "./loadMachinePlans";
import { actionReasonsToday, localDateString, type ActionReason } from "./nextVisit";

/** Machines whose next visit falls within this many days (after tomorrow) go under "In 2–3 days" (days). */
export const VISIT_SOON_DAYS = 3;
/** Milliseconds in one day. */
export const MS_PER_DAY = 86_400_000;

/** One machine in a Home group, with the plain reasons it needs the owner (may be empty). */
export interface GroupedVisit {
  visit: MachineVisit;
  reasons: ActionReason[];
}

/** The Home groups, by day of the next visit. */
export interface VisitGroups {
  today: GroupedVisit[];
  tomorrow: GroupedVisit[];
  soon: GroupedVisit[];
  fine: MachineVisit[];
}

/** Reasons that cannot wait for a later visit: they put a machine under Today whatever its date. */
const TODAY_REASONS: ReadonlySet<ActionReason["kind"]> = new Set(["empty", "problem", "staleStock", "restockDue"]);

/**
 * Sorts machines by the day of their next visit:
 * - Today: visit date today or earlier, or a reason that cannot wait (an
 *   empty slot, an open problem, an old stock count);
 * - Tomorrow: visit date tomorrow, or an item about to run out;
 * - In 2–3 days: visit date on or before `soonEnd` (`YYYY-MM-DD`);
 * - All good: the rest.
 * Each machine is in exactly one group. The incoming order (soonest visit
 * first) is kept inside each group.
 */
export function groupVisits(rows: readonly MachineVisit[], now: Date, soonEnd: string): VisitGroups {
  const today = localDateString(now);
  const tomorrow = localDateString(new Date(now.getTime() + MS_PER_DAY));
  const groups: VisitGroups = { today: [], tomorrow: [], soon: [], fine: [] };

  for (const visit of rows) {
    const reasons = actionReasonsToday(
      visit.plan,
      visit.issues.map((issue) => issue.issue_type),
      now,
      visit.machine.stock_checked_at,
    );
    const date = visit.plan.next_best_visit_date;
    if (date <= today || reasons.some((reason) => TODAY_REASONS.has(reason.kind))) {
      groups.today.push({ visit, reasons });
    } else if (date <= tomorrow || reasons.length > 0) {
      groups.tomorrow.push({ visit, reasons });
    } else if (date <= soonEnd) {
      groups.soon.push({ visit, reasons });
    } else {
      groups.fine.push(visit);
    }
  }
  return groups;
}
