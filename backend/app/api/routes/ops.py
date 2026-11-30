"""Operational backend route contracts (approval rules + Phase 2 boundaries)."""

from __future__ import annotations

from fastapi import APIRouter, Request, status

from app.core.errors import AppError
from app.ops.approval_policy import evaluate_approval_tier
from app.schemas.ops import (
    ApprovalEvaluationRequest,
    ApprovalEvaluationResponse,
    DexIngestRequest,
    RoutePlanRequest,
)

router = APIRouter(prefix="/ops", tags=["Operations"])


@router.post("/approvals/evaluate", response_model=ApprovalEvaluationResponse)
async def evaluate_plan_approval(
    payload: ApprovalEvaluationRequest,
    request: Request,
) -> ApprovalEvaluationResponse:
    """Evaluate whether a plan can auto-run (Tier 1) or requires owner approval (Tier 2)."""
    settings = request.app.state.settings
    return evaluate_approval_tier(
        request=payload,
        tier1_limit_rm=settings.tier1_approval_limit_rm,
    )


@router.post("/ingest/dex", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def ingest_dex_contract(payload: DexIngestRequest) -> None:
    """Validated Phase 2 contract endpoint for EVA-DTS .DEX file ingestion."""
    raise AppError(
        code="NOT_IMPLEMENTED_PHASE_1",
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        message=(
            f"DEX file upload contract verified for '{payload.filename}'. "
            "Full EVA-DTS parsing will be enabled in the next build phase."
        ),
        message_ms=(
            f"Kontrak muat naik fail DEX disahkan untuk '{payload.filename}'. "
            "Pemprosesan penuh EVA-DTS akan diaktifkan pada fasa seterusnya."
        ),
    )


@router.post("/routes/plan", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def plan_route_contract(payload: RoutePlanRequest) -> None:
    """Validated Phase 2 contract endpoint for combined refill + repair routing."""
    raise AppError(
        code="NOT_IMPLEMENTED_PHASE_1",
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        message=(
            f"Route planning contract verified for {len(payload.stops)} stop(s). "
            "Combined route optimisation will be enabled in the next build phase."
        ),
        message_ms=(
            f"Kontrak perancangan laluan disahkan untuk {len(payload.stops)} hentian. "
            "Pengoptimuman laluan gabungan akan diaktifkan pada fasa seterusnya."
        ),
    )
