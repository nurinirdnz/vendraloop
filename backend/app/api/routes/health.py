"""Health and readiness endpoints for local checks and cloud monitoring."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Request

from app.schemas.common import ComponentCheck, HealthResponse, ReadinessResponse

router = APIRouter(tags=["System Health"])


@router.get("/health", response_model=HealthResponse)
async def get_health(request: Request) -> HealthResponse:
    """Return service liveness metadata without external network calls."""
    settings = request.app.state.settings
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        timestamp_utc=datetime.now(timezone.utc).isoformat(),
    )


@router.get("/ready", response_model=ReadinessResponse)
async def get_readiness(request: Request) -> ReadinessResponse:
    """Report readiness of configuration, Supabase database, and ML artefacts.

    Degrades gracefully when optional local credentials or Phase 2 model files
    are not yet provisioned so developers can inspect status clearly.
    """
    settings = request.app.state.settings
    db_client = request.app.state.db_client
    predictor = request.app.state.predictor

    db_status, db_detail = await db_client.check_connection()
    ml_status = "ready" if predictor.artefacts_loaded else "unconfigured"

    checks = {
        "configuration": ComponentCheck(
            status="ready",
            detail=f"Loaded settings for environment '{settings.app_env}'.",
        ),
        "database": ComponentCheck(
            status=db_status,  # type: ignore[arg-type]
            detail=db_detail,
        ),
        "decision_engine_artefacts": ComponentCheck(
            status=ml_status,  # type: ignore[arg-type]
            detail=predictor.load_status_detail,
        ),
    }

    overall = "degraded" if db_status == "degraded" else "ready"
    return ReadinessResponse(
        status=overall,
        service=settings.app_name,
        version=settings.app_version,
        checks=checks,
    )
