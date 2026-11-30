"""FastAPI endpoints for the VendraLoop Intelligent Decision Engine."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Request

from app.db.prediction_logger import schedule_prediction_logging
from app.schemas.decision import (
    MachineDecisionRequest,
    MachineDecisionSignal,
    MonitoringSummary,
)

router = APIRouter(prefix="/decision", tags=["Decision Engine"])


@router.post("/recommend", response_model=MachineDecisionSignal)
async def recommend_replenishment(
    payload: MachineDecisionRequest,
    background_tasks: BackgroundTasks,
    request: Request,
) -> MachineDecisionSignal:
    """Generate uncertainty-aware restock recommendations for a single machine.

    Schedules non-blocking prediction logging via FastAPI BackgroundTasks so
    database writes do not add latency to the response.
    """
    service = request.app.state.decision_service
    db_client = request.app.state.db_client

    signal = service.generate_recommendation(payload)
    schedule_prediction_logging(background_tasks, db_client, signal)
    return signal


@router.get("/monitoring", response_model=MonitoringSummary)
async def get_decision_monitoring(request: Request) -> MonitoringSummary:
    """Return live observability stats over recorded Decision Engine inferences."""
    monitor = request.app.state.decision_monitor
    return await monitor.get_summary()
