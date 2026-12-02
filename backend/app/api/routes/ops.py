"""Operational backend route contracts (approval rules, DEX/CSV ingestion, Phase 2 routing)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status

from app.core.auth import get_optional_owner_id
from app.core.errors import AppError
from app.db.ops_repo import OpsRepository
from app.ops.approval_policy import evaluate_approval_tier
from app.ops.dex_parser import parse_audit_payload
from app.schemas.ops import (
    ApprovalEvaluationRequest,
    ApprovalEvaluationResponse,
    DexIngestRequest,
    DexIngestResponse,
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


@router.post("/ingest/dex", response_model=DexIngestResponse)
async def ingest_dex_audit(
    payload: DexIngestRequest,
    request: Request,
    owner_id: str | None = Depends(get_optional_owner_id),
) -> DexIngestResponse:
    """Parse an EVA-DTS .DEX or .CSV audit file, run health rules, and optionally persist."""
    if payload.persist and owner_id is None:
        raise AppError(
            code="UNAUTHORIZED",
            status_code=status.HTTP_401_UNAUTHORIZED,
            message="Please sign in before saving audit records to your account.",
            message_ms="Sila log masuk sebelum menyimpan rekod audit ke akaun anda.",
        )

    parsed_response = parse_audit_payload(
        filename=payload.filename,
        raw_content=payload.raw_content,
        machine_id=payload.machine_id,
        persisted=False,
    )

    if payload.persist and owner_id is not None:
        repo = OpsRepository(settings=request.app.state.settings)
        saved = await repo.persist_dex_ingest(
            owner_id=owner_id,
            machine_id=payload.machine_id,
            ingest_result=parsed_response,
        )
        parsed_response = parsed_response.model_copy(update={"persisted": saved})

    return parsed_response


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
