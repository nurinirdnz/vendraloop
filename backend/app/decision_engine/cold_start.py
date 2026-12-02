"""Empirical-Bayes cold-start demand prior for low-history vending slots.

When a machine has fewer than `COLD_START_MIN_DAYS` of local history (or when
trained ML artefacts are not yet deployed), this module blends explicit
category-level priors with any local observations and widens upper quantiles
to reflect elevated cold-start uncertainty.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.schemas.decision import ProductCategory, SlotInferenceMode, SlotInput

# Explicit category-level daily unit priors (units/day) for cold-start fallback.
# These are documented operational priors, not fitted ML parameters.
CATEGORY_DAILY_PRIOR_UNITS: dict[ProductCategory, float] = {
    "chilled_beverage": 4.0,
    "coffee_tea": 3.5,
    "ambient_snack": 2.2,
    "fresh_chilled": 1.8,
}

# Prior pseudo-sample strength (days) controlling Empirical-Bayes shrinkage speed.
PRIOR_STRENGTH_DAYS = 7.0

# Multiplier applied to observed daily demand when a slot ran empty before end-of-day.
CENSORED_EMPTY_SLOT_UPLIFT = 1.25

# Quantile spread multipliers under cold-start uncertainty (wider when history_days == 0).
BASE_P80_MULTIPLIER = 1.35
BASE_P90_MULTIPLIER = 1.60
EXTRA_COLD_START_UNCERTAINTY = 0.20


@dataclass(frozen=True)
class QuantileForecast:
    """Monotonic daily demand quantiles (units/day) for one vending slot."""

    p50: float
    p80: float
    p90: float
    censoring_adjusted: bool
    slot_inference_mode: SlotInferenceMode = "cold_start_prior"


def enforce_monotonic_quantiles(p50: float, p80: float, p90: float) -> tuple[float, float, float]:
    """Guarantee non-negative monotonic ordering `0 <= p50 <= p80 <= p90`."""
    values = sorted(max(0.0, float(v)) for v in (p50, p80, p90))
    return (round(values[0], 3), round(values[1], 3), round(values[2], 3))


def estimate_cold_start_quantiles(slot: SlotInput) -> QuantileForecast:
    """Estimate daily demand quantiles using Empirical-Bayes shrinkage.

    Shrinks `slot.observed_daily_sales_mean` toward the category prior weighted
    by `slot.history_days`, adjusts upward if `slot.empty_earlier_flag` marks
    a right-censored day, and widens upper quantiles when local data is scarce.
    """
    prior_mean = CATEGORY_DAILY_PRIOR_UNITS[slot.category]
    n_days = float(slot.history_days)
    censoring_adjusted = False

    if slot.observed_daily_sales_mean is not None and n_days > 0.0:
        local_mean = slot.observed_daily_sales_mean
        if slot.empty_earlier_flag:
            local_mean *= CENSORED_EMPTY_SLOT_UPLIFT
            censoring_adjusted = True
        shrunk_mean = (n_days * local_mean + PRIOR_STRENGTH_DAYS * prior_mean) / (
            n_days + PRIOR_STRENGTH_DAYS
        )
    else:
        shrunk_mean = prior_mean
        if slot.empty_earlier_flag:
            shrunk_mean *= CENSORED_EMPTY_SLOT_UPLIFT
            censoring_adjusted = True

    # Widen uncertainty interval when local history is small.
    scarcity_factor = PRIOR_STRENGTH_DAYS / (n_days + PRIOR_STRENGTH_DAYS)
    p80_mult = BASE_P80_MULTIPLIER + (EXTRA_COLD_START_UNCERTAINTY * scarcity_factor)
    p90_mult = BASE_P90_MULTIPLIER + (EXTRA_COLD_START_UNCERTAINTY * scarcity_factor)

    p50, p80, p90 = enforce_monotonic_quantiles(
        shrunk_mean,
        shrunk_mean * p80_mult,
        shrunk_mean * p90_mult,
    )
    return QuantileForecast(
        p50=p50,
        p80=p80,
        p90=p90,
        censoring_adjusted=censoring_adjusted,
    )
