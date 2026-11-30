"""Pure Newsvendor critical-fractile replenishment calculation logic.

All calculations are deterministic, side-effect free, and expressed in explicit
units (units/day, days, and Malaysian Ringgit RM) so they can be verified
independently of HTTP routes, databases, or ML model artefacts.
"""

from __future__ import annotations

import math
from datetime import date, timedelta

from app.decision_engine.cold_start import QuantileForecast
from app.schemas.decision import SlotDecision, SlotInput, VisitUrgency

MIN_SERVICE_ALPHA = 0.50
MAX_SERVICE_ALPHA = 0.95
MIN_DEMAND_FLOOR = 0.05
MAX_DAYS_TO_STOCKOUT = 30.0
MIN_OVERAGE_COST_RM = 0.10


def compute_critical_fractile(underage_cost_rm: float, overage_cost_rm: float) -> float:
    """Compute the Newsvendor critical fractile `c_u / (c_u + c_o)`.

    `underage_cost_rm` is lost profit per missed unit sale (RM).
    `overage_cost_rm` is holding/spoilage cost per excess unit (RM).
    The result is clamped to `[0.50, 0.95]` to prevent extreme stocking swings.
    """
    safe_cu = max(0.0, underage_cost_rm)
    safe_co = max(MIN_OVERAGE_COST_RM, overage_cost_rm)
    if safe_cu == 0.0:
        return MIN_SERVICE_ALPHA
    raw_alpha = safe_cu / (safe_cu + safe_co)
    return round(min(MAX_SERVICE_ALPHA, max(MIN_SERVICE_ALPHA, raw_alpha)), 4)


def interpolate_quantile_demand(forecast: QuantileForecast, alpha: float) -> float:
    """Interpolate daily demand (units/day) at service level `alpha` in `[0.50, 0.95]`."""
    if alpha <= 0.50:
        return forecast.p50
    if alpha <= 0.80:
        ratio = (alpha - 0.50) / 0.30
        return forecast.p50 + ratio * (forecast.p80 - forecast.p50)
    if alpha <= 0.90:
        ratio = (alpha - 0.80) / 0.10
        return forecast.p80 + ratio * (forecast.p90 - forecast.p80)
    # Conservative linear extension above P90 up to MAX_SERVICE_ALPHA (0.95).
    tail_slope = max(0.0, forecast.p90 - forecast.p80)
    return forecast.p90 + ((alpha - 0.90) / 0.10) * tail_slope


def calculate_restock_quantity(
    predicted_horizon_demand: float,
    current_stock: int,
    slot_capacity: int,
) -> int:
    """Calculate units needed over the horizon without exceeding slot capacity.

    `predicted_horizon_demand` and `current_stock` must share the same unit of
    measure. Result is always within `[0, max(0, slot_capacity - current_stock)]`.
    """
    required_units = max(0, math.ceil(predicted_horizon_demand) - current_stock)
    available_capacity = max(0, slot_capacity - current_stock)
    return min(required_units, available_capacity)


def estimate_stockout_probability(
    current_stock: int,
    horizon_p50: float,
    horizon_p80: float,
    horizon_p90: float,
) -> float:
    """Approximate probability that horizon demand exceeds `current_stock`."""
    if current_stock <= 0:
        return 0.98 if horizon_p50 > 0 else 0.50
    if current_stock >= horizon_p90 and horizon_p90 > 0:
        return round(max(0.02, 0.10 * (horizon_p90 / max(current_stock, 1))), 3)
    if current_stock >= horizon_p80:
        span = max(0.01, horizon_p90 - horizon_p80)
        frac = min(1.0, max(0.0, (current_stock - horizon_p80) / span))
        return round(0.20 - 0.10 * frac, 3)
    if current_stock >= horizon_p50:
        span = max(0.01, horizon_p80 - horizon_p50)
        frac = min(1.0, max(0.0, (current_stock - horizon_p50) / span))
        return round(0.50 - 0.30 * frac, 3)
    deficit_ratio = (horizon_p50 - current_stock) / max(horizon_p50, 0.01)
    return round(min(0.98, 0.50 + 0.45 * deficit_ratio), 3)


def evaluate_slot_replenishment(
    slot: SlotInput,
    forecast: QuantileForecast,
    horizon_days: int,
    default_overage_cost_ratio: float,
) -> SlotDecision:
    """Turn a slot's calibrated demand quantiles into a concrete restock decision."""
    gross_margin_rm = max(0.0, slot.retail_price_rm - slot.wholesale_cost_rm)
    overage_cost_rm = (
        slot.overage_cost_rm
        if slot.overage_cost_rm is not None
        else max(MIN_OVERAGE_COST_RM, slot.wholesale_cost_rm * default_overage_cost_ratio)
    )
    target_alpha = compute_critical_fractile(gross_margin_rm, overage_cost_rm)

    daily_target = interpolate_quantile_demand(forecast, target_alpha)
    horizon_target = round(daily_target * horizon_days, 2)
    horizon_p50 = forecast.p50 * horizon_days
    horizon_p80 = forecast.p80 * horizon_days
    horizon_p90 = forecast.p90 * horizon_days

    restock_qty = calculate_restock_quantity(
        predicted_horizon_demand=horizon_target,
        current_stock=slot.current_stock,
        slot_capacity=slot.capacity,
    )

    effective_daily = max(MIN_DEMAND_FLOOR, daily_target)
    days_left = round(min(MAX_DAYS_TO_STOCKOUT, slot.current_stock / effective_daily), 2)

    stockout_prob = estimate_stockout_probability(
        current_stock=slot.current_stock,
        horizon_p50=horizon_p50,
        horizon_p80=horizon_p80,
        horizon_p90=horizon_p90,
    )

    # Expected shortage uses target upper demand minus current stock weighted by margin.
    expected_shortage_units = max(0.0, horizon_target - slot.current_stock)
    expected_regret_rm = round(expected_shortage_units * gross_margin_rm * stockout_prob, 2)

    return SlotDecision(
        sku_code=slot.sku_code,
        product_name=slot.product_name,
        category=slot.category,
        current_stock=slot.current_stock,
        capacity=slot.capacity,
        pred_daily_p50=forecast.p50,
        pred_daily_p80=forecast.p80,
        pred_daily_p90=forecast.p90,
        target_service_alpha=target_alpha,
        target_horizon_demand=horizon_target,
        stockout_probability=stockout_prob,
        expected_stockout_regret_rm=expected_regret_rm,
        recommended_restock_qty=restock_qty,
        days_to_stockout=days_left,
        censoring_adjusted=forecast.censoring_adjusted,
    )


def determine_next_visit(
    slot_decisions: list[SlotDecision],
    reference_date: date | None = None,
) -> tuple[str, VisitUrgency]:
    """Derive the machine's next recommended visit date and urgency tier.

    Uses the minimum projected days-to-stockout across all slots that have
    non-zero expected demand.
    """
    today = reference_date or date.today()
    min_days = min((s.days_to_stockout for s in slot_decisions), default=MAX_DAYS_TO_STOCKOUT)

    if min_days <= 0.5:
        return (today.isoformat(), "critical")
    if min_days <= 1.5:
        return ((today + timedelta(days=1)).isoformat(), "high")
    if min_days <= 3.0:
        return ((today + timedelta(days=int(math.floor(min_days)))).isoformat(), "moderate")
    visit_offset = min(7, int(math.floor(min_days)))
    return ((today + timedelta(days=visit_offset)).isoformat(), "low")
