"""Typed contracts for the VendraLoop Intelligent Decision Engine."""

from __future__ import annotations

from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator

ProductCategory = Literal[
    "chilled_beverage",
    "coffee_tea",
    "ambient_snack",
    "fresh_chilled",
]

SlotInferenceMode = Literal["cold_start_prior", "calibrated_quantile_lgbm"]
InferenceMode = Literal["cold_start_prior", "hybrid", "calibrated_quantile_lgbm"]
VisitUrgency = Literal["low", "moderate", "high", "critical"]


class SlotInput(BaseModel):
    """Current inventory and unit-economic snapshot for one machine slot.

    Prices and costs are expressed in Malaysian Ringgit (RM). `history_days`
    and `recent_daily_sales` control whether the slot qualifies for trained ML
    inference or falls back to the Empirical-Bayes cold-start prior.
    """

    sku_code: str = Field(..., min_length=1, max_length=64)
    product_name: str = Field(..., min_length=1, max_length=120)
    category: ProductCategory = "chilled_beverage"
    capacity: int = Field(..., ge=1, le=200)
    current_stock: int = Field(..., ge=0, le=200)
    wholesale_cost_rm: float = Field(..., ge=0.0, le=100.0)
    retail_price_rm: float = Field(..., gt=0.0, le=200.0)
    observed_daily_sales_mean: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=200.0,
        description="Observed average units sold per day for this slot, if recorded.",
    )
    history_days: int = Field(
        default=0,
        ge=0,
        le=3650,
        description="Number of days of local transaction history for this slot.",
    )
    empty_earlier_flag: bool = Field(
        default=False,
        description="True when the slot ran out before end-of-day (right-censored demand).",
    )
    overage_cost_rm: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=100.0,
        description="Explicit per-unit holding/spoilage cost (RM). Uses configured ratio if omitted.",
    )
    recent_daily_sales: Optional[list[float]] = Field(
        default=None,
        max_length=14,
        description="Optional recent daily unit sales ordered oldest-to-newest (up to 14 days).",
    )

    @model_validator(mode="after")
    def validate_stock_and_economics(self) -> "SlotInput":
        """Ensure current stock does not exceed slot capacity."""
        if self.current_stock > self.capacity:
            raise ValueError("current_stock cannot exceed slot capacity.")
        return self


class MachineDecisionRequest(BaseModel):
    """Input payload for generating replenishment recommendations for one machine."""

    machine_id: str = Field(..., min_length=1, max_length=64)
    machine_name: str = Field(default="Unnamed Machine", min_length=1, max_length=120)
    horizon_days: int = Field(
        default=2,
        ge=1,
        le=14,
        description="Planning horizon in days for stockout risk and restock sizing.",
    )
    slots: list[SlotInput] = Field(..., min_length=1, max_length=80)
    owner_id: Optional[str] = Field(
        default=None,
        max_length=64,
        description=(
            "Deprecated and ignored by the server. Prediction logs are attributed "
            "only to the owner proven by the Authorization Bearer token."
        ),
    )
    reference_date: Optional[date] = Field(
        default=None,
        description="Optional YYYY-MM-DD reference date for deterministic forecasting and tests.",
    )


class SlotDecision(BaseModel):
    """Uncertainty-aware forecast and Newsvendor replenishment recommendation per slot."""

    sku_code: str
    product_name: str
    category: ProductCategory
    current_stock: int
    capacity: int
    pred_daily_p50: float = Field(..., description="Median expected demand (units/day).")
    pred_daily_p80: float = Field(..., description="80th percentile demand (units/day).")
    pred_daily_p90: float = Field(..., description="90th percentile demand (units/day).")
    target_service_alpha: float = Field(
        ...,
        ge=0.5,
        le=0.98,
        description="Newsvendor critical fractile c_u / (c_u + c_o).",
    )
    target_horizon_demand: float = Field(
        ...,
        ge=0.0,
        description="Demand target over the planning horizon at target_service_alpha (units).",
    )
    stockout_probability: float = Field(..., ge=0.0, le=1.0)
    expected_stockout_regret_rm: float = Field(..., ge=0.0)
    recommended_restock_qty: int = Field(..., ge=0)
    days_to_stockout: float = Field(..., ge=0.0)
    censoring_adjusted: bool
    slot_inference_mode: SlotInferenceMode = "cold_start_prior"


class MachineDecisionSignal(BaseModel):
    """Structured decision output consumed by UI screens and route optimisation."""

    machine_id: str
    machine_name: str
    model_version: str
    inference_mode: InferenceMode
    artefacts_loaded: bool
    horizon_days: int
    next_best_visit_date: str
    visit_urgency: VisitUrgency
    total_stockout_regret_rm: float = Field(..., ge=0.0)
    total_recommended_units: int = Field(..., ge=0)
    estimated_restock_cost_rm: float = Field(..., ge=0.0)
    estimated_gross_profit_rm: float = Field(..., ge=0.0)
    slot_decisions: list[SlotDecision]
    prediction_log_id: str
    inference_latency_ms: float = Field(..., ge=0.0)
    notice: str


class MonitoringSummary(BaseModel):
    """Live observability summary over recorded decision-engine inferences."""

    model_version: str
    artefacts_loaded: bool
    storage_backend: Literal["supabase", "in_memory"]
    total_predictions_logged: int
    cold_start_predictions: int
    ml_predictions: int
    avg_latency_ms: float
    actuals_backfilled_count: int
    live_mae_units: Optional[float] = None
    empirical_upper_coverage_p90: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class PolicyMetricSummary(BaseModel):
    """Chronological holdout accuracy metrics for one forecasting model or baseline."""

    mae: float = Field(..., ge=0.0)
    rmse: float = Field(..., ge=0.0)
    wape: float = Field(..., ge=0.0)
    pinball_p80: Optional[float] = Field(default=None, ge=0.0)
    pinball_p90: Optional[float] = Field(default=None, ge=0.0)
    empirical_coverage_p80: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    empirical_coverage_p90: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class CounterfactualReplayRow(BaseModel):
    """Simulated holdout inventory replay outcome for one replenishment policy."""

    policy_name: str
    visits_triggered: int = Field(..., ge=0)
    total_missed_units: float = Field(..., ge=0.0)
    stockout_days: int = Field(..., ge=0)
    simulated_total_cost_rm: float = Field(..., ge=0.0)


class EvaluationReportResponse(BaseModel):
    """Verified offline holdout metrics and counterfactual replay summary."""

    status: Literal["ready", "not_trained"]
    provenance: dict[str, str]
    split_dates: dict[str, str] = Field(default_factory=dict)
    baselines: dict[str, PolicyMetricSummary] = Field(default_factory=dict)
    model_metrics: Optional[PolicyMetricSummary] = None
    counterfactual_replay: list[CounterfactualReplayRow] = Field(default_factory=list)
    caveats: list[str] = Field(default_factory=list)


class ForecastSeriesPoint(BaseModel):
    """Single calendar-day point comparing observed sales, Naive MA-7, and VendraLoop."""

    date: str
    actual_units: float = Field(..., ge=0.0)
    naive_ma7: float = Field(..., ge=0.0)
    vendraloop_p50: float = Field(..., ge=0.0)
    vendraloop_p90: float = Field(..., ge=0.0)
    empty_earlier_flag: bool = False


class ForecastSeriesResponse(BaseModel):
    """Time-series comparison payload rendered on the Insights dashboard (Demo 1)."""

    machine_id: str
    sku_code: str
    is_sample: bool = True
    points: list[ForecastSeriesPoint]
