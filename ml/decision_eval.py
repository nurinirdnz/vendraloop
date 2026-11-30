"""Offline evaluation metrics and counterfactual inventory replay utilities.

Separates statistical forecast accuracy (MAE, RMSE, WAPE, Pinball Loss,
Empirical Coverage) from simulated operational replenishment outcomes so
decision-focused trade-offs remain transparent and verifiable.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import numpy as np


def mae(y_true: Sequence[float], y_pred: Sequence[float]) -> float:
    """Compute Mean Absolute Error in demand units."""
    t, p = np.asarray(y_true, dtype=float), np.asarray(y_pred, dtype=float)
    return float(np.mean(np.abs(t - p)))


def rmse(y_true: Sequence[float], y_pred: Sequence[float]) -> float:
    """Compute Root Mean Squared Error in demand units."""
    t, p = np.asarray(y_true, dtype=float), np.asarray(y_pred, dtype=float)
    return float(np.sqrt(np.mean((t - p) ** 2)))


def wape(y_true: Sequence[float], y_pred: Sequence[float]) -> float:
    """Compute Weighted Absolute Percentage Error (safe when daily sales equal zero).

    Preferred over MAPE for intermittent vending machine demand because zero
    daily observations make MAPE undefined.
    """
    t, p = np.asarray(y_true, dtype=float), np.asarray(y_pred, dtype=float)
    denom = float(np.sum(np.abs(t)))
    if denom == 0.0:
        return 0.0
    return float(np.sum(np.abs(t - p)) / denom)


def pinball_loss(y_true: Sequence[float], y_pred: Sequence[float], quantile: float) -> float:
    """Compute asymmetric quantile (pinball) loss at `quantile` in `(0, 1)`."""
    t, p = np.asarray(y_true, dtype=float), np.asarray(y_pred, dtype=float)
    diff = t - p
    return float(np.mean(np.maximum(quantile * diff, (quantile - 1.0) * diff)))


def empirical_upper_coverage(y_true: Sequence[float], y_pred_upper: Sequence[float]) -> float:
    """Return fraction of observations where `y_true <= y_pred_upper`."""
    t, u = np.asarray(y_true, dtype=float), np.asarray(y_pred_upper, dtype=float)
    return float(np.mean(t <= u))


@dataclass(frozen=True)
class ReplayOutcome:
    """Simulated operational outcome from replaying holdout demand under a policy.

    Note: Because public transaction datasets do not include real inventory
    counts, these numbers reflect controlled counterfactual simulation rather
    than observed field savings.
    """

    policy_name: str
    visits_triggered: int
    total_missed_units: float
    stockout_days: int
    simulated_total_cost_rm: float


def simulate_counterfactual_inventory_replay(
    policy_name: str,
    daily_actual_demand: Sequence[float],
    daily_target_stock: Sequence[float],
    slot_capacity: int = 20,
    margin_rm: float = 2.0,
    holding_cost_rm: float = 0.25,
    visit_cost_rm: float = 18.0,
) -> ReplayOutcome:
    """Replay untouched holdout demand through a simulated slot inventory loop."""
    stock = float(slot_capacity)
    visits = 0
    missed_units = 0.0
    stockout_days = 0
    total_cost_rm = 0.0

    for actual, target in zip(daily_actual_demand, daily_target_stock):
        bounded_target = min(float(slot_capacity), max(0.0, float(target)))
        if stock < bounded_target:
            stock = float(slot_capacity)
            visits += 1
            total_cost_rm += visit_cost_rm

        sold = min(stock, max(0.0, float(actual)))
        missed = max(0.0, float(actual) - sold)
        stock -= sold

        if missed > 0.0:
            missed_units += missed
            stockout_days += 1
            total_cost_rm += missed * margin_rm
        total_cost_rm += stock * holding_cost_rm

    return ReplayOutcome(
        policy_name=policy_name,
        visits_triggered=visits,
        total_missed_units=round(missed_units, 2),
        stockout_days=stockout_days,
        simulated_total_cost_rm=round(total_cost_rm, 2),
    )
