"""Pure Newsvendor critical-fractile replenishment calculation logic.

All calculations are deterministic, side-effect free, and expressed in explicit
units (units/day, days, and Malaysian Ringgit RM) so they can be verified
independently of HTTP routes, databases, or ML model artefacts.
"""

from __future__ import annotations

import math
from datetime import date, timedelta

from app.decision_engine.cold_start import QuantileForecast
from app.schemas.decision import ProductCategory, SlotDecision, SlotInput, VisitUrgency

MIN_SERVICE_ALPHA = 0.50
MAX_SERVICE_ALPHA = 0.90
MIN_DEMAND_FLOOR = 0.05
MAX_DAYS_TO_STOCKOUT = 30.0
MIN_OVERAGE_COST_RM = 0.10

# Category-aware default overage cost ratios (fraction of wholesale cost in RM).
CATEGORY_OVERAGE_COST_RATIO: dict[ProductCategory, float] = {
    "ambient_snack": 0.08,
    "chilled_beverage": 0.15,
    "coffee_tea": 0.15,
    "fresh_chilled": 0.25,
}


def resolve_overage_cost_rm(slot: SlotInput, default_overage_cost_ratio: float) -> float:
    """Resolve per-unit overage cost (RM) using explicit override or category ratio.

    Applies category-aware holding/spoilage ratios (`0.08` ambient, `0.25` fresh
    chilled, and `default_overage_cost_ratio` for standard drinks), floored at
    `MIN_OVERAGE_COST_RM` (`RM 0.10`).
    """
    if slot.overage_cost_rm is not None:
        return max(MIN_OVERAGE_COST_RM, float(slot.overage_cost_rm))
    ratio = CATEGORY_OVERAGE_COST_RATIO.get(slot.category, default_overage_cost_ratio)
    return max(MIN_OVERAGE_COST_RM, slot.wholesale_cost_rm * ratio)


def compute_critical_fractile(underage_cost_rm: float, overage_cost_rm: float) -> float:
    """Compute the Newsvendor critical fractile `c_u / (c_u + c_o)`.

    `underage_cost_rm` is lost profit per missed unit sale (RM).
    `overage_cost_rm` is holding/spoilage cost per excess unit (RM).
    Clamped to `[0.50, 0.90]` so replenishment never extrapolates past `P90`.
    """
    safe_cu = max(0.0, underage_cost_rm)
    safe_co = max(MIN_OVERAGE_COST_RM, overage_cost_rm)
    if safe_cu == 0.0:
        return MIN_SERVICE_ALPHA
    raw_alpha = safe_cu / (safe_cu + safe_co)
    return round(min(MAX_SERVICE_ALPHA, max(MIN_SERVICE_ALPHA, raw_alpha)), 4)


def scale_horizon_quantiles(
    forecast: QuantileForecast,
    horizon_days: int,
) -> tuple[float, float, float]:
    """Scale daily quantiles to a multi-day horizon using square-root spread scaling.

    Under independent-day demand variance scaling, the median scales linearly
    with `H` while upper-tail spread scales with `sqrt(H)`:
    `Q_{H, alpha} = H * P50 + sqrt(H) * (P_alpha - P50)`.
    """
    h = max(1, int(horizon_days))
    root_h = math.sqrt(h)
    horizon_p50 = h * forecast.p50
    horizon_p80 = horizon_p50 + root_h * max(0.0, forecast.p80 - forecast.p50)
    horizon_p90 = horizon_p50 + root_h * max(0.0, forecast.p90 - forecast.p50)
    return (round(horizon_p50, 3), round(horizon_p80, 3), round(horizon_p90, 3))


def interpolate_quantile_demand(
    p50: float,
    p80: float,
    p90: float,
    alpha: float,
) -> float:
    """Interpolate demand at service level `alpha` in `[0.50, 0.90]` without extrapolating past `P90`."""
    clamped = min(MAX_SERVICE_ALPHA, max(MIN_SERVICE_ALPHA, alpha))
    if clamped <= 0.50:
        return p50
    if clamped <= 0.80:
        ratio = (clamped - 0.50) / 0.30
        return p50 + ratio * max(0.0, p80 - p50)
    ratio = (clamped - 0.80) / 0.10
    return p80 + ratio * max(0.0, p90 - p80)


def _bin_expected_shortage(stock: float, low: float, high: float, prob_mass: float) -> float:
    """Compute `prob_mass * E[max(0, X - stock)]` for `X ~ Uniform(low, high)`."""
    if stock >= high:
        return 0.0
    if high <= low:
        return prob_mass * max(0.0, high - stock)
    if stock <= low:
        return prob_mass * (0.5 * (low + high) - stock)
    return prob_mass * ((high - stock) ** 2) / (2.0 * (high - low))


def estimate_expected_shortage_units(
    current_stock: int,
    horizon_p50: float,
    horizon_p80: float,
    horizon_p90: float,
) -> float:
    """Compute a piecewise-linear quantile-approximated expected shortage (units).

    Integrates `max(0, D_H - current_stock)` over the four quantile probability
    bins `[0, P50]` (50%), `[P50, P80]` (30%), `[P80, P90]` (10%), and a
    conservative upper tail `[P90, P90 + (P90 - P80)]` (10%). This is an explicit
    quantile-based risk proxy, not an exact parametric probability distribution.
    """
    stock = max(0.0, float(current_stock))
    p50 = max(0.0, horizon_p50)
    p80 = max(p50, horizon_p80)
    p90 = max(p80, horizon_p90)
    tail_high = p90 + max(0.0, p90 - p80)

    return (
        _bin_expected_shortage(stock, 0.0, p50, 0.50)
        + _bin_expected_shortage(stock, p50, p80, 0.30)
        + _bin_expected_shortage(stock, p80, p90, 0.10)
        + _bin_expected_shortage(stock, p90, tail_high, 0.10)
    )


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
    """Turn a slot's calibrated demand quantiles into a concrete restock decision.

    Combines category-aware overage cost, `[0.50, 0.90]` critical fractile,
    square-root multi-day spread scaling, and a piecewise-linear quantile RM
    shortage risk proxy bounded strictly by physical slot capacity.
    """
    gross_margin_rm = max(0.0, slot.retail_price_rm - slot.wholesale_cost_rm)
    overage_cost_rm = resolve_overage_cost_rm(slot, default_overage_cost_ratio)
    target_alpha = compute_critical_fractile(gross_margin_rm, overage_cost_rm)

    horizon_p50, horizon_p80, horizon_p90 = scale_horizon_quantiles(forecast, horizon_days)
    horizon_target = round(
        interpolate_quantile_demand(horizon_p50, horizon_p80, horizon_p90, target_alpha),
        2,
    )

    restock_qty = calculate_restock_quantity(
        predicted_horizon_demand=horizon_target,
        current_stock=slot.current_stock,
        slot_capacity=slot.capacity,
    )

    daily_target = interpolate_quantile_demand(
        forecast.p50,
        forecast.p80,
        forecast.p90,
        target_alpha,
    )
    effective_daily = max(MIN_DEMAND_FLOOR, daily_target)
    days_left = round(min(MAX_DAYS_TO_STOCKOUT, slot.current_stock / effective_daily), 2)

    stockout_prob = estimate_stockout_probability(
        current_stock=slot.current_stock,
        horizon_p50=horizon_p50,
        horizon_p80=horizon_p80,
        horizon_p90=horizon_p90,
    )

    # Piecewise-linear quantile-approximated RM shortage risk proxy (not an exact parametric integral).
    expected_shortage_units = estimate_expected_shortage_units(
        current_stock=slot.current_stock,
        horizon_p50=horizon_p50,
        horizon_p80=horizon_p80,
        horizon_p90=horizon_p90,
    )
    expected_regret_rm = round(expected_shortage_units * gross_margin_rm, 2)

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
        slot_inference_mode=forecast.slot_inference_mode,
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
