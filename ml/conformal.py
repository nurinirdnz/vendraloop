"""Split Conformal Quantile Calibration helpers (Phase 2 validation module).

Important statistical caveat: Finite-sample conformal coverage guarantees assume
exchangeable data. Because vending demand is time-dependent, any conformal
offset computed here must be evaluated empirically on a strict chronological
holdout split and reported with explicit temporal limitations.
"""

from __future__ import annotations

from typing import Sequence

import numpy as np


def compute_split_conformal_offset(
    y_true: Sequence[float],
    y_pred_upper: Sequence[float],
    alpha: float = 0.85,
) -> float:
    """Compute one-sided split-conformal residual offset on a calibration split.

    Positive residuals (`y_true - y_pred_upper > 0`) indicate under-coverage.
    Returns a non-negative additive offset in demand units.
    """
    true_arr = np.asarray(y_true, dtype=float)
    pred_arr = np.asarray(y_pred_upper, dtype=float)
    if true_arr.size == 0 or true_arr.shape != pred_arr.shape:
        raise ValueError("y_true and y_pred_upper must be non-empty arrays of identical length.")
    if not (0.50 <= alpha < 1.0):
        raise ValueError("alpha must be in [0.50, 1.0).")

    residuals = true_arr - pred_arr
    n = residuals.size
    level = min(1.0, np.ceil((n + 1) * alpha) / n)
    raw_offset = float(np.quantile(residuals, level))
    return round(max(0.0, raw_offset), 4)


def apply_conformal_adjustment(raw_upper_prediction: float, offset: float) -> float:
    """Add a calibrated non-negative offset to an upper quantile prediction."""
    return round(max(0.0, float(raw_upper_prediction) + max(0.0, float(offset))), 4)
