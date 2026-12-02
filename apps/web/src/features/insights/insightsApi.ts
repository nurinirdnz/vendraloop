import { apiRequest } from "../../lib/api";
import type {
  EvaluationReportResponse,
  FleetBenchmarkResponse,
  ForecastSeriesResponse,
} from "../../types/api";

export interface DecisionMonitoring {
  model_version: string;
  artefacts_loaded: boolean;
  storage_backend: "supabase" | "in_memory";
  total_predictions_logged: number;
  cold_start_predictions: number;
  ml_predictions: number;
  avg_latency_ms: number;
  actuals_backfilled_count: number;
  live_mae_units?: number | null;
  empirical_upper_coverage_p90?: number | null;
}

/** Gets the documented Demo 1 sales and forecast series for UiTM FSKM #04. */
export function fetchDemoForecast(signal: AbortSignal): Promise<ForecastSeriesResponse> {
  return apiRequest("/api/v1/decision/forecast-series/VM-04/SKU-ICED-COFFEE", { signal });
}

/** Gets the published holdout report and separately labelled simulated replay. */
export function fetchModelEvaluation(signal: AbortSignal): Promise<EvaluationReportResponse> {
  return apiRequest("/api/v1/decision/evaluation", { signal });
}

/** Gets prediction counts, inference modes and measured latency from the running API. */
export function fetchDecisionMonitoring(signal: AbortSignal): Promise<DecisionMonitoring> {
  return apiRequest("/api/v1/decision/monitoring", { signal });
}

/** Gets the Shah Alam simulated fleet benchmark when the ops endpoint is available. */
export function fetchFleetBenchmark(signal: AbortSignal): Promise<FleetBenchmarkResponse> {
  return apiRequest("/api/v1/ops/benchmark", { signal });
}
