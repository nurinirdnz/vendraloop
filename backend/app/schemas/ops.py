"""Typed integration contracts for operational backend modules (Phase 2 ready)."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class ApprovalEvaluationRequest(BaseModel):
    """Input for risk-tiered operational approval evaluation."""

    plan_id: str = Field(..., min_length=1, max_length=64)
    action_type: Literal["routine_restock", "scarcity_po", "maintenance_bundle"]
    estimated_cost_rm: float = Field(..., ge=0.0)
    contains_warehouse_shortage: bool = False
    critical_health_flag: bool = False


class ApprovalEvaluationResponse(BaseModel):
    """Result of evaluating a candidate operational action against spending policy."""

    plan_id: str
    tier: Literal["tier_1_auto", "tier_2_owner_approval"]
    auto_approved: bool
    policy_limit_rm: float
    matched_rules: list[str]
    owner_summary_en: str
    owner_summary_ms: str


class DexIngestRequest(BaseModel):
    """Contract for EVA-DTS .DEX audit payload ingestion (Phase 2 parser)."""

    filename: str = Field(..., min_length=1, max_length=128)
    raw_content: str = Field(..., min_length=1, max_length=500_000)
    machine_id: Optional[str] = Field(default=None, max_length=64)
    persist: bool = False


class RouteStopSignal(BaseModel):
    """Per-machine decision and health signal consumed by the route optimiser."""

    machine_id: str = Field(..., min_length=1, max_length=64)
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    total_stockout_regret_rm: float = Field(..., ge=0.0)
    health_downtime_risk_rm: float = Field(default=0.0, ge=0.0)
    total_recommended_units: int = Field(..., ge=0)
    machine_name: str = Field(default="Unnamed Machine", max_length=120)
    recommended_spare_part: Optional[str] = Field(default=None, max_length=80)
    # At most one entry per slot (80 slots per machine), so one stop cannot carry huge maps.
    sku_demands: dict[str, int] = Field(default_factory=dict, max_length=80)
    unit_margin_by_sku_rm: dict[str, float] = Field(default_factory=dict, max_length=80)


class RoutePlanRequest(BaseModel):
    """Contract for combined refill + repair route planning (Phase 2 solver)."""

    depot_lat: float = Field(..., ge=-90.0, le=90.0)
    depot_lng: float = Field(..., ge=-180.0, le=180.0)
    vehicle_capacity_units: int = Field(default=320, ge=1, le=5000)
    stops: list[RouteStopSignal] = Field(..., min_length=1, max_length=100)
    warehouse_stock_by_sku: Optional[dict[str, int]] = None
    save_for_approval: bool = Field(
        default=False,
        description=(
            "Save this plan for the signed-in owner (approval inbox and history). "
            "False only previews the route, so moving the Fleet slider never saves copies. "
            "Saving needs every stop to be one of the owner's own machines."
        ),
    )


class ParsedDexSlot(BaseModel):
    """Single slot record extracted from an EVA-DTS .DEX or CSV file."""

    selection_code: str
    sku_code: str
    price_rm: float = Field(..., ge=0.0)
    vends_since_reset: int = Field(..., ge=0)
    estimated_stock: Optional[int] = Field(default=None, ge=0)


class DetectedHealthFault(BaseModel):
    """Rule-based equipment fault alert mapped to spare parts and RM risk."""

    event_code: str
    severity: Literal["watch", "warning", "critical"]
    summary_en: str
    summary_ms: str
    recommended_spare_part: Optional[str] = None
    estimated_repair_risk_rm: float = Field(default=0.0, ge=0.0)


class DexIngestResponse(BaseModel):
    """Structured result returned by POST /api/v1/ops/ingest/dex."""

    machine_code: str
    machine_name: str
    file_format: Literal["dex", "csv"]
    parsed_slots: list[ParsedDexSlot]
    detected_faults: list[DetectedHealthFault]
    warnings: list[str] = Field(default_factory=list)
    persisted: bool = False
    slots_updated: Optional[int] = Field(
        default=None,
        ge=0,
        description="Slots whose stock was updated from this file when saved; None when no count was applied.",
    )
    unmatched_slot_codes: list[str] = Field(
        default_factory=list,
        description="Slot codes in the file that the chosen machine does not have, so they were not updated.",
    )


class PlannedRouteStop(BaseModel):
    """One ordered stop returned by the combined refill + repair route solver."""

    sequence: int = Field(..., ge=1)
    machine_id: str
    machine_name: str
    lat: float
    lng: float
    leg_km: float = Field(..., ge=0.0)
    action_type: Literal["refill", "repair", "refill_and_repair"]
    recommended_units: int = Field(..., ge=0)
    allocated_units_by_sku: dict[str, int] = Field(default_factory=dict)
    is_bundled_repair: bool = False
    spare_parts: list[str] = Field(default_factory=list)
    stockout_regret_rm: float = Field(..., ge=0.0)
    health_downtime_risk_rm: float = Field(..., ge=0.0)


class ScarcityShortage(BaseModel):
    """Summary of warehouse stock shortage allocation for one SKU (Demo 3)."""

    sku_code: str
    requested: int = Field(..., ge=0)
    available: int = Field(..., ge=0)
    allocated_to_top_sites: list[str] = Field(default_factory=list)


class RoutePlanResponse(BaseModel):
    """Combined refill + repair route plan returned by POST /api/v1/ops/routes/plan."""

    ordered_stops: list[PlannedRouteStop]
    total_distance_km: float = Field(..., ge=0.0)
    estimated_travel_cost_rm: float = Field(..., ge=0.0)
    estimated_stop_cost_rm: float = Field(..., ge=0.0)
    prevented_emergency_cost_rm: float = Field(..., ge=0.0)
    scarcity_shortages: list[ScarcityShortage] = Field(default_factory=list)
    approval_evaluation: ApprovalEvaluationResponse


class ApprovalDecisionRequest(BaseModel):
    """Owner 1-click Approve or Reject action for a Tier-2 operational plan."""

    approval_id: str = Field(..., min_length=1, max_length=64)
    decision: Literal["approved", "rejected"]
    operator_note: Optional[str] = Field(default=None, max_length=300)


class ApprovalDecisionResponse(BaseModel):
    """Persisted approval decision result from POST /api/v1/ops/approvals/decide."""

    approval_id: str
    status: Literal["approved", "rejected"]
    audit_logged: bool


class BenchmarkPolicyRow(BaseModel):
    """Simulated operational outcome for one policy in the 4-way Shah Alam benchmark."""

    policy_key: Literal["fixed_3day", "basic_30pct", "separate_refill_repair", "vendraloop_combined"]
    policy_name: str
    visits: int = Field(..., ge=0)
    total_distance_km: float = Field(..., ge=0.0)
    missed_sales_rm: float = Field(..., ge=0.0)
    emergency_repairs: int = Field(..., ge=0)
    total_cost_rm: float = Field(..., ge=0.0)
    automated_tasks_pct: float = Field(..., ge=0.0, le=100.0)


class FleetBenchmarkResponse(BaseModel):
    """Explicitly labelled simulated 4-way Shah Alam fleet comparison (P1)."""

    provenance: Literal["simulated_shah_alam_benchmark"] = "simulated_shah_alam_benchmark"
    disclaimer_en: str
    disclaimer_ms: str
    policies: list[BenchmarkPolicyRow]
