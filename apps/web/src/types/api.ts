/** Shared TypeScript contracts aligned with FastAPI `/api/v1` schemas. */

export type ProductCategory =
  | "chilled_beverage"
  | "coffee_tea"
  | "ambient_snack"
  | "fresh_chilled";

export type InferenceMode = "cold_start_prior" | "calibrated_quantile_lgbm";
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
}

export interface MachineDecisionRequest {
  machine_id: string;
  machine_name: string;
  horizon_days: number;
  slots: SlotInput[];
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
