"""Offline LightGBM Quantile training runner and honest benchmark evaluator.

Trains LightGBM Quantile Regressors (`P50`, `P80`, `P90`) plus three baselines
(`seasonal_naive_7d`, `moving_average_7d`, `lgbm_mse_point`) on strict
chronological splits of the Kaggle Central NJ Vending Machine Sales dataset.
Exports compact `.joblib` artefacts (< 2 MB combined), `model_manifest.json`,
`conformal_calibration.json`, and `evaluation_report.json`.
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd

_BACKEND_ROOT = Path(__file__).resolve().parents[1] / "backend"
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.decision_engine.features import FEATURE_COLUMNS as SHARED_FEATURE_COLUMNS
from ml.conformal import compute_split_conformal_offset
from ml.decision_eval import (
    evaluate_policy_metrics,
    pinball_loss,
    run_panel_counterfactual_replay,
)
from ml.preprocess import add_leak_free_lag_features, build_daily_demand_panel, chronological_split

FEATURE_COLUMNS: list[str] = list(SHARED_FEATURE_COLUMNS)
MODEL_VERSION = "v1.0-lgbm-quantile-kaggle"
REPLAY_HORIZON_DAYS = 2


def _select_conformal_offset(
    y_val: np.ndarray,
    val_pred: np.ndarray,
    alpha: float,
) -> tuple[float, dict[str, float | bool | str]]:
    """Compute split-conformal offset on validation and keep it only if it improves pinball loss."""
    raw_offset = compute_split_conformal_offset(y_val, val_pred, alpha=alpha)
    raw_pinball = pinball_loss(y_val, val_pred, quantile=alpha)
    cal_pinball = pinball_loss(y_val, val_pred + raw_offset, quantile=alpha)

    if raw_offset <= 0.0:
        return (
            0.0,
            {
                "raw_offset": 0.0,
                "applied_offset": 0.0,
                "applied": False,
                "val_pinball_before": round(raw_pinball, 4),
                "val_pinball_after": round(raw_pinball, 4),
                "reason": (
                    "No positive shift needed; raw quantile predictions already met "
                    "empirical target coverage on the chronological validation split."
                ),
            },
        )

    if cal_pinball <= raw_pinball:
        return (
            raw_offset,
            {
                "raw_offset": raw_offset,
                "applied_offset": raw_offset,
                "applied": True,
                "val_pinball_before": round(raw_pinball, 4),
                "val_pinball_after": round(cal_pinball, 4),
                "reason": "Validation pinball loss improved or stayed equal.",
            },
        )

    return (
        0.0,
        {
            "raw_offset": raw_offset,
            "applied_offset": 0.0,
            "applied": False,
            "val_pinball_before": round(raw_pinball, 4),
            "val_pinball_after": round(cal_pinball, 4),
            "reason": (
                "Offset set to 0.0 because additive shift worsened validation "
                "pinball loss on sparse zero-heavy SKUs."
            ),
        },
    )


def train_quantile_models(csv_path: Path, artifacts_dir: Path) -> dict[str, object]:
    """Train LightGBM P50/P80/P90 models chronologically, benchmark baselines, and write artefacts."""
    if not csv_path.exists():
        raise FileNotFoundError(
            f"Dataset not found at '{csv_path}'. Download real transaction CSV into ml/data/ first."
        )

    raw_df = pd.read_csv(csv_path)
    panel = build_daily_demand_panel(raw_df)
    featured = add_leak_free_lag_features(panel)
    train_df, val_df, test_df = chronological_split(featured, train_ratio=0.60, val_ratio=0.20)

    x_train, y_train = train_df[FEATURE_COLUMNS], train_df["units_sold"].to_numpy(dtype=float)
    x_val, y_val = val_df[FEATURE_COLUMNS], val_df["units_sold"].to_numpy(dtype=float)
    x_test, y_test = test_df[FEATURE_COLUMNS], test_df["units_sold"].to_numpy(dtype=float)

    artifacts_dir.mkdir(parents=True, exist_ok=True)
    quantiles = {"p50": 0.50, "p80": 0.80, "p90": 0.90}
    models: dict[str, lgb.LGBMRegressor] = {}
    artefact_sizes_kb: dict[str, float] = {}

    for name, alpha in quantiles.items():
        model = lgb.LGBMRegressor(
            objective="quantile",
            alpha=alpha,
            n_estimators=100,
            learning_rate=0.05,
            num_leaves=15,
            min_child_samples=20,
            random_state=42,
            verbose=-1,
        )
        model.fit(x_train, y_train)
        models[name] = model
        out_path = artifacts_dir / f"lgbm_{name}.joblib"
        joblib.dump(model, out_path, compress=3)
        artefact_sizes_kb[out_path.name] = round(out_path.stat().st_size / 1024.0, 2)

    # Point-forecast MSE baseline for honest comparison against quantile models.
    mse_model = lgb.LGBMRegressor(
        objective="regression",
        n_estimators=100,
        learning_rate=0.05,
        num_leaves=15,
        min_child_samples=20,
        random_state=42,
        verbose=-1,
    )
    mse_model.fit(x_train, y_train)

    val_p80 = np.clip(models["p80"].predict(x_val), 0.0, None)
    val_p90 = np.clip(models["p90"].predict(x_val), 0.0, None)
    p80_offset, p80_cal_meta = _select_conformal_offset(y_val, val_p80, alpha=0.80)
    p90_offset, p90_cal_meta = _select_conformal_offset(y_val, val_p90, alpha=0.90)

    calibration_payload = {
        "model_version": MODEL_VERSION,
        "p80_offset": p80_offset,
        "p90_offset": p90_offset,
        "validation_diagnostics": {
            "p80": p80_cal_meta,
            "p90": p90_cal_meta,
        },
        "caveat": (
            "Split conformal guarantees assume exchangeable data; vending time "
            "series are autocorrelated, so offsets are verified empirically on "
            "strict chronological holdout splits."
        ),
    }
    (artifacts_dir / "conformal_calibration.json").write_text(
        json.dumps(calibration_payload, indent=2),
        encoding="utf-8",
    )

    # Enforce non-negative monotonic ordering on holdout predictions.
    raw_test_p50 = np.clip(models["p50"].predict(x_test), 0.0, None)
    raw_test_p80 = np.clip(models["p80"].predict(x_test) + p80_offset, 0.0, None)
    raw_test_p90 = np.clip(models["p90"].predict(x_test) + p90_offset, 0.0, None)
    test_p50 = raw_test_p50
    test_p80 = np.maximum(test_p50, raw_test_p80)
    test_p90 = np.maximum(test_p80, raw_test_p90)

    baseline_preds = {
        "seasonal_naive_7d": np.clip(test_df["lag_7d"].to_numpy(dtype=float), 0.0, None),
        "moving_average_7d": np.clip(test_df["rolling_mean_7d"].to_numpy(dtype=float), 0.0, None),
        "lgbm_mse_point": np.clip(mse_model.predict(x_test), 0.0, None),
    }

    baselines_report = {
        name: evaluate_policy_metrics(y_test, preds, y_p80=preds, y_p90=preds)
        for name, preds in baseline_preds.items()
    }
    model_metrics = evaluate_policy_metrics(y_test, test_p50, y_p80=test_p80, y_p90=test_p90)

    # Counterfactual inventory replay on untouched holdout demand (Tier 2 simulation).
    replay_policies = [
        ("seasonal_naive_7d", baseline_preds["seasonal_naive_7d"] * REPLAY_HORIZON_DAYS),
        ("moving_average_7d", baseline_preds["moving_average_7d"] * REPLAY_HORIZON_DAYS),
        ("lgbm_mse_point", baseline_preds["lgbm_mse_point"] * REPLAY_HORIZON_DAYS),
        ("vendraloop_quantile_lgbm", test_p80 * REPLAY_HORIZON_DAYS),
    ]
    counterfactual_rows = [
        asdict(
            run_panel_counterfactual_replay(
                panel_df=test_df,
                target_stock_series=target_stock,
                policy_name=policy_name,
            )
        )
        for policy_name, target_stock in replay_policies
    ]

    split_dates = {
        "train_start": str(train_df["sale_date"].min().date()),
        "train_end": str(train_df["sale_date"].max().date()),
        "val_start": str(val_df["sale_date"].min().date()),
        "val_end": str(val_df["sale_date"].max().date()),
        "test_start": str(test_df["sale_date"].min().date()),
        "test_end": str(test_df["sale_date"].max().date()),
    }

    evaluation_report = {
        "status": "ready",
        "provenance": {
            "tier_1_dataset": "Kaggle Central NJ Vending Machine Sales (real transactions only, no historical inventory)",
            "tier_2_replay": "Controlled counterfactual inventory replay on untouched chronological holdout test stream",
            "model_version": MODEL_VERSION,
        },
        "split_dates": split_dates,
        "baselines": baselines_report,
        "model_metrics": model_metrics,
        "counterfactual_replay": counterfactual_rows,
        "caveats": [
            "WAPE is reported instead of MAPE because intermittent vending SKUs contain zero-sale days.",
            "Public Kaggle transaction logs do not contain physical slot inventory or restock timestamps; counterfactual replay metrics are simulated operational estimates, not observed field profit.",
            "Finite-sample conformal coverage guarantees do not strictly hold on autocorrelated time series; empirical holdout coverage is reported transparently.",
            "Controlled censoring-masking recovery (optional P1 experiment) is deferred because public Kaggle logs do not record physical stockout timestamps; bounded 1.25x uplift is applied only when owners flag empty_earlier_flag=True.",
        ],
    }
    (artifacts_dir / "evaluation_report.json").write_text(
        json.dumps(evaluation_report, indent=2),
        encoding="utf-8",
    )

    total_kb = round(sum(artefact_sizes_kb.values()), 2)
    manifest = {
        "model_version": MODEL_VERSION,
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "feature_columns": FEATURE_COLUMNS,
        "dataset_summary": {
            "source_csv": csv_path.name,
            "panel_rows": int(len(featured)),
            "rows_train": int(len(train_df)),
            "rows_val": int(len(val_df)),
            "rows_test": int(len(test_df)),
            "machines": int(featured["machine_id"].nunique()),
            "skus": int(featured["sku_code"].nunique()),
        },
        "split_dates": split_dates,
        "artefact_sizes_kb": artefact_sizes_kb,
        "total_artefacts_kb": total_kb,
    }
    (artifacts_dir / "model_manifest.json").write_text(
        json.dumps(manifest, indent=2),
        encoding="utf-8",
    )
    return {"manifest": manifest, "evaluation_report": evaluation_report}


def main() -> None:
    """CLI entry point for offline quantile model training."""
    parser = argparse.ArgumentParser(description="Train VendraLoop LightGBM quantile forecasters.")
    parser.add_argument("--csv", type=Path, required=True, help="Path to transaction CSV.")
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
