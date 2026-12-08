"""Non-blocking prediction logging helper backed by FastAPI BackgroundTasks."""

from __future__ import annotations

import logging

import httpx
from fastapi import BackgroundTasks

from app.core.config import Settings
from app.db.client import PredictionLogRecord, PredictionLogRepository, owns_machine
from app.schemas.decision import MachineDecisionSignal

logger = logging.getLogger("vendraloop.prediction_logger")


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


async def save_if_owner_machine(
    repository: PredictionLogRepository,
    settings: Settings,
    records: list[PredictionLogRecord],
    *,
    owner_id: str,
    machine_id: str,
    http_client: httpx.AsyncClient | None = None,
) -> None:
    """Save the logs only when the machine belongs to the signed-in owner.

    Logs are written with the service-role key, so this check stops a caller
    from adding rows to another owner's machine.
    """
    if not await owns_machine(
        settings, owner_id=owner_id, machine_id=machine_id, http_client=http_client
    ):
        logger.info("prediction_log_skipped_not_owner_machine")
        return
    await repository.save_records(records)


def schedule_prediction_logging(
    background_tasks: BackgroundTasks,
    repository: PredictionLogRepository,
    signal: MachineDecisionSignal,
    *,
    settings: Settings,
    owner_id: str | None,
    http_client: httpx.AsyncClient | None = None,
) -> None:
    """Queue logging after the response, for signed-in owners' own machines only.

    Guests get a recommendation but nothing is saved, so anonymous calls can
    never grow the database or change the shared model figures.
    """
    if owner_id is None:
        return
    records = build_prediction_log_records(signal, owner_id=owner_id)
    background_tasks.add_task(
        save_if_owner_machine,
        repository,
        settings,
        records,
        owner_id=owner_id,
        machine_id=signal.machine_id,
        http_client=http_client,
    )
