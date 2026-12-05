import { apiRequest } from "../../lib/api";
import { getSupabaseClient } from "../../lib/supabase";
import type { DexIngestResponse, RoutePlanResponse } from "../../types/api";
import { DEMO_MACHINES, DEPOT, SPARKLING_WATER_SKU } from "./demoFleet";

export const MIN_STOCK_PERCENT = 50;
export const FULL_STOCK_PERCENT = 100;

// The simulated depot has 72 bottles against 60 requested by the demo machines.
const FULL_DEPOT_STOCK_UNITS = 72;

/** Builds an official Waze deep link for turn-by-turn navigation to GPS coordinates. */
export function buildWazeUrl(lat: number, lng: number): string {
  const coords = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return `https://waze.com/ul?ll=${encodeURIComponent(coords)}&navigate=yes`;
}

/** Returns the active Supabase access token when an owner is signed in, or undefined for guests. */
async function readOptionalAccessToken(): Promise<string | undefined> {
  const client = getSupabaseClient();
  if (!client) return undefined;
  try {
    const { data, error } = await client.auth.getSession();
    if (error) return undefined;
    return data.session?.access_token ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Requests a combined refill + repair route plan from `/api/v1/ops/routes/plan`.
 * By default this is only a preview: nothing is saved, so moving the stock
 * slider never fills the Approval Inbox with copies. Pass `saveForApproval`
 * (signed-in owner, after tapping the send button) to save the plan once; the
 * server then closes the owner's older waiting plans.
 */
export async function requestDemoRoute(
  stockPercent: number,
  signal: AbortSignal,
  sampleAudits: Readonly<Record<string, DexIngestResponse>>,
  saveForApproval = false,
): Promise<RoutePlanResponse> {
  const stops = DEMO_MACHINES.map((machine) => {
    const audit = sampleAudits[machine.machine_id];
    if (!audit) return machine;

    // Use the largest detected repair risk for this visit and pack the first applicable part.
    return {
      ...machine,
      health_downtime_risk_rm: audit.detected_faults.reduce(
        (risk, fault) => Math.max(risk, fault.estimated_repair_risk_rm),
        0,
      ),
      recommended_spare_part: audit.detected_faults.find((fault) => fault.recommended_spare_part)
        ?.recommended_spare_part ?? null,
    };
  });

  const accessToken = await readOptionalAccessToken();

  return apiRequest<RoutePlanResponse>("/api/v1/ops/routes/plan", {
    method: "POST",
    body: {
      depot_lat: DEPOT.lat,
      depot_lng: DEPOT.lng,
      stops,
      warehouse_stock_by_sku: {
        [SPARKLING_WATER_SKU]: Math.floor((FULL_DEPOT_STOCK_UNITS * stockPercent) / FULL_STOCK_PERCENT),
      },
      save_for_approval: saveForApproval,
    },
    accessToken,
    signal,
  });
}
