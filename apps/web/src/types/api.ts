/** Shared TypeScript contracts aligned with FastAPI `/api/v1` schemas. */

export type ProductCategory =
  | "chilled_beverage"
  | "coffee_tea"
  | "ambient_snack"
  | "fresh_chilled";

export type SlotInferenceMode = "cold_start_prior" | "calibrated_quantile_lgbm";
export type InferenceMode = SlotInferenceMode | "hybrid";
export type VisitUrgency = "low" | "moderate" | "high" | "critical";
export type ComponentStatus = "ready" | "unconfigured" | "degraded";

export interface HealthResponse {
  status: "ok";
  service: string;
  version: string;
  environment: string;
  timestamp_utc: string;
}

export interface ComponentCheck {
  status: ComponentStatus;
  detail: string;
}

export interface ReadinessResponse {
  status: "ready" | "degraded";
  service: string;
  version: string;
  checks: Record<string, ComponentCheck>;
}

export interface SlotInput {
  sku_code: string;
  product_name: string;
  category: ProductCategory;
  capacity: number;
  current_stock: number;
  wholesale_cost_rm: number;
  retail_price_rm: number;
  observed_daily_sales_mean?: number | null;
  history_days: number;
  empty_earlier_flag: boolean;
  recent_daily_sales?: number[] | null;
}

export interface MachineDecisionRequest {
  machine_id: string;
  machine_name: string;
  horizon_days: number;
  slots: SlotInput[];
  owner_id?: string | null;
  reference_date?: string | null;
}

export interface SlotDecision {
  sku_code: string;
  product_name: string;
  category: ProductCategory;
  current_stock: number;
  capacity: number;
  pred_daily_p50: number;
  pred_daily_p80: number;
  pred_daily_p90: number;
  target_service_alpha: number;
  target_horizon_demand: number;
  stockout_probability: number;
  expected_stockout_regret_rm: number;
  recommended_restock_qty: number;
  days_to_stockout: number;
  censoring_adjusted: boolean;
  slot_inference_mode?: SlotInferenceMode;
}

export interface MachineDecisionSignal {
  machine_id: string;
  machine_name: string;
  model_version: string;
  inference_mode: InferenceMode;
  artefacts_loaded: boolean;
  horizon_days: number;
  next_best_visit_date: string;
  visit_urgency: VisitUrgency;
  total_stockout_regret_rm: number;
  total_recommended_units: number;
  estimated_restock_cost_rm: number;
  estimated_gross_profit_rm: number;
  slot_decisions: SlotDecision[];
  prediction_log_id: string;
  inference_latency_ms: number;
  notice: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  message_ms: string;
  request_id: string;
  details: Array<{ field: string; issue: string }>;
}

/** Chronological holdout accuracy metrics for one forecasting model or baseline. */
export interface PolicyMetricSummary {
  mae: number;
  rmse: number;
  wape: number;
  pinball_p80?: number | null;
  pinball_p90?: number | null;
  empirical_coverage_p80?: number | null;
  empirical_coverage_p90?: number | null;
}

/** Simulated holdout inventory replay outcome for one replenishment policy. */
export interface CounterfactualReplayRow {
  policy_name: string;
  visits_triggered: number;
  total_missed_units: number;
  stockout_days: number;
  simulated_total_cost_rm: number;
}

/** Verified offline holdout metrics and counterfactual replay summary. */
export interface EvaluationReportResponse {
  status: "ready" | "not_trained";
  provenance: Record<string, string>;
  split_dates: Record<string, string>;
  baselines: Record<string, PolicyMetricSummary>;
  model_metrics?: PolicyMetricSummary | null;
  counterfactual_replay: CounterfactualReplayRow[];
  caveats: string[];
}

/** Single calendar-day point comparing observed sales, Naive MA-7, and VendraLoop. */
export interface ForecastSeriesPoint {
  date: string;
  actual_units: number;
  naive_ma7: number;
  vendraloop_p50: number;
  vendraloop_p90: number;
  empty_earlier_flag: boolean;
}

/** Time-series comparison payload rendered on the Insights dashboard (Demo 1). */
export interface ForecastSeriesResponse {
  machine_id: string;
  sku_code: string;
  is_sample: boolean;
  points: ForecastSeriesPoint[];
}

/** Result of evaluating a candidate operational action against spending policy. */
export interface ApprovalEvaluationResponse {
  plan_id: string;
  tier: "tier_1_auto" | "tier_2_owner_approval";
  auto_approved: boolean;
  policy_limit_rm: number;
  matched_rules: string[];
  owner_summary_en: string;
  owner_summary_ms: string;
}

/** Single slot record extracted from an EVA-DTS .DEX or CSV file. */
export interface ParsedDexSlot {
  selection_code: string;
  sku_code: string;
  price_rm: number;
  vends_since_reset: number;
  estimated_stock?: number | null;
}

/** Rule-based equipment fault alert mapped to spare parts and RM risk. */
export interface DetectedHealthFault {
  event_code: string;
  severity: "watch" | "warning" | "critical";
  summary_en: string;
  summary_ms: string;
  recommended_spare_part?: string | null;
  estimated_repair_risk_rm: number;
}

/** Structured result returned by POST /api/v1/ops/ingest/dex. */
export interface DexIngestResponse {
  machine_code: string;
  machine_name: string;
  file_format: "dex" | "csv";
  parsed_slots: ParsedDexSlot[];
  detected_faults: DetectedHealthFault[];
  warnings: string[];
  persisted: boolean;
  /** Slots whose stock was updated when saved; null/absent when no count was applied. */
  slots_updated?: number | null;
  /** File slot codes the chosen machine does not have, so they were not updated. */
  unmatched_slot_codes?: string[];
}

/** One ordered stop returned by the combined refill + repair route solver. */
export interface PlannedRouteStop {
  sequence: number;
  machine_id: string;
  machine_name: string;
  lat: number;
  lng: number;
  leg_km: number;
  action_type: "refill" | "repair" | "refill_and_repair";
  recommended_units: number;
  allocated_units_by_sku: Record<string, number>;
  is_bundled_repair: boolean;
  spare_parts: string[];
  stockout_regret_rm: number;
  health_downtime_risk_rm: number;
}

/** Summary of warehouse stock shortage allocation for one SKU (Demo 3). */
export interface ScarcityShortage {
  sku_code: string;
  requested: number;
  available: number;
  allocated_to_top_sites: string[];
}

/** Combined refill + repair route plan returned by POST /api/v1/ops/routes/plan. */
export interface RoutePlanResponse {
  ordered_stops: PlannedRouteStop[];
  total_distance_km: number;
  estimated_travel_cost_rm: number;
  estimated_stop_cost_rm: number;
  prevented_emergency_cost_rm: number;
  scarcity_shortages: ScarcityShortage[];
  approval_evaluation: ApprovalEvaluationResponse;
}

/** Owner 1-click Approve or Reject action for a Tier-2 operational plan. */
export interface ApprovalDecisionRequest {
  approval_id: string;
  decision: "approved" | "rejected";
  operator_note?: string | null;
}

/** Persisted approval decision result from POST /api/v1/ops/approvals/decide. */
export interface ApprovalDecisionResponse {
  approval_id: string;
  status: "approved" | "rejected";
  audit_logged: boolean;
}

/** Simulated operational outcome for one policy in the 4-way Shah Alam benchmark. */
export interface BenchmarkPolicyRow {
  policy_key: "fixed_3day" | "basic_30pct" | "separate_refill_repair" | "vendraloop_combined";
  policy_name: string;
  visits: number;
  total_distance_km: number;
  missed_sales_rm: number;
  emergency_repairs: number;
  total_cost_rm: number;
  automated_tasks_pct: number;
}

/** Explicitly labelled simulated 4-way Shah Alam fleet comparison (P1). */
export interface FleetBenchmarkResponse {
  provenance: "simulated_shah_alam_benchmark";
  disclaimer_en: string;
  disclaimer_ms: string;
  policies: BenchmarkPolicyRow[];
}
