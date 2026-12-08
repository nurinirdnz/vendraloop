"""FastAPI endpoints for the VendraLoop Intelligent Decision Engine."""

from __future__ import annotations

import json
from datetime import date, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Request

from app.core.auth import get_optional_owner_id
from app.core.errors import AppError
from app.db.prediction_logger import schedule_prediction_logging
from app.schemas.decision import (
    EvaluationReportResponse,
    ForecastSeriesPoint,
    ForecastSeriesResponse,
    MachineDecisionRequest,
    MachineDecisionSignal,
    MonitoringSummary,
    SlotInput,
)

router = APIRouter(prefix="/decision", tags=["Decision Engine"])

# Illustrative 14-day sales curve for Demo 1 (UiTM FSKM #04 — Iced Coffee)
# explicitly tagged `is_sample=True` in ForecastSeriesResponse.
_DEMO_OBSERVED_SALES: tuple[tuple[float, bool], ...] = (
    (3.0, False),
    (4.0, False),
    (5.0, False),
    (4.0, False),
    (6.0, True),
    (2.0, False),
    (1.0, False),
    (4.0, False),
    (5.0, False),
    (6.0, True),
    (5.0, False),
    (7.0, True),
    (3.0, False),
    (2.0, False),
)
_SERIES_START_DATE = date(2026, 11, 19)
_MA_WINDOW_DAYS = 7


async def get_logging_owner_id(
    request: Request,
    authorization: str | None = Header(default=None),
) -> str | None:
    """Return the signed-in owner's UUID for prediction logging, or None.

    The owner always comes from a verified Supabase sign-in token, never from
    the request body: prediction logs are written with the service-role key,
    which bypasses RLS, so a body-supplied `owner_id` would let any caller
    write rows into another owner's account. A missing, expired or invalid
    token does not block the recommendation itself (it needs no sign-in);
    nothing is logged for that call.
    """
    try:
        return await get_optional_owner_id(request, authorization)
    except AppError:
        return None


@router.post("/recommend", response_model=MachineDecisionSignal)
async def recommend_replenishment(
    payload: MachineDecisionRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    verified_owner_id: str | None = Depends(get_logging_owner_id),
) -> MachineDecisionSignal:
    """Generate uncertainty-aware restock recommendations for a single machine.

    Schedules non-blocking prediction logging via FastAPI BackgroundTasks so
    database writes do not add latency to the response. Logs are saved only for
    a signed-in owner's own machine (checked against the database); guests get
    advice but nothing is saved. `payload.owner_id` is always ignored.
    """
    service = request.app.state.decision_service
    db_client = request.app.state.db_client

    signal = service.generate_recommendation(payload)
    schedule_prediction_logging(
        background_tasks,
        db_client,
        signal,
        settings=request.app.state.settings,
        owner_id=verified_owner_id,
        http_client=getattr(request.app.state, "auth_http_client", None),
    )
    return signal


@router.get("/monitoring", response_model=MonitoringSummary)
async def get_decision_monitoring(request: Request) -> MonitoringSummary:
    """Return live observability stats over recorded Decision Engine inferences."""
    monitor = request.app.state.decision_monitor
    return await monitor.get_summary()


@router.get("/evaluation", response_model=EvaluationReportResponse)
async def get_model_evaluation(request: Request) -> EvaluationReportResponse:
    """Serve verified offline holdout metrics from `ml/artifacts/evaluation_report.json`.

    Returns an honest `status: "not_trained"` envelope when the evaluation
    report artefact has not been generated yet—never fabricates metrics.
    """
    settings = request.app.state.settings
    report_path = settings.resolved_artifacts_path / "evaluation_report.json"

    if not report_path.exists():
        return EvaluationReportResponse(
            status="not_trained",
            provenance={
                "tier_1_dataset": "Offline training has not been run yet.",
                "model_version": settings.model_version,
            },
            caveats=[
                "Run `python -m ml.train --csv ml/data/vending_machine_sales.csv` to generate real holdout metrics."
            ],
        )

    try:
        raw_data = json.loads(report_path.read_text(encoding="utf-8"))
        return EvaluationReportResponse.model_validate(raw_data)
    except (OSError, ValueError):
        return EvaluationReportResponse(
            status="not_trained",
            provenance={
                "tier_1_dataset": "Evaluation report artefact could not be parsed.",
                "model_version": settings.model_version,
            },
            caveats=["Re-run `python -m ml.train` to regenerate evaluation_report.json."],
        )


@router.get("/forecast-series/{machine_id}/{sku_code}", response_model=ForecastSeriesResponse)
async def get_forecast_series(
    machine_id: str,
    sku_code: str,
    request: Request,
) -> ForecastSeriesResponse:
    """Return observed sales vs. Naive MA-7 vs. VendraLoop P50/P90 series.

    Runs the live loaded `DecisionPredictor` on strictly historical rolling
    windows so the `vendraloop_p50` and `vendraloop_p90` curves reflect real
    model inference rather than hardcoded placeholder numbers.
    """
    predictor = request.app.state.predictor
    points: list[ForecastSeriesPoint] = []
    history: list[float] = []

    for day_offset, (actual_units, empty_flag) in enumerate(_DEMO_OBSERVED_SALES):
        current_date = _SERIES_START_DATE + timedelta(days=day_offset)
        prior_window = history[-_MA_WINDOW_DAYS:]
        naive_ma7 = round(sum(prior_window) / len(prior_window), 2) if prior_window else 0.0

        slot = SlotInput(
            sku_code=sku_code,
            product_name=sku_code,
            category="coffee_tea" if "COFFEE" in sku_code.upper() else "chilled_beverage",
            capacity=20,
            current_stock=6,
            wholesale_cost_rm=2.1,
            retail_price_rm=4.5,
            observed_daily_sales_mean=naive_ma7 if prior_window else None,
            history_days=max(14, len(history)) if prior_window else 0,
            recent_daily_sales=prior_window if prior_window else None,
            empty_earlier_flag=empty_flag,
        )
        forecasts, _ = predictor.predict_slots([slot], reference_date=current_date)
        q = forecasts[0]

        points.append(
            ForecastSeriesPoint(
                date=current_date.isoformat(),
                actual_units=actual_units,
                naive_ma7=naive_ma7,
                vendraloop_p50=q.p50,
                vendraloop_p90=q.p90,
                empty_earlier_flag=empty_flag,
            )
        )
        history.append(actual_units)

    return ForecastSeriesResponse(
        machine_id=machine_id,
        sku_code=sku_code,
        is_sample=True,
        points=points,
    )
