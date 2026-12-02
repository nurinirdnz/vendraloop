import { apiRequest } from "../../lib/api";
import type { DexIngestResponse, RoutePlanResponse } from "../../types/api";
import { DEMO_MACHINES, DEPOT, SPARKLING_WATER_SKU } from "./demoFleet";

export const MIN_STOCK_PERCENT = 50;
export const FULL_STOCK_PERCENT = 100;

// The simulated depot has 72 bottles against 60 requested by the demo machines.
const FULL_DEPOT_STOCK_UNITS = 72;

/** Builds a read-only route preview from demo stop signals and available depot stock. */
export function requestDemoRoute(
  stockPercent: number,
  signal: AbortSignal,
  sampleAudits: Readonly<Record<string, DexIngestResponse>>,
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

  return apiRequest<RoutePlanResponse>("/api/v1/ops/routes/plan", {
    method: "POST",
    body: {
      depot_lat: DEPOT.lat,
      depot_lng: DEPOT.lng,
      stops,
      warehouse_stock_by_sku: {
        [SPARKLING_WATER_SKU]: Math.floor((FULL_DEPOT_STOCK_UNITS * stockPercent) / FULL_STOCK_PERCENT),
      },
    },
    signal,
  });
}
