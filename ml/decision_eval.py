"""Offline evaluation metrics and counterfactual inventory replay utilities.

Separates statistical forecast accuracy (MAE, RMSE, WAPE, Pinball Loss,
Empirical Coverage) from simulated operational replenishment outcomes so
decision-focused trade-offs remain transparent and verifiable.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import numpy as np
import pandas as pd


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


def evaluate_policy_metrics(
    y_true: Sequence[float],
    y_p50: Sequence[float],
    y_p80: Sequence[float] | None = None,
    y_p90: Sequence[float] | None = None,
) -> dict[str, float | None]:
    """Compute statistical forecast accuracy metrics for one policy on a holdout split."""
    return {
        "mae": round(mae(y_true, y_p50), 4),
        "rmse": round(rmse(y_true, y_p50), 4),
        "wape": round(wape(y_true, y_p50), 4),
        "pinball_p80": round(pinball_loss(y_true, y_p80, quantile=0.80), 4)
        if y_p80 is not None
        else None,
        "pinball_p90": round(pinball_loss(y_true, y_p90, quantile=0.90), 4)
        if y_p90 is not None
        else None,
        "empirical_coverage_p80": round(empirical_upper_coverage(y_true, y_p80), 4)
        if y_p80 is not None
        else None,
        "empirical_coverage_p90": round(empirical_upper_coverage(y_true, y_p90), 4)
        if y_p90 is not None
        else None,
    }


def run_panel_counterfactual_replay(
    panel_df: pd.DataFrame,
    target_stock_series: Sequence[float],
    policy_name: str,
    slot_capacity: int = 20,
    margin_rm: float = 2.0,
    holding_cost_rm: float = 0.25,
    visit_cost_rm: float = 18.0,
) -> ReplayOutcome:
    """Replay each `(machine_id, sku_code)` holdout stream separately and sum outcomes.

    Simulating per slot avoids conflating independent product inventories across
    different machines or SKUs.
    """
    replay_df = panel_df[["machine_id", "sku_code", "sale_date", "units_sold"]].copy()
    replay_df["_target_stock"] = np.asarray(target_stock_series, dtype=float)
    replay_df = replay_df.sort_values(["machine_id", "sku_code", "sale_date"])

    total_visits = 0
    total_missed = 0.0
    total_stockout_days = 0
    total_cost_rm = 0.0

    for _, group in replay_df.groupby(["machine_id", "sku_code"], sort=False):
        outcome = simulate_counterfactual_inventory_replay(
            policy_name=policy_name,
            daily_actual_demand=group["units_sold"].tolist(),
            daily_target_stock=group["_target_stock"].tolist(),
            slot_capacity=slot_capacity,
            margin_rm=margin_rm,
            holding_cost_rm=holding_cost_rm,
            visit_cost_rm=visit_cost_rm,
        )
        total_visits += outcome.visits_triggered
        total_missed += outcome.total_missed_units
        total_stockout_days += outcome.stockout_days
        total_cost_rm += outcome.simulated_total_cost_rm

    return ReplayOutcome(
        policy_name=policy_name,
        visits_triggered=total_visits,
        total_missed_units=round(total_missed, 2),
        stockout_days=total_stockout_days,
        simulated_total_cost_rm=round(total_cost_rm, 2),
    )
