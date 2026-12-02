"""Unit and integration tests for the Intelligent Decision Engine and ML prep."""

from __future__ import annotations

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.decision_engine.cold_start import QuantileForecast, estimate_cold_start_quantiles
from app.decision_engine.predictor import DecisionPredictor
from app.decision_engine.replenishment_policy import (
    calculate_restock_quantity,
    compute_critical_fractile,
    estimate_expected_shortage_units,
    resolve_overage_cost_rm,
    scale_horizon_quantiles,
)
from app.schemas.decision import SlotInput
from ml.conformal import apply_conformal_adjustment, compute_split_conformal_offset
from ml.decision_eval import mae, pinball_loss, wape
from ml.preprocess import add_leak_free_lag_features, build_daily_demand_panel, chronological_split


def test_critical_fractile_reflects_underage_vs_overage_economics() -> None:
    # High-margin drink (cu=2.40, co=0.30) should demand higher service quantile
    # than a perishable snack with higher overage risk (cu=1.50, co=1.00).
    drink_alpha = compute_critical_fractile(underage_cost_rm=2.40, overage_cost_rm=0.30)
    perishable_alpha = compute_critical_fractile(underage_cost_rm=1.50, overage_cost_rm=1.00)
    assert 0.85 <= drink_alpha <= 0.95
    assert 0.55 <= perishable_alpha <= 0.65
    assert drink_alpha > perishable_alpha


def test_restock_quantity_never_exceeds_capacity_or_goes_negative() -> None:
    assert calculate_restock_quantity(predicted_horizon_demand=50.0, current_stock=6, slot_capacity=20) == 14
    assert calculate_restock_quantity(predicted_horizon_demand=2.0, current_stock=10, slot_capacity=20) == 0
    assert calculate_restock_quantity(predicted_horizon_demand=8.2, current_stock=3, slot_capacity=20) == 6


def test_cold_start_quantiles_are_monotonic_and_lift_on_empty_earlier_flag() -> None:
    base_slot = SlotInput(
        sku_code="KOPI-01",
        product_name="Iced Coffee",
        category="coffee_tea",
        capacity=20,
        current_stock=2,
        wholesale_cost_rm=2.1,
        retail_price_rm=4.5,
        observed_daily_sales_mean=4.0,
        history_days=5,
        empty_earlier_flag=False,
    )
    censored_slot = base_slot.model_copy(update={"empty_earlier_flag": True})

    q_base = estimate_cold_start_quantiles(base_slot)
    q_censored = estimate_cold_start_quantiles(censored_slot)

    assert 0.0 <= q_base.p50 <= q_base.p80 <= q_base.p90
    assert 0.0 <= q_censored.p50 <= q_censored.p80 <= q_censored.p90
    assert q_censored.p50 > q_base.p50
    assert q_censored.censoring_adjusted is True


def test_decision_recommend_and_monitoring_endpoints_work_end_to_end(client: TestClient) -> None:
    payload = {
        "machine_id": "vm-shah-alam-01",
        "machine_name": "UiTM FSKM Block",
        "horizon_days": 2,
        "slots": [
            {
                "sku_code": "SKU-ICED-COFFEE",
                "product_name": "Iced Coffee",
                "category": "coffee_tea",
                "capacity": 20,
                "current_stock": 2,
                "wholesale_cost_rm": 2.1,
                "retail_price_rm": 4.5,
                "observed_daily_sales_mean": 5.0,
                "history_days": 4,
                "empty_earlier_flag": True,
            },
            {
                "sku_code": "SKU-MINERAL",
                "product_name": "Mineral Water 500ml",
                "category": "chilled_beverage",
                "capacity": 24,
                "current_stock": 20,
                "wholesale_cost_rm": 0.8,
                "retail_price_rm": 2.5,
                "observed_daily_sales_mean": 3.0,
                "history_days": 4,
                "empty_earlier_flag": False,
            },
        ],
    }
    rec_resp = client.post("/api/v1/decision/recommend", json=payload)
    assert rec_resp.status_code == 200
    body = rec_resp.json()
    assert body["inference_mode"] == "cold_start_prior"
    assert body["artefacts_loaded"] is False
    assert body["total_recommended_units"] > 0
    assert body["estimated_restock_cost_rm"] > 0
    assert body["visit_urgency"] in {"critical", "high", "moderate", "low"}

    mon_resp = client.get("/api/v1/decision/monitoring")
    assert mon_resp.status_code == 200
    mon = mon_resp.json()
    assert mon["storage_backend"] == "in_memory"
    assert mon["total_predictions_logged"] == 2
    assert mon["cold_start_predictions"] == 2


def test_ml_preprocess_zero_fills_days_and_prevents_target_leakage() -> None:
    raw = pd.DataFrame(
        {
            "machine_id": ["M1", "M1", "M1"],
            "sku_code": ["A", "A", "A"],
            "sale_date": ["2026-01-01", "2026-01-03", "2026-01-04"],
            "units_sold": [4, 6, 2],
        }
    )
    panel = build_daily_demand_panel(raw)
    # 2026-01-02 had no transaction and must be explicitly filled with 0.
    assert len(panel) == 4
    day_2_row = panel[panel["sale_date"] == pd.Timestamp("2026-01-02")]
    assert int(day_2_row["units_sold"].iloc[0]) == 0

    featured = add_leak_free_lag_features(panel)
    # lag_1d on day 3 (units=6) must equal day 2 (0), never day 3 itself.
    day_3_lag = featured[featured["sale_date"] == pd.Timestamp("2026-01-03")]["lag_1d"].iloc[0]
    assert day_3_lag == 0.0

    train_df, val_df, test_df = chronological_split(featured)
    assert len(train_df) + len(val_df) + len(test_df) == len(featured)


def test_conformal_and_evaluation_metrics_helpers() -> None:
    offset = compute_split_conformal_offset(
        y_true=[5.0, 7.0, 4.0, 10.0, 6.0],
        y_pred_upper=[5.0, 6.0, 5.0, 8.0, 6.0],
        alpha=0.80,
    )
    assert offset >= 0.0
    assert apply_conformal_adjustment(6.0, offset) >= 6.0
    assert wape([0.0, 4.0, 6.0], [1.0, 4.0, 5.0]) == pytest.approx(0.2, abs=1e-6)
    assert mae([2.0, 4.0], [3.0, 5.0]) == pytest.approx(1.0)
    assert pinball_loss([10.0], [8.0], quantile=0.9) == pytest.approx(1.8)


def test_critical_fractile_clamps_to_p90_and_uses_category_overage_costs() -> None:
    """Critical fractile never extrapolates above 0.90 and respects category spoilage ratios."""
    assert compute_critical_fractile(underage_cost_rm=10.0, overage_cost_rm=0.10) == 0.90
    assert compute_critical_fractile(underage_cost_rm=0.0, overage_cost_rm=0.50) == 0.50

    ambient = SlotInput(
        sku_code="SNACK-1",
        product_name="Chips",
        category="ambient_snack",
        capacity=20,
        current_stock=5,
        wholesale_cost_rm=2.0,
        retail_price_rm=3.5,
    )
    fresh = ambient.model_copy(update={"sku_code": "FRESH-1", "category": "fresh_chilled"})
    assert resolve_overage_cost_rm(ambient, 0.15) == pytest.approx(0.16)
    assert resolve_overage_cost_rm(fresh, 0.15) == pytest.approx(0.50)


def test_horizon_scaling_uses_sqrt_spread_and_piecewise_shortage_is_monotonic() -> None:
    """Multi-day spread scales with sqrt(H) and expected shortage decreases with stock."""
    daily = QuantileForecast(p50=4.0, p80=6.0, p90=8.0, censoring_adjusted=False)
    h_p50, h_p80, h_p90 = scale_horizon_quantiles(daily, horizon_days=4)
    # H=4 -> sqrt(4)=2 -> p50=16, p80=16+2*(2)=20, p90=16+2*(4)=24 (NOT 24 and 32!)
    assert h_p50 == pytest.approx(16.0)
    assert h_p80 == pytest.approx(20.0)
    assert h_p90 == pytest.approx(24.0)

    short_0 = estimate_expected_shortage_units(0, h_p50, h_p80, h_p90)
    short_16 = estimate_expected_shortage_units(16, h_p50, h_p80, h_p90)
    short_24 = estimate_expected_shortage_units(24, h_p50, h_p80, h_p90)
    short_40 = estimate_expected_shortage_units(40, h_p50, h_p80, h_p90)
    assert short_0 > short_16 > short_24 > short_40 == 0.0


def test_per_slot_hybrid_dispatch_and_ml_censoring_uplift() -> None:
    """Adding 1 brand-new slot keeps ML active on mature slots and reports hybrid mode."""

    class _ConstRegressor:
        def __init__(self, value: float) -> None:
            self._value = value

        def predict(self, x: pd.DataFrame) -> list[float]:
            return [self._value] * len(x)

    settings = Settings(app_env="test", cold_start_min_days=14)
    predictor = DecisionPredictor(settings=settings)
    predictor._models = {
        "p50": _ConstRegressor(4.0),
        "p80": _ConstRegressor(6.0),
        "p90": _ConstRegressor(8.0),
    }
    predictor._artefacts_loaded = True

    mature_normal = SlotInput(
        sku_code="MILO-240",
        product_name="Milo 240ml",
        category="chilled_beverage",
        capacity=20,
        current_stock=5,
        wholesale_cost_rm=1.8,
        retail_price_rm=3.5,
        history_days=30,
        recent_daily_sales=[3.0, 4.0, 5.0, 4.0, 3.0, 4.0, 5.0],
        empty_earlier_flag=False,
    )
    mature_censored = mature_normal.model_copy(
        update={"sku_code": "KOPI-01", "empty_earlier_flag": True}
    )
    brand_new = mature_normal.model_copy(
        update={"sku_code": "NEW-SKU", "history_days": 0, "recent_daily_sales": None}
    )

    forecasts, machine_mode = predictor.predict_slots([mature_normal, mature_censored, brand_new])
    assert machine_mode == "hybrid"
    assert forecasts[0].slot_inference_mode == "calibrated_quantile_lgbm"
    assert forecasts[1].slot_inference_mode == "calibrated_quantile_lgbm"
    assert forecasts[2].slot_inference_mode == "cold_start_prior"
    # Bounded 1.25x censoring uplift applied to mature_censored (4.0 * 1.25 = 5.0)
    assert forecasts[0].p50 == pytest.approx(4.0)
    assert forecasts[1].p50 == pytest.approx(5.0)
    assert forecasts[1].censoring_adjusted is True
