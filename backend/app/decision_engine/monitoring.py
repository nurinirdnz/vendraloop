"""Live monitoring aggregator over recorded Decision Engine inferences."""

from __future__ import annotations

from app.core.config import Settings
from app.db.client import PredictionLogRepository
from app.decision_engine.predictor import DecisionPredictor
from app.schemas.decision import MonitoringSummary


class DecisionMonitor:
    """Computes live observability metrics from stored `prediction_logs` rows."""

    def __init__(
        self,
        settings: Settings,
        predictor: DecisionPredictor,
        repository: PredictionLogRepository,
    ) -> None:
        self._settings = settings
        self._predictor = predictor
        self._repository = repository

    async def get_summary(self) -> MonitoringSummary:
        """Aggregate inference volume, latency, mode split, and backfilled MAE."""
        records = await self._repository.list_records(limit=500)
        total = len(records)
        cold_start_count = sum(1 for r in records if r.inference_mode == "cold_start_prior")
        ml_count = total - cold_start_count
        avg_latency = (
            round(sum(r.inference_latency_ms for r in records) / total, 2) if total > 0 else 0.0
        )

        backfilled = [r for r in records if r.actual_observed_units is not None]
        live_mae = (
            round(
                sum(abs(r.predicted_daily_p50 - float(r.actual_observed_units)) for r in backfilled)
                / len(backfilled),
                3,
            )
            if backfilled
            else None
        )
        empirical_p90_cov = (
            round(
                sum(
                    1
                    for r in backfilled
                    if float(r.actual_observed_units) <= r.predicted_daily_p90
                )
                / len(backfilled),
                4,
            )
            if backfilled
            else None
        )

        storage_backend = (
            "supabase" if self._repository.backend_name == "supabase" else "in_memory"
        )
        return MonitoringSummary(
            model_version=self._settings.model_version,
            artefacts_loaded=self._predictor.artefacts_loaded,
            storage_backend=storage_backend,
            total_predictions_logged=total,
            cold_start_predictions=cold_start_count,
            ml_predictions=ml_count,
            avg_latency_ms=avg_latency,
            actuals_backfilled_count=len(backfilled),
            live_mae_units=live_mae,
            empirical_upper_coverage_p90=empirical_p90_cov,
        )
