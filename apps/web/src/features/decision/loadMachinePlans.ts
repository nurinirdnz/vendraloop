import { fetchDecisionRecommendation } from "../../lib/api";
import {
  getSupabaseClient,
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

/** Plans that loaded, plus the names of machines whose plan could not be loaded. */
export interface MachinePlansResult {
  visits: MachineVisit[];
  /** Machine names (in the owner's order) whose plan failed, e.g. a server timeout. */
  failedMachines: string[];
}

/**
 * Loads every machine the owner has (RLS), reads each machine's recent sales
 * and open problems, then asks the server (`POST /api/v1/decision/recommend`)
 * for its restock plan. Sorted so the machine that needs a visit first is on top.
 * Used by both the Home "Next visit" card and the Shopping list.
 * One machine failing does not hide the others: its name is returned in
 * `failedMachines` so the screen can say which one is missing. Throws only when
 * the machine list cannot be read or every machine's plan failed.
 */
export async function loadMachinePlans(ownerId: string): Promise<MachinePlansResult> {
  return planMachines(ownerId, await listOwnerMachines());
}

/**
 * Same as `loadMachinePlans`, for machines the page has already loaded, so the
 * plan uses exactly the stock shown on screen and the machine list is not read
 * twice. Used by Fleet's "Today's route".
 */
export async function planMachines(
  ownerId: string,
  machines: readonly MachineWithSlots[],
): Promise<MachinePlansResult> {
  const accessToken = await readAccessToken();
  const withSlots = machines.filter((machine) => machine.slots.length > 0);
  const results = await Promise.allSettled(
    withSlots.map((machine) => planOneMachine(ownerId, machine, accessToken)),
  );
  const visits: MachineVisit[] = [];
  const failedMachines: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      visits.push(result.value);
    } else {
      failedMachines.push(withSlots[index].name);
    }
  });
  if (withSlots.length > 0 && visits.length === 0) {
    const firstFailure = results.find((result) => result.status === "rejected");
    throw firstFailure?.status === "rejected" ? firstFailure.reason : new Error("No plan loaded.");
  }
  visits.sort((first, second) =>
    first.plan.next_best_visit_date.localeCompare(second.plan.next_best_visit_date),
  );
  return { visits, failedMachines };
}

/**
 * Loads the live restock plan for one machine the page already has, using its
 * saved stock as it is now. Used by "Complete refill" to suggest how many of
 * each item to put in.
 */
export async function loadMachinePlan(
  ownerId: string,
  machine: MachineWithSlots,
): Promise<MachineVisit> {
  return planOneMachine(ownerId, machine, await readAccessToken());
}

/** Reads one machine's recent sales and open problems, then asks the server for its plan. */
async function planOneMachine(
  ownerId: string,
  machine: MachineWithSlots,
  accessToken: string | undefined,
): Promise<MachineVisit> {
  const [sales, issues] = await Promise.all([
    listRecentSales(machine.id, historyWindowStartIso()),
    listOpenHealthIssues(machine.id),
  ]);
  const plan = await fetchDecisionRecommendation(
    buildDecisionRequest(machine, ownerId, sales),
    undefined,
    accessToken,
  );
  return { machine, plan, issues };
}

/**
 * Returns the signed-in owner's Supabase access token, or undefined.
 * The server uses it to prove who owns the saved forecast log. Any failure
 * returns undefined so the restock plan still loads (the server does not
 * need sign-in to give advice).
 */
async function readAccessToken(): Promise<string | undefined> {
  const client = getSupabaseClient();
  if (!client) return undefined;
  try {
    const { data } = await client.auth.getSession();
    return data.session?.access_token ?? undefined;
  } catch {
    return undefined;
  }
}
