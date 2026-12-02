"""Non-blocking prediction logging helper backed by FastAPI BackgroundTasks."""

from __future__ import annotations

from fastapi import BackgroundTasks

from app.db.client import PredictionLogRecord, PredictionLogRepository
from app.schemas.decision import MachineDecisionSignal


def build_prediction_log_records(
    signal: MachineDecisionSignal,
    owner_id: str | None = None,
) -> list[PredictionLogRecord]:
    """Convert a MachineDecisionSignal into per-slot observability rows."""
    return [
        PredictionLogRecord(
            prediction_log_id=signal.prediction_log_id,
            machine_id=signal.machine_id,
            sku_code=slot.sku_code,
            model_version=signal.model_version,
            inference_mode=slot.slot_inference_mode,
            censoring_adjusted=slot.censoring_adjusted,
            predicted_daily_p50=slot.pred_daily_p50,
            predicted_daily_p80=slot.pred_daily_p80,
            predicted_daily_p90=slot.pred_daily_p90,
            predicted_days_left=slot.days_to_stockout,
            inference_latency_ms=signal.inference_latency_ms,
            owner_id=owner_id,
        )
        for slot in signal.slot_decisions
    ]


def schedule_prediction_logging(
    background_tasks: BackgroundTasks,
    repository: PredictionLogRepository,
    signal: MachineDecisionSignal,
    owner_id: str | None = None,
) -> None:
    """Queue asynchronous prediction logging so inference latency stays low."""
    records = build_prediction_log_records(signal, owner_id=owner_id)
    background_tasks.add_task(repository.save_records, records)
