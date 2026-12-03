import { fetchDecisionRecommendation } from "../../lib/api";
import {
  listOpenHealthIssues,
  listOwnerMachines,
  listRecentSales,
  type HealthIssueRow,
  type MachineWithSlots,
} from "../../lib/supabase";
import type { MachineDecisionSignal } from "../../types/api";
import { buildDecisionRequest, historyWindowStartIso } from "./nextVisit";

/** One machine's live plan: its saved slots, the server's restock plan, and open problems. */
export interface MachineVisit {
  machine: MachineWithSlots;
  plan: MachineDecisionSignal;
  issues: HealthIssueRow[];
}

/**
 * Loads every machine the owner has (RLS), reads each machine's recent sales
 * and open problems, then asks the server (`POST /api/v1/decision/recommend`)
 * for its restock plan. Sorted so the machine that needs a visit first is on top.
 * Used by both the Home "Next visit" card and the Shopping list.
 */
export async function loadMachinePlans(ownerId: string): Promise<MachineVisit[]> {
  const machines = await listOwnerMachines();
  const sinceIso = historyWindowStartIso();
  const visits = await Promise.all(
    machines
      .filter((machine) => machine.slots.length > 0)
      .map(async (machine) => {
        const [sales, issues] = await Promise.all([
          listRecentSales(machine.id, sinceIso),
          listOpenHealthIssues(machine.id),
        ]);
        const plan = await fetchDecisionRecommendation(
          buildDecisionRequest(machine, ownerId, sales),
        );
        return { machine, plan, issues };
      }),
  );
  return visits.sort((first, second) =>
    first.plan.next_best_visit_date.localeCompare(second.plan.next_best_visit_date),
  );
}
