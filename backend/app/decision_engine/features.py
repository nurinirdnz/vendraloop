"""Shared leak-free temporal feature builder for offline training and live inference.

Single source of truth imported by both `ml/train.py` and
`backend/app/decision_engine/predictor.py` so training and serving always use
the exact same 8 features in identical order with zero target leakage.
"""

from __future__ import annotations

import math
from datetime import date
from typing import Sequence

import pandas as pd

FEATURE_COLUMNS: tuple[str, ...] = (
    "lag_1d",
    "lag_7d",
    "rolling_mean_7d",
    "rolling_std_7d",
    "day_of_week",
    "is_weekend",
    "dow_sin",
    "dow_cos",
)

ROLLING_WINDOW_DAYS = 7
DAYS_IN_WEEK = 7.0
WEEKEND_START_DOW = 5


def build_calendar_features(reference_date: date) -> tuple[float, float, float, float]:
    """Return cyclical and indicator calendar features for a prediction date.

    Args:
        reference_date: Calendar date `t` being forecasted (Monday = 0 .. Sunday = 6).

    Returns:
        Tuple of `(day_of_week, is_weekend, dow_sin, dow_cos)` as floats.
    """
    dow = reference_date.weekday()
    is_weekend = 1.0 if dow >= WEEKEND_START_DOW else 0.0
    angle = 2.0 * math.pi * dow / DAYS_IN_WEEK
    return (float(dow), is_weekend, math.sin(angle), math.cos(angle))


def _sample_std(values: Sequence[float]) -> float:
    """Compute sample standard deviation (ddof=1) matching pandas rolling std.

    Returns `0.0` when fewer than 2 observations exist.
    """
    n = len(values)
    if n < 2:
        return 0.0
    mean = sum(values) / n
    variance = sum((val - mean) ** 2 for val in values) / (n - 1)
    return math.sqrt(max(0.0, variance))


def build_temporal_feature_row(
    recent_daily_sales: Sequence[float] | None,
    fallback_daily_mean: float,
    reference_date: date | None = None,
) -> list[float]:
    """Build one 8-feature vector matching `FEATURE_COLUMNS` for live inference.

    Args:
        recent_daily_sales: Strictly historical daily unit sales ordered oldest
            to most recent (ending on day `t - 1`, never including day `t`).
        fallback_daily_mean: Non-negative daily demand estimate (units/day) used
            only when `recent_daily_sales` is not supplied by the caller.
        reference_date: Target forecast date `t`; defaults to today's date.

    Returns:
        Ordered list of 8 floats matching `FEATURE_COLUMNS`.
    """
    target_date = reference_date or date.today()
    day_of_week, is_weekend, dow_sin, dow_cos = build_calendar_features(target_date)

    if recent_daily_sales:
        cleaned = [max(0.0, float(val)) for val in recent_daily_sales]
        lag_1d = cleaned[-1]
        lag_7d = cleaned[-ROLLING_WINDOW_DAYS] if len(cleaned) >= ROLLING_WINDOW_DAYS else 0.0
        window = cleaned[-ROLLING_WINDOW_DAYS:]
        rolling_mean_7d = sum(window) / len(window)
        rolling_std_7d = _sample_std(window)
    else:
        safe_mean = max(0.0, float(fallback_daily_mean))
        lag_1d = safe_mean
        lag_7d = safe_mean
        rolling_mean_7d = safe_mean
        rolling_std_7d = 0.0

    return [
        lag_1d,
        lag_7d,
        rolling_mean_7d,
        rolling_std_7d,
        day_of_week,
        is_weekend,
        dow_sin,
        dow_cos,
    ]


def build_feature_dataframe(rows: Sequence[Sequence[float]]) -> pd.DataFrame:
    """Wrap one or more feature rows in a DataFrame with canonical column names.

    Supplying named columns avoids feature-name mismatch warnings in LightGBM
    and guarantees exact column ordering during inference.
    """
    return pd.DataFrame(rows, columns=list(FEATURE_COLUMNS))
