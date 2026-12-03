"""Typed bridge translating Decision Engine outputs into Operations route signals (VEN-32).

Keeps the Decision Engine (`backend/app/decision_engine/`) and Operations
Optimiser (`backend/app/ops/`) loosely coupled while guaranteeing a lossless,
validated handoff from `MachineDecisionSignal` (+ optional `DexIngestResponse`)
to `RouteStopSignal`.
"""

from __future__ import annotations

from app.schemas.decision import MachineDecisionSignal
from app.schemas.ops import DexIngestResponse, RouteStopSignal


def _extract_health_signal(
    dex_ingest: DexIngestResponse | None,
) -> tuple[float, str | None]:
    """Sum detected fault risk (RM) and select the highest-risk spare part from a DEX audit."""
    if dex_ingest is None or not dex_ingest.detected_faults:
        return 0.0, None

    total_risk_rm = round(
        sum(fault.estimated_repair_risk_rm for fault in dex_ingest.detected_faults),
        2,
    )
    faults_with_parts = [
        fault
        for fault in dex_ingest.detected_faults
        if fault.recommended_spare_part is not None
    ]
    if not faults_with_parts:
        return total_risk_rm, None

    highest_risk_fault = max(
        faults_with_parts,
        key=lambda fault: fault.estimated_repair_risk_rm,
    )
    return total_risk_rm, highest_risk_fault.recommended_spare_part


def build_route_stop_signal(
    decision_signal: MachineDecisionSignal,
    *,
    lat: float,
    lng: float,
    unit_margin_by_sku_rm: dict[str, float] | None = None,
    dex_ingest: DexIngestResponse | None = None,
    health_downtime_risk_rm: float | None = None,
    recommended_spare_part: str | None = None,
) -> RouteStopSignal:
    """Convert a `MachineDecisionSignal` and optional `.DEX` audit into a `RouteStopSignal`.

    Args:
        decision_signal: Output from `POST /api/v1/decision/recommend`.
        lat: Machine latitude in decimal degrees (`[-90, 90]`).
        lng: Machine longitude in decimal degrees (`[-180, 180]`).
        unit_margin_by_sku_rm: Optional per-SKU gross margin in RM used by the
            scarcity allocator (`retail_price_rm - wholesale_cost_rm`). Negative
            values are clamped to `0.0`.
        dex_ingest: Optional `POST /api/v1/ops/ingest/dex` response providing
            rule-based equipment faults and spare-part recommendations.
        health_downtime_risk_rm: Optional explicit RM downtime risk override.
            When omitted, derived from `dex_ingest.detected_faults` (or `0.0`).
        recommended_spare_part: Optional explicit spare-part label override.
            When omitted, derived from the highest-risk fault in `dex_ingest`.

    Returns:
        A validated `RouteStopSignal` ready for `POST /api/v1/ops/routes/plan`.
    """
    sku_demands: dict[str, int] = {}
    for slot in decision_signal.slot_decisions:
        if slot.recommended_restock_qty <= 0:
            continue
        sku_demands[slot.sku_code] = (
            sku_demands.get(slot.sku_code, 0) + slot.recommended_restock_qty
        )

    dex_risk_rm, dex_spare_part = _extract_health_signal(dex_ingest)
    resolved_health_risk_rm = (
        round(max(0.0, health_downtime_risk_rm), 2)
        if health_downtime_risk_rm is not None
        else dex_risk_rm
    )
    resolved_spare_part = (
        recommended_spare_part if recommended_spare_part is not None else dex_spare_part
    )

    sanitized_margins: dict[str, float] = {
        sku: round(max(0.0, margin_rm), 2)
        for sku, margin_rm in (unit_margin_by_sku_rm or {}).items()
    }

    return RouteStopSignal(
        machine_id=decision_signal.machine_id,
        machine_name=decision_signal.machine_name,
        lat=lat,
        lng=lng,
        total_stockout_regret_rm=decision_signal.total_stockout_regret_rm,
        health_downtime_risk_rm=resolved_health_risk_rm,
        total_recommended_units=decision_signal.total_recommended_units,
        recommended_spare_part=resolved_spare_part,
        sku_demands=sku_demands,
        unit_margin_by_sku_rm=sanitized_margins,
    )
