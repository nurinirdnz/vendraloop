import type { MachineVisit } from "./loadMachinePlans";
import { actionReasonsToday, type ActionReason } from "./nextVisit";

/** Machines whose next visit falls within this many days go under "Visit in the next 3 days" (days). */
export const VISIT_SOON_DAYS = 3;
/** Milliseconds in one day. */
export const MS_PER_DAY = 86_400_000;

/** The three Home groups. `today` keeps the plain reasons for each machine. */
export interface VisitGroups {
  today: { visit: MachineVisit; reasons: ActionReason[] }[];
  soon: MachineVisit[];
  fine: MachineVisit[];
}

/**
 * Sorts machines into "Needs action today" (any reason today: empty, almost
 * empty, a problem, restock due or stale stock), "Visit in the next 3 days" (next
 * visit on or before `weekEnd`, `YYYY-MM-DD`) and "All good for now" (the
 * rest). Keeps the incoming order (soonest visit first) inside each group.
 */
export function groupVisits(rows: readonly MachineVisit[], now: Date, weekEnd: string): VisitGroups {
  const groups: VisitGroups = { today: [], soon: [], fine: [] };
  for (const visit of rows) {
    const reasons = actionReasonsToday(
      visit.plan,
      visit.issues.map((issue) => issue.issue_type),
      now,
      visit.machine.stock_checked_at,
    );
    if (reasons.length > 0) groups.today.push({ visit, reasons });
    else if (visit.plan.next_best_visit_date <= weekEnd) groups.soon.push(visit);
    else groups.fine.push(visit);
  }
  return groups;
}
