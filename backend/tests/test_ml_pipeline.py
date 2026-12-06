"""Unit tests for VEN-12 shared temporal feature builder and Kaggle preprocessing.

Verifies:
1. Kaggle Central NJ column normalisation handles raw headers and invalid rows.
2. Daily demand panel fills every missing operating day with 0.0.
3. Strict shift(1) feature engineering has zero target leakage from day t or future days.
4. Offline (`ml/preprocess.py`) and online (`features.py`) feature builders produce
   identical 8-feature values in identical column order.
5. `ml/train.py` and `DecisionPredictor` consume the exact same 8 `FEATURE_COLUMNS`.
"""

from __future__ import annotations

import math
import sys
from datetime import date
from pathlib import Path
from typing import Sequence

import pandas as pd
import pytest

_REPO_ROOT = Path(__file__).resolve().parents[2]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from app.core.config import Settings
from app.decision_engine.features import (
    FEATURE_COLUMNS,
    build_temporal_feature_row,
)
from app.decision_engine.predictor import DecisionPredictor
from app.schemas.decision import SlotInput
from ml.preprocess import (
    add_leak_free_lag_features,
    build_daily_demand_panel,
    normalize_kaggle_transactions,
)
from ml.train import FEATURE_COLUMNS as TRAIN_FEATURE_COLUMNS


class _RecordingRegressor:
    """Stub quantile regressor that records the exact DataFrame columns passed to predict()."""

    def __init__(self, constant_prediction: float) -> None:
        self._constant = constant_prediction
        self.received_columns: list[str] = []
        self.received_rows: list[list[float]] = []

    def predict(self, x: pd.DataFrame) -> Sequence[float]:
        self.received_columns = list(x.columns)
        self.received_rows = x.values.tolist()
        return [self._constant] * len(x)


def test_normalize_kaggle_transactions_maps_raw_headers_and_drops_bad_rows() -> None:
    """Raw Kaggle Central NJ columns convert cleanly into VendraLoop canonical schema."""
    raw = pd.DataFrame(
        {
            "Device ID": ["  VM-NJ-01 ", "VM-NJ-01", "", "VM-NJ-02"],
            "Product": ["Coca Cola 330ml", "Coca Cola 330ml", "Pepsi", "Water"],
            "TransDate": ["2022-01-01", "not-a-date", "2022-01-02", "2022-01-03"],
            "RQty": [2, 5, 1, -3],
        }
    )
    cleaned = normalize_kaggle_transactions(raw)
    assert list(cleaned.columns) == ["machine_id", "sku_code", "sale_date", "units_sold"]
    assert len(cleaned) == 2
    assert cleaned.iloc[0]["machine_id"] == "VM-NJ-01"
    assert cleaned.iloc[0]["units_sold"] == 2.0
    # Negative quantities are clipped to 0.0
    assert cleaned.iloc[1]["units_sold"] == 0.0


def test_daily_demand_panel_zero_fills_missing_dates() -> None:
    """Operating days without sales are explicitly filled with 0.0 per (machine, sku)."""
    raw = pd.DataFrame(
        {
            "Device ID": ["M1", "M1"],
            "Product": ["MILO", "MILO"],
            "TransDate": ["2026-11-01", "2026-11-05"],
            "RQty": [4, 2],
        }
    )
    panel = build_daily_demand_panel(raw)
    assert len(panel) == 5
    assert panel["units_sold"].tolist() == [4.0, 0.0, 0.0, 0.0, 2.0]


def test_lag_features_have_zero_target_leakage() -> None:
    """Changing units_sold on day t or t+1 must not alter any feature on day t."""
    base_df = pd.DataFrame(
        {
            "machine_id": ["M1"] * 10,
            "sku_code": ["SKU1"] * 10,
            "sale_date": pd.date_range("2026-11-01", periods=10, freq="D"),
            "units_sold": [2.0, 3.0, 1.0, 4.0, 5.0, 0.0, 2.0, 6.0, 3.0, 1.0],
        }
    )
    mutated_df = base_df.copy()
    # Spike day index 8 (day t) and day index 9 (day t+1)
    mutated_df.loc[8, "units_sold"] = 999.0
    mutated_df.loc[9, "units_sold"] = 500.0

    base_feat = add_leak_free_lag_features(base_df)
    mutated_feat = add_leak_free_lag_features(mutated_df)

    cols = list(FEATURE_COLUMNS)
    assert base_feat.loc[8, cols].tolist() == pytest.approx(mutated_feat.loc[8, cols].tolist())


def test_offline_and_online_feature_builders_match_exactly() -> None:
    """Offline preprocess.py and online features.py emit identical 8 floats for day t."""
    sales = [2.0, 0.0, 5.0, 3.0, 1.0, 4.0, 6.0, 2.0, 7.0, 3.0]
    panel = pd.DataFrame(
        {
            "machine_id": ["M1"] * len(sales),
            "sku_code": ["MILO-240"] * len(sales),
            "sale_date": pd.date_range("2026-11-01", periods=len(sales), freq="D"),
            "units_sold": sales,
        }
    )
    featured = add_leak_free_lag_features(panel)

    # Check day index 8 (2026-11-09) using strictly prior days sales[:8]
    target_idx = 8
    target_date = featured.loc[target_idx, "sale_date"].date()
    offline_row = [float(featured.loc[target_idx, col]) for col in FEATURE_COLUMNS]
    online_row = build_temporal_feature_row(
        recent_daily_sales=sales[:target_idx],
        fallback_daily_mean=99.0,  # ignored when recent_daily_sales is present
        reference_date=target_date,
    )

    assert len(online_row) == 8
    for off_val, on_val in zip(offline_row, online_row):
        assert math.isclose(off_val, on_val, rel_tol=1e-9, abs_tol=1e-9)


def test_train_and_predictor_share_identical_feature_columns() -> None:
    """ml/train.py and DecisionPredictor consume the exact same 8 columns in order."""
    assert tuple(TRAIN_FEATURE_COLUMNS) == FEATURE_COLUMNS

    # This test checks the model wiring, so the busy-slot guard is lifted out of the way.
    settings = Settings(app_env="test", cold_start_min_days=14, model_max_recent_daily_mean=100.0)
    predictor = DecisionPredictor(settings=settings)
    stub_p50 = _RecordingRegressor(3.0)
    stub_p80 = _RecordingRegressor(5.0)
    stub_p90 = _RecordingRegressor(7.0)
    predictor._models = {"p50": stub_p50, "p80": stub_p80, "p90": stub_p90}
    predictor._artefacts_loaded = True

    slot = SlotInput(
        slot_code="A1",
        sku_code="MILO-240",
        product_name="Milo 240ml",
        current_stock=4,
        capacity=20,
        wholesale_cost_rm=1.80,
        retail_price_rm=3.50,
        history_days=21,
        recent_daily_sales=[2.0, 3.0, 1.0, 4.0, 5.0, 2.0, 3.0],
    )
    forecasts, mode = predictor.predict_slots([slot], reference_date=date(2026, 12, 2))

    assert mode == "calibrated_quantile_lgbm"
    assert len(forecasts) == 1
    assert stub_p50.received_columns == list(FEATURE_COLUMNS)
    assert stub_p80.received_columns == list(FEATURE_COLUMNS)
    assert stub_p90.received_columns == list(FEATURE_COLUMNS)
    assert len(stub_p50.received_rows[0]) == 8


def test_trained_joblib_artefacts_under_2mb_and_load_cleanly_for_live_inference() -> None:
    """Real trained LightGBM artefacts stay under 2 MB and serve monotonic predictions."""
    artifacts_dir = _REPO_ROOT / "ml" / "artifacts"
    joblib_files = [
        artifacts_dir / "lgbm_p50.joblib",
        artifacts_dir / "lgbm_p80.joblib",
        artifacts_dir / "lgbm_p90.joblib",
    ]
    for path in joblib_files:
        assert path.exists(), f"Missing trained artefact: {path}"

    total_bytes = sum(path.stat().st_size for path in joblib_files)
    assert total_bytes < 2 * 1024 * 1024

    # Checks the real model files load and answer, so the busy-slot guard is lifted out of the way.
    settings = Settings(app_env="test", model_artifacts_dir=str(artifacts_dir), model_max_recent_daily_mean=100.0)
    predictor = DecisionPredictor(settings=settings)
    assert predictor.load_artefacts() is True

    slot = SlotInput(
        sku_code="MILO-240",
        product_name="Milo 240ml",
        category="chilled_beverage",
        capacity=20,
        current_stock=4,
        wholesale_cost_rm=1.80,
        retail_price_rm=3.50,
        history_days=30,
        recent_daily_sales=[1.0, 2.0, 0.0, 3.0, 2.0, 1.0, 2.0],
    )
    forecasts, mode = predictor.predict_slots([slot], reference_date=date(2026, 12, 2))
    assert mode == "calibrated_quantile_lgbm"
    assert len(forecasts) == 1
    q = forecasts[0]
    assert 0.0 <= q.p50 <= q.p80 <= q.p90


def test_evaluation_report_matches_api_schema_and_strict_chronological_splits() -> None:
    """Exported evaluation_report.json validates against EvaluationReportResponse."""
    import json

    from app.schemas.decision import EvaluationReportResponse

    report_path = _REPO_ROOT / "ml" / "artifacts" / "evaluation_report.json"
    assert report_path.exists()
    parsed = EvaluationReportResponse.model_validate(
        json.loads(report_path.read_text(encoding="utf-8"))
    )
    assert parsed.status == "ready"
    assert set(parsed.baselines.keys()) == {
        "seasonal_naive_7d",
        "moving_average_7d",
        "lgbm_mse_point",
    }
    assert parsed.model_metrics is not None
    assert len(parsed.counterfactual_replay) == 4
    assert parsed.split_dates["train_end"] < parsed.split_dates["val_start"]
    assert parsed.split_dates["val_end"] < parsed.split_dates["test_start"]


def test_corrupt_joblib_artefacts_fall_back_safely_to_cold_start(tmp_path: Path) -> None:
    """Corrupt .joblib files never crash startup; predictor falls back to cold_start_prior."""
    for name in ("lgbm_p50.joblib", "lgbm_p80.joblib", "lgbm_p90.joblib"):
        (tmp_path / name).write_bytes(b"not-a-valid-joblib-payload")

    settings = Settings(app_env="test", model_artifacts_dir=str(tmp_path))
    predictor = DecisionPredictor(settings=settings)
    assert predictor.load_artefacts() is False
    assert predictor.artefacts_loaded is False
    assert "cold-start" in predictor.load_status_detail.lower()

    slot = SlotInput(
        sku_code="MILO-240",
        product_name="Milo 240ml",
        category="chilled_beverage",
        capacity=20,
        current_stock=4,
        wholesale_cost_rm=1.80,
        retail_price_rm=3.50,
        history_days=30,
        recent_daily_sales=None,
    )
    forecasts, mode = predictor.predict_slots([slot], reference_date=date(2026, 12, 2))
    assert mode == "cold_start_prior"
    assert forecasts[0].slot_inference_mode == "cold_start_prior"
    assert 0.0 <= forecasts[0].p50 <= forecasts[0].p80 <= forecasts[0].p90


def test_chronological_split_has_strictly_non_overlapping_dates() -> None:
    """Train, validation, and test splits are strictly ordered with zero date overlap."""
    from ml.preprocess import chronological_split

    df = pd.DataFrame(
        {
            "machine_id": ["M1"] * 30,
            "sku_code": ["SKU1"] * 30,
            "sale_date": pd.date_range("2026-01-01", periods=30, freq="D"),
            "units_sold": [float(i % 5) for i in range(30)],
        }
    )
    train_df, val_df, test_df = chronological_split(df, train_ratio=0.60, val_ratio=0.20)
    train_dates = set(train_df["sale_date"])
    val_dates = set(val_df["sale_date"])
    test_dates = set(test_df["sale_date"])

    assert train_dates.isdisjoint(val_dates)
    assert val_dates.isdisjoint(test_dates)
    assert train_dates.isdisjoint(test_dates)
    assert max(train_dates) < min(val_dates)
    assert max(val_dates) < min(test_dates)


def test_build_temporal_feature_row_handles_missing_recent_sales_cleanly() -> None:
    """Missing recent_daily_sales falls back to fallback_daily_mean with zero std."""
    row = build_temporal_feature_row(
        recent_daily_sales=None,
        fallback_daily_mean=3.5,
        reference_date=date(2026, 12, 2),
    )
    assert len(row) == 8
    assert row[0] == 3.5  # lag_1d
    assert row[1] == 3.5  # lag_7d
    assert row[2] == 3.5  # rolling_mean_7d
    assert row[3] == 0.0  # rolling_std_7d


def test_evaluation_api_matches_evaluation_report_json_exactly() -> None:
    """GET /api/v1/decision/evaluation returns the exact verified numbers from disk."""
    import json

    from fastapi.testclient import TestClient

    from app.main import create_app

    artifacts_dir = _REPO_ROOT / "ml" / "artifacts"
    disk_report = json.loads((artifacts_dir / "evaluation_report.json").read_text(encoding="utf-8"))
    # Checks the real model files load and answer, so the busy-slot guard is lifted out of the way.
    settings = Settings(app_env="test", model_artifacts_dir=str(artifacts_dir), model_max_recent_daily_mean=100.0)
    with TestClient(create_app(settings_override=settings)) as local_client:
        resp = local_client.get("/api/v1/decision/evaluation")
        assert resp.status_code == 200
        api_report = resp.json()

    assert api_report["model_metrics"] == disk_report["model_metrics"]
    assert api_report["baselines"] == disk_report["baselines"]
    assert api_report["counterfactual_replay"] == disk_report["counterfactual_replay"]
    assert api_report["split_dates"] == disk_report["split_dates"]
