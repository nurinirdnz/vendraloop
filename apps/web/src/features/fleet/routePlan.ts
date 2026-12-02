import { apiRequest } from "../../lib/api";
import type { RoutePlanResponse } from "../../types/api";
import { DEMO_MACHINES, DEPOT, SPARKLING_WATER_SKU } from "./demoFleet";

export const MIN_STOCK_PERCENT = 50;
export const FULL_STOCK_PERCENT = 100;

// The simulated depot has 72 bottles against 60 requested by the demo machines.
const FULL_DEPOT_STOCK_UNITS = 72;

/** Builds a read-only route preview from demo stop signals and available depot stock. */
export function requestDemoRoute(
  stockPercent: number,
  signal: AbortSignal,
): Promise<RoutePlanResponse> {
  return apiRequest<RoutePlanResponse>("/api/v1/ops/routes/plan", {
    method: "POST",
    body: {
      depot_lat: DEPOT.lat,
      depot_lng: DEPOT.lng,
      stops: DEMO_MACHINES,
      warehouse_stock_by_sku: {
        [SPARKLING_WATER_SKU]: Math.floor((FULL_DEPOT_STOCK_UNITS * stockPercent) / FULL_STOCK_PERCENT),
      },
    },
    signal,
  });
}
