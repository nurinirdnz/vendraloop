"""Offline LightGBM Quantile training runner (Phase 2 execution script).

Run this script after downloading the real Kaggle Central NJ Vending Machine
Sales CSV into `ml/data/`. This script does NOT fabricate data or pre-trained
model artefacts during Phase 1.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import joblib
import lightgbm as lgb
import pandas as pd

_BACKEND_ROOT = Path(__file__).resolve().parents[1] / "backend"
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.decision_engine.features import FEATURE_COLUMNS as SHARED_FEATURE_COLUMNS
from ml.conformal import compute_split_conformal_offset
from ml.decision_eval import empirical_upper_coverage, mae, pinball_loss, rmse, wape
from ml.preprocess import add_leak_free_lag_features, build_daily_demand_panel, chronological_split

FEATURE_COLUMNS: list[str] = list(SHARED_FEATURE_COLUMNS)


def train_quantile_models(csv_path: Path, artifacts_dir: Path) -> dict[str, object]:
    """Train LightGBM P50/P80/P90 models chronologically and write artefacts."""
    if not csv_path.exists():
        raise FileNotFoundError(
            f"Dataset not found at '{csv_path}'. Download real transaction CSV into ml/data/ first."
        )

    raw_df = pd.read_csv(csv_path)
    panel = build_daily_demand_panel(raw_df)
    featured = add_leak_free_lag_features(panel)
    train_df, val_df, test_df = chronological_split(featured)

    x_train, y_train = train_df[FEATURE_COLUMNS], train_df["units_sold"]
    x_val, y_val = val_df[FEATURE_COLUMNS], val_df["units_sold"]
    x_test, y_test = test_df[FEATURE_COLUMNS], test_df["units_sold"]

    artifacts_dir.mkdir(parents=True, exist_ok=True)
    quantiles = {"p50": 0.50, "p80": 0.80, "p90": 0.90}
    models: dict[str, lgb.LGBMRegressor] = {}

    for name, alpha in quantiles.items():
        model = lgb.LGBMRegressor(
            objective="quantile",
            alpha=alpha,
            n_estimators=120,
            learning_rate=0.05,
            num_leaves=15,
            min_child_samples=10,
            random_state=42,
            verbose=-1,
        )
        model.fit(x_train, y_train)
        models[name] = model
        joblib.dump(model, artifacts_dir / f"lgbm_{name}.joblib")

    p80_offset = compute_split_conformal_offset(y_val, models["p80"].predict(x_val), alpha=0.80)
    p90_offset = compute_split_conformal_offset(y_val, models["p90"].predict(x_val), alpha=0.90)
    (artifacts_dir / "conformal_calibration.json").write_text(
        json.dumps({"p80_offset": p80_offset, "p90_offset": p90_offset}, indent=2),
        encoding="utf-8",
    )

    test_p50 = models["p50"].predict(x_test)
    test_p90 = models["p90"].predict(x_test) + p90_offset
    report = {
        "rows_train": int(len(train_df)),
        "rows_val": int(len(val_df)),
        "rows_test": int(len(test_df)),
        "test_mae_p50": round(mae(y_test, test_p50), 4),
        "test_rmse_p50": round(rmse(y_test, test_p50), 4),
        "test_wape_p50": round(wape(y_test, test_p50), 4),
        "test_pinball_p90": round(pinball_loss(y_test, test_p90, quantile=0.90), 4),
        "test_empirical_coverage_p90": round(empirical_upper_coverage(y_test, test_p90), 4),
        "conformal_offsets": {"p80": p80_offset, "p90": p90_offset},
    }
    (artifacts_dir / "evaluation_report.json").write_text(
        json.dumps(report, indent=2),
        encoding="utf-8",
    )
    return report


def main() -> None:
    """CLI entry point for offline quantile model training."""
    parser = argparse.ArgumentParser(description="Train VendraLoop LightGBM quantile forecasters.")
    parser.add_argument("--csv", type=Path, required=True, help="Path to cleaned transaction CSV.")
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parent / "artifacts",
        help="Output directory for serialized .joblib artefacts and evaluation report.",
    )
    args = parser.parse_args()
    summary = train_quantile_models(args.csv, args.out)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
