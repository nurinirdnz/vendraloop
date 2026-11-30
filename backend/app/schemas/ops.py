"""Typed integration contracts for operational backend modules (Phase 2 ready)."""

from __future__ import annotations

from typing import Literal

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


class RouteStopSignal(BaseModel):
    """Minimal per-machine decision signal required by the route optimiser."""

    machine_id: str = Field(..., min_length=1, max_length=64)
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    total_stockout_regret_rm: float = Field(..., ge=0.0)
    health_downtime_risk_rm: float = Field(default=0.0, ge=0.0)
    total_recommended_units: int = Field(..., ge=0)


class RoutePlanRequest(BaseModel):
    """Contract for combined refill + repair route planning (Phase 2 solver)."""

    depot_lat: float = Field(..., ge=-90.0, le=90.0)
    depot_lng: float = Field(..., ge=-180.0, le=180.0)
    vehicle_capacity_units: int = Field(default=320, ge=1, le=5000)
    stops: list[RouteStopSignal] = Field(..., min_length=1, max_length=100)
