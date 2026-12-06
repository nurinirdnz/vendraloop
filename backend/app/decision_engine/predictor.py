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
    CENSORED_EMPTY_SLOT_UPLIFT,
    QuantileForecast,
    enforce_monotonic_quantiles,
    estimate_cold_start_quantiles,
)
from app.decision_engine.features import (
    ROLLING_WINDOW_DAYS,
    build_feature_dataframe,
    build_temporal_feature_row,
)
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

    @staticmethod
    def _recent_daily_mean(slot: SlotInput) -> float:
        """Average units/day over the slot's last 7 days, the same window as `rolling_mean_7d`.

        Falls back to `observed_daily_sales_mean` (or 0) when no daily series is sent.
        """
        if slot.recent_daily_sales:
            window = [max(0.0, float(val)) for val in slot.recent_daily_sales[-ROLLING_WINDOW_DAYS:]]
            return sum(window) / len(window)
        return max(0.0, float(slot.observed_daily_sales_mean or 0.0))

    def predict_slots(
        self,
        slots: list[SlotInput],
        reference_date: date | None = None,
    ) -> tuple[list[QuantileForecast], InferenceMode]:
        """Predict daily demand quantiles per slot and report machine-level inference mode.

        Evaluates each slot independently so adding one brand-new SKU
        (`history_days < COLD_START_MIN_DAYS`) falls back to `cold_start_prior`
        for that slot only while keeping `calibrated_quantile_lgbm` active on
        mature slots (reporting `"hybrid"` at the machine level). Applies a
        bounded `1.25x` censoring uplift when `empty_earlier_flag=True`.

        A slot selling more than `model_max_recent_daily_mean` units/day over its
        last 7 days also uses the starter estimate (built from its own sales):
        the trained model never learned such busy sales and predicts about 0
        for them. Such slots are logged as `cold_start_prior`, the method used.
        """
        if not self._artefacts_loaded:
            forecasts = [estimate_cold_start_quantiles(slot) for slot in slots]
            return (forecasts, "cold_start_prior")

        ml_indices: list[int] = []
        ml_feature_rows: list[list[float]] = []
        results: list[QuantileForecast | None] = [None] * len(slots)

        for idx, slot in enumerate(slots):
            if slot.history_days < self._settings.cold_start_min_days:
                results[idx] = estimate_cold_start_quantiles(slot)
                continue
            if self._recent_daily_mean(slot) > self._settings.model_max_recent_daily_mean:
                results[idx] = estimate_cold_start_quantiles(slot)
                continue

            base = estimate_cold_start_quantiles(slot)
            fallback_mean = float(slot.observed_daily_sales_mean or base.p50)
            ml_indices.append(idx)
            ml_feature_rows.append(
                build_temporal_feature_row(
                    recent_daily_sales=slot.recent_daily_sales,
                    fallback_daily_mean=fallback_mean,
                    reference_date=reference_date,
                )
            )

        if ml_indices:
            feature_frame = build_feature_dataframe(ml_feature_rows)
            pred_p50 = self._models["p50"].predict(feature_frame)
            pred_p80 = self._models["p80"].predict(feature_frame)
            pred_p90 = self._models["p90"].predict(feature_frame)

            for batch_pos, slot_idx in enumerate(ml_indices):
                slot = slots[slot_idx]
                uplift = CENSORED_EMPTY_SLOT_UPLIFT if slot.empty_earlier_flag else 1.0
                raw_p50 = float(pred_p50[batch_pos]) * uplift
                raw_p80 = (float(pred_p80[batch_pos]) + self._conformal_offsets["p80"]) * uplift
                raw_p90 = (float(pred_p90[batch_pos]) + self._conformal_offsets["p90"]) * uplift
                p50, p80, p90 = enforce_monotonic_quantiles(raw_p50, raw_p80, raw_p90)
                results[slot_idx] = QuantileForecast(
                    p50=p50,
                    p80=p80,
                    p90=p90,
                    censoring_adjusted=slot.empty_earlier_flag,
                    slot_inference_mode="calibrated_quantile_lgbm",
                )

        final_forecasts = [item for item in results if item is not None]
        if not ml_indices:
            machine_mode: InferenceMode = "cold_start_prior"
        elif len(ml_indices) == len(slots):
            machine_mode = "calibrated_quantile_lgbm"
        else:
            machine_mode = "hybrid"

        return (final_forecasts, machine_mode)
