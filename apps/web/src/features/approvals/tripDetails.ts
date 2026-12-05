import { DEMO_MACHINES } from "../fleet/demoFleet";

/** What the owner does at one machine on a saved trip. */
export type TripStopAction = "refill" | "repair" | "refill_and_repair";

/** One machine on a saved trip, in visiting order. */
export interface TripStop {
  sequence: number;
  machineId: string;
  machineName: string;
  action: TripStopAction;
  /** Items to bring for this machine (what the depot can give, else what was asked for). */
  items: number;
  spareParts: string[];
}

/** Where a saved trip's price comes from, read from `dispatch_plans.plan_payload`. */
export interface TripDetails {
  stops: TripStop[];
  distanceKm: number;
  /** Driving part of the price (RM). */
  travelCostRm: number;
  /** Fixed cost of all stops together (RM). */
  stopCostRm: number;
  /** True when every stop is one of the 20 sample Shah Alam machines. */
  isSample: boolean;
}

const DEMO_MACHINE_IDS: ReadonlySet<string> = new Set(DEMO_MACHINES.map((machine) => machine.machine_id));
const STOP_ACTIONS: readonly TripStopAction[] = ["refill", "repair", "refill_and_repair"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function sumItems(allocated: unknown): number | null {
  if (!isRecord(allocated)) return null;
  const counts = Object.values(allocated).filter(isAmount);
  return counts.length > 0 ? counts.reduce((total, count) => total + count, 0) : null;
}

function readStop(value: unknown): TripStop | null {
  if (!isRecord(value)) return null;
  const { sequence, machine_id, machine_name, action_type, recommended_units, spare_parts } = value;
  if (
    !isAmount(sequence)
    || typeof machine_id !== "string"
    || typeof machine_name !== "string"
    || !STOP_ACTIONS.includes(action_type as TripStopAction)
  ) {
    return null;
  }
  const isBundled = value.is_bundled_repair === true;
  return {
    sequence,
    machineId: machine_id,
    machineName: machine_name,
    action: isBundled ? "refill_and_repair" : (action_type as TripStopAction),
    items: sumItems(value.allocated_units_by_sku) ?? (isAmount(recommended_units) ? recommended_units : 0),
    spareParts: Array.isArray(spare_parts)
      ? spare_parts.filter((part): part is string => typeof part === "string" && part.length > 0)
      : [],
  };
}

/**
 * Reads the stops and price parts of a saved trip. Returns `null` when the
 * stored plan is missing or does not look like a route plan, so the inbox can
 * say the details are not available instead of showing zeros.
 */
export function parseTripDetails(payload: unknown): TripDetails | null {
  if (!isRecord(payload) || !Array.isArray(payload.ordered_stops)) return null;
  const { total_distance_km, estimated_travel_cost_rm, estimated_stop_cost_rm } = payload;
  if (!isAmount(total_distance_km) || !isAmount(estimated_travel_cost_rm) || !isAmount(estimated_stop_cost_rm)) {
    return null;
  }
  const stops = payload.ordered_stops.map(readStop);
  if (stops.some((stop) => stop === null)) return null;
  const ordered = (stops as TripStop[]).sort((first, second) => first.sequence - second.sequence);

  return {
    stops: ordered,
    distanceKm: total_distance_km,
    travelCostRm: estimated_travel_cost_rm,
    stopCostRm: estimated_stop_cost_rm,
    isSample: ordered.length > 0 && ordered.every((stop) => DEMO_MACHINE_IDS.has(stop.machineId)),
  };
}
