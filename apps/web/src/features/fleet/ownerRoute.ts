import { suggestionsBySlot } from "../machines/refill";
import { getSlotStatus } from "../machines/slotStatus";
import type { SlotDecision } from "../../types/api";
import { getSupabaseClient, type HealthIssueType, type MachineWithSlots } from "../../lib/supabase";

/** Customer report kinds that mean something at the machine needs fixing ("other" is only a message). */
const PROBLEM_REPORT_CATEGORIES = ["not_working", "item_stuck", "payment", "expired_damaged"] as const;
export type ProblemReportCategory = (typeof PROBLEM_REPORT_CATEGORIES)[number];

/** Repair problem severities that make a machine urgent. */
const URGENT_SEVERITIES: ReadonlySet<string> = new Set(["high", "critical"]);

/** How much each kind of need counts when choosing the first stop (bigger = more urgent). */
const URGENCY_WEIGHT = { urgentProblem: 3, otherProblem: 2, emptySlot: 2, lowSlot: 1 } as const;

/** Mean Earth radius (km), for straight-line distance between two map pins. */
const EARTH_RADIUS_KM = 6371;

/** One open repair problem or customer problem report at a machine. */
export interface OpenProblem {
  machineId: string;
  /** Repair problems use `issue`, customer reports use `report`. */
  kind: "issue" | "report";
  issueType?: HealthIssueType;
  reportCategory?: ProblemReportCategory;
  /** True for high/critical repair problems and machine-not-working / payment reports. */
  urgent: boolean;
}

/**
 * A product to bring for one machine. Normally the restock plan's amount (the
 * same number Home and the Restock list show); when that machine's plan is not
 * available, enough to fill its Low or Empty slot to full.
 */
export interface RefillItem {
  productName: string;
  selectionCode: string;
  items: number;
}

/** One machine on the route, in visiting order. */
export interface OwnerRouteStop {
  sequence: number;
  machineId: string;
  name: string;
  machineCode: string;
  locationName: string;
  lat: number;
  lng: number;
  refill: RefillItem[];
  /**
   * True when this machine's restock plan was not available, so `refill`
   * fills each Low or Empty slot to full instead of using the plan's amounts.
   */
  fillToFull: boolean;
  problems: OpenProblem[];
  /** Straight-line km from the previous stop (0 for the first stop). */
  legKm: number;
}

/** The whole route: stops in order, total straight-line km, and machines left out because they have no map pin. */
export interface OwnerRoute {
  stops: OwnerRouteStop[];
  totalKm: number;
  /** Machines that need a visit but are not on the map yet (no pin), so they cannot be placed in the order. */
  unpinnedNeedingVisit: number;
}

/** Straight-line distance in km between two points (haversine). */
export function straightLineKm(from: { lat: number; lng: number }, to: { lat: number; lng: number }): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

interface Candidate extends Omit<OwnerRouteStop, "sequence" | "legKm"> {
  urgency: number;
}

/**
 * The restock plan's slot amounts for each machine, keyed by machine id
 * (`SlotDecision.recommended_restock_qty`, the numbers Home and Restock show).
 */
export type PlannedRestock = ReadonlyMap<string, readonly SlotDecision[]>;

/**
 * What to bring for one machine:
 * - With its plan: every slot the plan says to restock, with the plan's amount
 *   (rounded, never more than fits), so the route matches Home and Restock.
 * - Without it: each Low or Empty slot filled to full (marked `fillToFull`).
 */
function refillFor(machine: MachineWithSlots, decisions: readonly SlotDecision[] | undefined): RefillItem[] {
  if (decisions) {
    const planned = suggestionsBySlot([...machine.slots], [...decisions]);
    return machine.slots.flatMap((slot) => {
      const items = Math.min(planned.get(slot.id) ?? 0, Math.max(0, slot.capacity - slot.current_stock));
      return items > 0 ? [{ productName: slot.product_name, selectionCode: slot.selection_code, items }] : [];
    });
  }
  return machine.slots.flatMap((slot) =>
    getSlotStatus(slot.current_stock, slot.capacity) === "healthy"
      ? []
      : [{ productName: slot.product_name, selectionCode: slot.selection_code, items: Math.max(0, slot.capacity - slot.current_stock) }],
  );
}

/**
 * Builds a simple visiting order from the owner's own data:
 * 1. A machine joins the route when it has something to bring (see
 *    `refillFor`) or an open repair problem or customer problem report.
 * 2. The first stop is the most urgent machine (urgent problems, then empty
 *    slots, then low slots); after that, always the nearest machine not yet visited.
 * No optimisation beyond that, and no money estimates: only the restock plan
 * (or real stock gaps without one), real open problems and straight-line distance.
 */
export function buildOwnerRoute(
  machines: readonly MachineWithSlots[],
  problems: readonly OpenProblem[],
  plans?: PlannedRestock,
): OwnerRoute {
  const candidates: Candidate[] = [];
  let unpinnedNeedingVisit = 0;

  for (const machine of machines) {
    if (machine.status === "archived") continue;
    const decisions = plans?.get(machine.id);
    const refill = refillFor(machine, decisions);
    let emptySlots = 0;
    let lowSlots = 0;
    for (const slot of machine.slots) {
      const status = getSlotStatus(slot.current_stock, slot.capacity);
      if (status === "empty") emptySlots += 1;
      else if (status === "low") lowSlots += 1;
    }
    const machineProblems = problems.filter((problem) => problem.machineId === machine.id);
    if (refill.length === 0 && machineProblems.length === 0) continue;

    if (machine.lat == null || machine.lng == null) {
      unpinnedNeedingVisit += 1;
      continue;
    }
    const urgentProblems = machineProblems.filter((problem) => problem.urgent).length;
    candidates.push({
      machineId: machine.id,
      name: machine.name,
      machineCode: machine.machine_code,
      locationName: machine.location_name,
      lat: machine.lat,
      lng: machine.lng,
      refill,
      fillToFull: decisions === undefined && refill.length > 0,
      problems: machineProblems,
      urgency:
        urgentProblems * URGENCY_WEIGHT.urgentProblem +
        (machineProblems.length - urgentProblems) * URGENCY_WEIGHT.otherProblem +
        emptySlots * URGENCY_WEIGHT.emptySlot +
        lowSlots * URGENCY_WEIGHT.lowSlot,
    });
  }

  const remaining = [...candidates].sort((a, b) => b.urgency - a.urgency || a.machineCode.localeCompare(b.machineCode));
  const stops: OwnerRouteStop[] = [];
  let totalKm = 0;
  let previous: Candidate | null = null;
  while (remaining.length > 0) {
    let index = 0;
    if (previous) {
      const from = previous;
      index = remaining.reduce(
        (best, candidate, i) => (straightLineKm(from, candidate) < straightLineKm(from, remaining[best]) ? i : best),
        0,
      );
    }
    const [next] = remaining.splice(index, 1);
    const legKm = previous ? straightLineKm(previous, next) : 0;
    totalKm += legKm;
    stops.push({
      sequence: stops.length + 1,
      machineId: next.machineId,
      name: next.name,
      machineCode: next.machineCode,
      locationName: next.locationName,
      lat: next.lat,
      lng: next.lng,
      refill: next.refill,
      fillToFull: next.fillToFull,
      problems: next.problems,
      legKm,
    });
    previous = next;
  }

  return { stops, totalKm, unpinnedNeedingVisit };
}

interface IssueRow {
  machine_id: string;
  issue_type: HealthIssueType;
  severity: string | null;
}

interface ReportRow {
  machine_id: string;
  category: string;
}

function isProblemCategory(category: string): category is ProblemReportCategory {
  return (PROBLEM_REPORT_CATEGORIES as readonly string[]).includes(category);
}

/**
 * Loads the signed-in owner's open repair problems and open customer problem
 * reports (RLS limits both to the owner). Throws when either cannot be read.
 */
export async function listOpenProblems(): Promise<OpenProblem[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");
  const [issues, reports] = await Promise.all([
    client.from("health_issues").select("machine_id, issue_type, severity").neq("status", "resolved").returns<IssueRow[]>(),
    client.from("customer_reports").select("machine_id, category").neq("status", "resolved").returns<ReportRow[]>(),
  ]);
  if (issues.error) throw new Error(issues.error.message);
  if (reports.error) throw new Error(reports.error.message);

  const fromIssues: OpenProblem[] = (issues.data ?? []).map((row) => ({
    machineId: row.machine_id,
    kind: "issue",
    issueType: row.issue_type,
    urgent: URGENT_SEVERITIES.has(row.severity ?? ""),
  }));
  const fromReports: OpenProblem[] = (reports.data ?? []).flatMap((row) =>
    isProblemCategory(row.category)
      ? [{
          machineId: row.machine_id,
          kind: "report" as const,
          reportCategory: row.category,
          urgent: row.category === "not_working" || row.category === "payment",
        }]
      : [],
  );
  return [...fromIssues, ...fromReports];
}
