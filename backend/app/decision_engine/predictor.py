"""Model artefact lifecycle loader and quantile demand inference dispatcher.

Loads serialized LightGBM quantile artefacts (`lgbm_p50.joblib`, `lgbm_p80.joblib`,
`lgbm_p90.joblib`) and optional `conformal_calibration.json` once on startup.
When artefacts are not yet trained (Phase 1 base system) or when a slot lacks
`COLD_START_MIN_DAYS` of local history, inference routes transparently to the
Empirical-Bayes cold-start prior without fabricating ML predictions.
"""

from __future__ import annotations

import json
import logging
from datetime import date
from pathlib import Path
from typing import Protocol, Sequence

import joblib
import pandas as pd

from app.core.config import Settings
from app.decision_engine.cold_start import (
    QuantileForecast,
    enforce_monotonic_quantiles,
    estimate_cold_start_quantiles,
)
from app.decision_engine.features import build_feature_dataframe, build_temporal_feature_row
from app.schemas.decision import InferenceMode, SlotInput

logger = logging.getLogger("vendraloop.decision.predictor")

EXPECTED_ARTIFACT_FILES = ("lgbm_p50.joblib", "lgbm_p80.joblib", "lgbm_p90.joblib")


class QuantileRegressorProtocol(Protocol):
    """Minimal scikit-learn/LightGBM regressor interface used by inference."""

    def predict(self, x: pd.DataFrame) -> Sequence[float]:
        """Return predicted daily demand values for each row in `x`."""


class DecisionPredictor:
    """Manages loaded quantile model artefacts and serves slot-level demand predictions."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._models: dict[str, QuantileRegressorProtocol] = {}
        self._conformal_offsets: dict[str, float] = {"p80": 0.0, "p90": 0.0}
        self._artefacts_loaded = False
        self._load_status_detail = "Model artefacts not loaded yet."

    @property
    def artefacts_loaded(self) -> bool:
        """Return True only when all three trained quantile artefacts loaded cleanly."""
        return self._artefacts_loaded

    @property
    def load_status_detail(self) -> str:
        """Human-readable status of model artefacts for readiness diagnostics."""
        return self._load_status_detail

    def load_artefacts(self) -> bool:
        """Load trained LightGBM quantile artefacts from disk during app startup.

        Missing artefacts are expected in Phase 1 before offline Kaggle training
        runs; this method records an honest unconfigured status instead of failing.
        """
        artifacts_dir: Path = self._settings.resolved_artifacts_path
        missing = [name for name in EXPECTED_ARTIFACT_FILES if not (artifacts_dir / name).exists()]
        if missing:
            self._artefacts_loaded = False
            self._load_status_detail = (
                "Trained quantile model artefacts are not present yet; "
                "using Empirical-Bayes cold-start priors."
            )
            logger.info(
                "ml_artefacts_not_present",
                extra={"extra_fields": {"artifacts_dir": str(artifacts_dir), "missing": missing}},
            )
            return False

        try:
            self._models = {
                "p50": joblib.load(artifacts_dir / "lgbm_p50.joblib"),
                "p80": joblib.load(artifacts_dir / "lgbm_p80.joblib"),
                "p90": joblib.load(artifacts_dir / "lgbm_p90.joblib"),
            }
            cal_path = artifacts_dir / "conformal_calibration.json"
            if cal_path.exists():
                cal_data = json.loads(cal_path.read_text(encoding="utf-8"))
                self._conformal_offsets = {
                    "p80": float(cal_data.get("p80_offset", 0.0)),
                    "p90": float(cal_data.get("p90_offset", 0.0)),
                }
            self._artefacts_loaded = True
            self._load_status_detail = (
                f"Loaded quantile LightGBM artefacts ({self._settings.model_version})."
            )
            return True
        except Exception as exc:  # pragma: no cover - defensive corrupt artefact guard
            self._models = {}
            self._artefacts_loaded = False
            self._load_status_detail = "Failed to load model artefacts; using cold-start fallback."
            logger.warning(
                "ml_artefacts_load_failed",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            return False

    def predict_slots(
        self,
        slots: list[SlotInput],
        reference_date: date | None = None,
    ) -> tuple[list[QuantileForecast], InferenceMode]:
        """Predict daily demand quantiles for each slot and report the active inference mode.

        Uses `cold_start_prior` whenever trained artefacts are unavailable or any
        slot has fewer than `COLD_START_MIN_DAYS` of local history. When trained
        LightGBM artefacts are loaded, builds the exact 8 shared temporal
        features from `features.py` to guarantee zero training-serving skew.
        """
        has_sufficient_history = all(
            slot.history_days >= self._settings.cold_start_min_days for slot in slots
        )
        if not self._artefacts_loaded or not has_sufficient_history:
            forecasts = [estimate_cold_start_quantiles(slot) for slot in slots]
            return (forecasts, "cold_start_prior")

        feature_rows: list[list[float]] = []
        for slot in slots:
            base = estimate_cold_start_quantiles(slot)
            fallback_mean = float(slot.observed_daily_sales_mean or base.p50)
            feature_rows.append(
                build_temporal_feature_row(
                    recent_daily_sales=slot.recent_daily_sales,
                    fallback_daily_mean=fallback_mean,
                    reference_date=reference_date,
                )
            )

        feature_frame = build_feature_dataframe(feature_rows)
        pred_p50 = self._models["p50"].predict(feature_frame)
        pred_p80 = self._models["p80"].predict(feature_frame)
        pred_p90 = self._models["p90"].predict(feature_frame)

        forecasts: list[QuantileForecast] = []
        for idx, slot in enumerate(slots):
            raw_p50 = float(pred_p50[idx])
            raw_p80 = float(pred_p80[idx]) + self._conformal_offsets["p80"]
            raw_p90 = float(pred_p90[idx]) + self._conformal_offsets["p90"]
            p50, p80, p90 = enforce_monotonic_quantiles(raw_p50, raw_p80, raw_p90)
            forecasts.append(
                QuantileForecast(
                    p50=p50,
                    p80=p80,
                    p90=p90,
                    censoring_adjusted=slot.empty_earlier_flag,
                )
            )
        return (forecasts, "calibrated_quantile_lgbm")
